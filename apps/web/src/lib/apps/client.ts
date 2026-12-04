/**
 * The apps routes (docs/hosting.md), one function per route over the typed
 * client, so the views do not depend on the client's call shape.
 */
import type { PutAppEnvBody } from "@yard/shared/contract";
import { type AppSecretProposal, AppSpec, type AppSpecInput } from "@yard/shared/protocol";
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import type { SealedSecretInput } from "@yard/shared/vault";
import { sealForWorkspace, withSealed } from "#lib/vault.ts";

export type AppAction = "start" | "stop" | "restart" | "reset";
/** A project's and the workspace's own apps also take New link (`rotate-link`); an environment's do not. */
export type AppRowAction = AppAction | "rotate-link";
export type EnvEntryInput = PutAppEnvBody["entries"][number];

const app = (id: string, repo: string, name: string) => ({ params: { path: { id, repo, name } } });
const action = (keepData?: boolean, renameHost?: boolean) => ({ ...(keepData === undefined ? {} : { keepData }), ...(renameHost ? { renameHost } : {}) });
/** The full spec, defaults filled in, as the API's schema states it. */
const full = (spec: AppSpecInput) => ({ spec: AppSpec.parse(spec) });

/** Sends env entries with every new secret value sealed in the browser to the org vault (decision 22). */
function withSealedEntries<T>(ws: string, entries: EnvEntryInput[], send: (entries: EnvEntryInput[]) => Promise<T>): Promise<T> {
	const seal = (fresh: boolean) =>
		Promise.all(entries.map(async (e) => (e.secret && e.value !== null ? { ...e, value: null, sealed: await sealForWorkspace(ws, e.value, { fresh }) } : e)));
	return entries.some((e) => e.secret && e.value !== null) ? withSealed(seal, send) : send(entries);
}

/** One variable's body, a secret's new value sealed in the browser to the org vault (decision 22). */
function withSealedVar<T>(ws: string, value: string | null, secret: boolean, send: (body: { value: string | null; secret: boolean; sealed?: SealedSecretInput }) => Promise<T>): Promise<T> {
	if (!secret || value === null) return send({ value, secret });
	return withSealed((fresh) => sealForWorkspace(ws, value, { fresh }), (sealed) => send({ value: null, secret, sealed }));
}

export const appsApi = {
	// ── A project's apps ───────────────────────────────────────────────
	list: (id: string) => unwrap(api.GET("/v1/containers/{id}/apps", { params: { path: { id } } })),
	action: (id: string, repo: string, name: string, kind: AppRowAction, keepData?: boolean, renameHost?: boolean) => {
		const init = { ...app(id, repo, name), body: action(keepData, renameHost) };
		if (kind === "rotate-link") return unwrap(api.POST("/v1/containers/{id}/apps/{repo}/{name}/rotate-link", init));
		if (kind === "start") return unwrap(api.POST("/v1/containers/{id}/apps/{repo}/{name}/start", init));
		if (kind === "stop") return unwrap(api.POST("/v1/containers/{id}/apps/{repo}/{name}/stop", init));
		if (kind === "restart") return unwrap(api.POST("/v1/containers/{id}/apps/{repo}/{name}/restart", init));
		return unwrap(api.POST("/v1/containers/{id}/apps/{repo}/{name}/reset", init));
	},
	actionAll: (id: string, kind: "start" | "stop" | "reset", keepData?: boolean) => {
		const init = { params: { path: { id } }, body: action(keepData) };
		if (kind === "start") return unwrap(api.POST("/v1/containers/{id}/apps/start", init));
		if (kind === "stop") return unwrap(api.POST("/v1/containers/{id}/apps/stop", init));
		return unwrap(api.POST("/v1/containers/{id}/apps/reset", init));
	},
	logs: (id: string, repo: string, name: string, since = 0) => unwrap(api.GET("/v1/containers/{id}/apps/{repo}/{name}/logs", { params: { path: { id, repo, name }, query: { since } } })),
	terminal: (id: string, repo: string, name: string) => unwrap(api.POST("/v1/containers/{id}/apps/{repo}/{name}/terminal", app(id, repo, name))),
	tables: (id: string, repo: string, name: string) => unwrap(api.GET("/v1/containers/{id}/apps/{repo}/{name}/db/tables", app(id, repo, name))),
	rows: (id: string, repo: string, name: string, table: string, offset: number, limit: number) => unwrap(api.GET("/v1/containers/{id}/apps/{repo}/{name}/db/rows", { params: { path: { id, repo, name }, query: { table, offset, limit } } })),
	query: (id: string, repo: string, name: string, sql: string) => unwrap(api.POST("/v1/containers/{id}/apps/{repo}/{name}/db/query", { ...app(id, repo, name), body: { sql } })),
	putProjectConfig: (id: string, repo: string, name: string, spec: AppSpecInput) => unwrap(api.PUT("/v1/containers/{id}/apps/config/{repo}/{name}", { ...app(id, repo, name), body: full(spec) })),
	deleteProjectConfig: (id: string, repo: string, name: string) => unwrap(api.DELETE("/v1/containers/{id}/apps/config/{repo}/{name}", app(id, repo, name))),
	promote: (id: string, repo: string, name: string) => unwrap(api.POST("/v1/containers/{id}/apps/config/{repo}/{name}/promote", app(id, repo, name))),
	appEnv: (id: string, repo: string, name: string) => unwrap(api.GET("/v1/containers/{id}/apps/{repo}/{name}/env", app(id, repo, name))),
	setAppEnv: (id: string, ws: string, repo: string, name: string, variable: string, value: string | null, secret: boolean) => withSealedVar(ws, value, secret, (body) => unwrap(api.PUT("/v1/containers/{id}/apps/{repo}/{name}/env/{var}", { params: { path: { id, repo, name, var: variable } }, body }))),
	removeAppEnv: (id: string, repo: string, name: string, variable: string) => unwrap(api.DELETE("/v1/containers/{id}/apps/{repo}/{name}/env/{var}", { params: { path: { id, repo, name, var: variable } } })),
	projectEnv: (id: string) => unwrap(api.GET("/v1/containers/{id}/apps/env", { params: { path: { id } } })),
	putProjectEnv: (id: string, ws: string, entries: EnvEntryInput[]) => withSealedEntries(ws, entries, (sealed) => unwrap(api.PUT("/v1/containers/{id}/apps/env", { params: { path: { id } }, body: { entries: sealed } }))),

	// ── A workspace's layer ────────────────────────────────────────────
	workspaceConfigs: (ws: string) => unwrap(api.GET("/v1/workspaces/{ws}/apps", { params: { path: { ws } } })),
	putWorkspaceConfig: (ws: string, repo: string, name: string, spec: AppSpecInput) => unwrap(api.PUT("/v1/workspaces/{ws}/apps/{repo}/{name}", { params: { path: { ws, repo, name } }, body: full(spec) })),
	deleteWorkspaceConfig: (ws: string, repo: string, name: string) => unwrap(api.DELETE("/v1/workspaces/{ws}/apps/{repo}/{name}", { params: { path: { ws, repo, name } } })),
	saveAsDefault: (ws: string, repo: string) => unwrap(api.POST("/v1/workspaces/{ws}/apps/{repo}/save-as-default", { params: { path: { ws, repo } } })),
	workspaceAppEnv: (ws: string, repo: string, name: string) => unwrap(api.GET("/v1/workspaces/{ws}/apps/{repo}/{name}/env", { params: { path: { ws, repo, name } } })),
	setWorkspaceAppEnv: (ws: string, repo: string, name: string, variable: string, value: string | null, secret: boolean) => withSealedVar(ws, value, secret, (body) => unwrap(api.PUT("/v1/workspaces/{ws}/apps/{repo}/{name}/env/{var}", { params: { path: { ws, repo, name, var: variable } }, body }))),
	removeWorkspaceAppEnv: (ws: string, repo: string, name: string, variable: string) => unwrap(api.DELETE("/v1/workspaces/{ws}/apps/{repo}/{name}/env/{var}", { params: { path: { ws, repo, name, var: variable } } })),
	workspaceEnv: (ws: string) => unwrap(api.GET("/v1/workspaces/{ws}/apps/env", { params: { path: { ws } } })),
	putWorkspaceEnv: (ws: string, entries: EnvEntryInput[]) => withSealedEntries(ws, entries, (sealed) => unwrap(api.PUT("/v1/workspaces/{ws}/apps/env", { params: { path: { ws } }, body: { entries: sealed } }))),
	settings: (ws: string) => unwrap(api.GET("/v1/workspaces/{ws}/apps/settings", { params: { path: { ws } } })),
	/** Only the fields given change: the runner the apps run on, the domain their addresses are under, who can open new previews. */
	putSettings: (ws: string, patch: { runnerId?: string | null; domain?: string | null; previewVisibility?: "team" | "public" }) => unwrap(api.PUT("/v1/workspaces/{ws}/apps/settings", { params: { path: { ws } }, body: patch })),

	// ── A workspace's own apps (run from its copy of each repository) ──
	workspaceView: (ws: string) => unwrap(api.GET("/v1/workspaces/{ws}/apps/view", { params: { path: { ws } } })),
	workspaceRunning: (ws: string) => unwrap(api.GET("/v1/workspaces/{ws}/apps/running", { params: { path: { ws } } })),
	workspaceAction: (ws: string, repo: string, name: string, kind: AppRowAction, keepData?: boolean, renameHost?: boolean) => {
		const init = { params: { path: { ws, repo, name } }, body: action(keepData, renameHost) };
		if (kind === "rotate-link") return unwrap(api.POST("/v1/workspaces/{ws}/apps/{repo}/{name}/rotate-link", init));
		if (kind === "start") return unwrap(api.POST("/v1/workspaces/{ws}/apps/{repo}/{name}/start", init));
		if (kind === "stop") return unwrap(api.POST("/v1/workspaces/{ws}/apps/{repo}/{name}/stop", init));
		if (kind === "restart") return unwrap(api.POST("/v1/workspaces/{ws}/apps/{repo}/{name}/restart", init));
		return unwrap(api.POST("/v1/workspaces/{ws}/apps/{repo}/{name}/reset", init));
	},
	workspaceTerminal: (ws: string, repo: string, name: string) => unwrap(api.POST("/v1/workspaces/{ws}/apps/{repo}/{name}/terminal", { params: { path: { ws, repo, name } } })),
	workspaceLogs: (ws: string, repo: string, name: string, since = 0) => unwrap(api.GET("/v1/workspaces/{ws}/apps/{repo}/{name}/logs", { params: { path: { ws, repo, name }, query: { since } } })),

	// ── A workspace's environments (its apps from a branch per repository, no project) ──
	environments: (ws: string) => unwrap(api.GET("/v1/workspaces/{ws}/app-environments", { params: { path: { ws } } })),
	createEnvironment: (ws: string, body: { name: string; sources?: { repo: string; branch: string | null }[]; start?: boolean }) => unwrap(api.POST("/v1/workspaces/{ws}/app-environments", { params: { path: { ws } }, body })),
	patchEnvironment: (ws: string, env: string, body: { name?: string; sources?: { repo: string; branch: string | null }[] }) => unwrap(api.PATCH("/v1/workspaces/{ws}/app-environments/{env}", { params: { path: { ws, env } }, body })),
	deleteEnvironment: (ws: string, env: string) => unwrap(api.DELETE("/v1/workspaces/{ws}/app-environments/{env}", { params: { path: { ws, env } } })),
	environmentView: (ws: string, env: string) => unwrap(api.GET("/v1/workspaces/{ws}/app-environments/{env}/view", { params: { path: { ws, env } } })),
	environmentAction: (ws: string, env: string, repo: string, name: string, kind: AppAction, keepData?: boolean, renameHost?: boolean) => {
		const init = { params: { path: { ws, env, repo, name } }, body: action(keepData, renameHost) };
		if (kind === "start") return unwrap(api.POST("/v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/start", init));
		if (kind === "stop") return unwrap(api.POST("/v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/stop", init));
		if (kind === "restart") return unwrap(api.POST("/v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/restart", init));
		return unwrap(api.POST("/v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/reset", init));
	},
	environmentAll: (ws: string, env: string, kind: "start" | "stop") => {
		const init = { params: { path: { ws, env } }, body: {} };
		return kind === "start" ? unwrap(api.POST("/v1/workspaces/{ws}/app-environments/{env}/apps/start", init)) : unwrap(api.POST("/v1/workspaces/{ws}/app-environments/{env}/apps/stop", init));
	},
	environmentTerminal: (ws: string, env: string, repo: string, name: string) => unwrap(api.POST("/v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/terminal", { params: { path: { ws, env, repo, name } } })),
	environmentLogs: (ws: string, env: string, repo: string, name: string, since = 0) => unwrap(api.GET("/v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/logs", { params: { path: { ws, env, repo, name }, query: { since } } })),
	environmentAppEnv: (ws: string, env: string, repo: string, name: string) => unwrap(api.GET("/v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/env", { params: { path: { ws, env, repo, name } } })),
	setEnvironmentAppEnv: (ws: string, env: string, repo: string, name: string, variable: string, value: string | null, secret: boolean) =>
		withSealedVar(ws, value, secret, (body) => unwrap(api.PUT("/v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/env/{var}", { params: { path: { ws, env, repo, name, var: variable } }, body }))),
	removeEnvironmentAppEnv: (ws: string, env: string, repo: string, name: string, variable: string) => unwrap(api.DELETE("/v1/workspaces/{ws}/app-environments/{env}/apps/{repo}/{name}/env/{var}", { params: { path: { ws, env, repo, name, var: variable } } })),
	/** A repository's branches on its remote, newest first. */
	repoBranches: (ws: string, repoId: string) => unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/branches", { params: { path: { ws, id: repoId } } })),

	// ── Apps the agent proposed in a chat ─────────────────────────────
	confirmProposal: (chatId: string, messageId: string, index: number, body: { layer: "workspace" | "project"; projectId?: string; name: string; spec: AppSpecInput; secrets?: AppSecretProposal[] }) =>
		unwrap(api.POST("/v1/chats/{id}/messages/{messageId}/apps/{index}", { params: { path: { id: chatId, messageId, index } }, body: { ...body, ...full(body.spec) } })),
	skipProposal: (chatId: string, messageId: string, index: number) => unwrap(api.POST("/v1/chats/{id}/messages/{messageId}/apps/{index}/skip", { params: { path: { id: chatId, messageId, index } } })),

	// ── An org's defaults, per repository ──────────────────────────────
	orgConfigs: (org: string, repo: string) => unwrap(api.GET("/v1/orgs/{org}/repos/{repo}/apps", { params: { path: { org, repo } } })),
	putOrgConfig: (org: string, repo: string, name: string, spec: AppSpecInput) => unwrap(api.PUT("/v1/orgs/{org}/repos/{repo}/apps/{name}", { params: { path: { org, repo, name } }, body: full(spec) })),
	deleteOrgConfig: (org: string, repo: string, name: string) => unwrap(api.DELETE("/v1/orgs/{org}/repos/{repo}/apps/{name}", { params: { path: { org, repo, name } } })),

	// ── Opening a team app ─────────────────────────────────────────────
	ticket: (url: string) => unwrap(api.POST("/v1/hosted/auth/ticket", { body: { url } })),
};

export type WorkspaceAppsSettingsDto = components["schemas"]["WorkspaceAppsSettings"];

