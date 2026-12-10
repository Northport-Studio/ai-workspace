import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import {
	ActionDetail,
	ActionFileContent,
	ActionFiles,
	ActionList,
	ActionLog,
	ActionRunDetail,
	ActionRunFilter,
	ActionRunList,
	ActionSecretList,
	ActionSettings,
	ActionToolbox,
	ActionToolList,
	ActionChatRef,
	GiveActionToChatBody,
	ActionVersion,
	ActionVersionDetail,
	ActionVersionList,
	CommitActionFilesBody,
	CreateActionBody,
	Ok,
	PatchActionBody,
	PatchActionSettingsBody,
	PutActionFolderBody,
	PutActionSecretBody,
	PutActionToolBody,
	RunActionBody,
} from "@yard/shared/contract";

import type { App } from "@yard/api/app.ts";
import { action, actionRun, actionSecret, actionVersion } from "@yard/api/db/schema/index.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { requireMonitorRow } from "@yard/api/lib/monitors/scope.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { requireWorkspace } from "@yard/api/lib/workspace-scope.ts";

/**
 * Actions (docs/public/features/actions.md): a workspace's repeatable scripts and workflows, their versions, files,
 * runs, secrets, toolbox and settings. Every row is authorised by its own workspace; another workspace's id is a 404.
 */

const tags = ["actions"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });
const Archived = z.object({ archived: z.boolean() }).meta({ id: "ArchiveActionBody" });
const Paused = z.object({ paused: z.boolean() }).meta({ id: "PauseActionBody" });
const ToolLog = z.object({ ok: z.boolean(), log: z.string() }).meta({ id: "ActionToolInstall" });
const Pulled = z.object({ versions: z.number().int() }).meta({ id: "ActionsPulled" });

const r = {
	list: createRoute({ method: "get", path: "/workspaces/{ws}/actions", tags, summary: "The workspace's actions and workflows, each with its trigger, kind of steps and last run", request: { params: WsParam, query: z.object({ archived: z.enum(["true", "false"]).optional() }) }, responses: { 200: jsonRes(ActionList), ...errorResponses } }),
	create: createRoute({ method: "post", path: "/workspaces/{ws}/actions", tags, summary: "Create an action: a draft whose first version is a proposal until someone applies it", request: { params: WsParam, body: jsonBody(CreateActionBody) }, responses: { 200: jsonRes(ActionDetail), ...errorResponses } }),
	get: createRoute({ method: "get", path: "/actions/{id}", tags, summary: "An action with its manifest (form, steps, triggers) and tool settings", request: { params: IdParam }, responses: { 200: jsonRes(ActionDetail), ...errorResponses } }),
	patch: createRoute({ method: "patch", path: "/actions/{id}", tags, summary: "Rename an action or change how agents may call it as a tool", request: { params: IdParam, body: jsonBody(PatchActionBody) }, responses: { 200: jsonRes(ActionDetail), ...errorResponses } }),
	remove: createRoute({ method: "delete", path: "/actions/{id}", tags, summary: "Delete an action with its runs; its folder is removed from the actions branch", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } }),
	archive: createRoute({ method: "post", path: "/actions/{id}/archive", tags, summary: "Archive an action (hidden, triggers stop) or bring it back", request: { params: IdParam, body: jsonBody(Archived) }, responses: { 200: jsonRes(ActionDetail), ...errorResponses } }),
	pause: createRoute({ method: "post", path: "/actions/{id}/pause", tags, summary: "Pause or resume an action's triggers; running it by hand still works", request: { params: IdParam, body: jsonBody(Paused) }, responses: { 200: jsonRes(ActionDetail), ...errorResponses } }),
	duplicate: createRoute({ method: "post", path: "/actions/{id}/duplicate", tags, summary: "Copy an action as a new draft", request: { params: IdParam }, responses: { 200: jsonRes(ActionDetail), ...errorResponses } }),
	versions: createRoute({ method: "get", path: "/actions/{id}/versions", tags, summary: "An action's versions and proposals, newest first", request: { params: IdParam }, responses: { 200: jsonRes(ActionVersionList), ...errorResponses } }),
	version: createRoute({ method: "get", path: "/action-versions/{id}", tags, summary: "A version with its diff against the one before it (or the current one, for a proposal)", request: { params: IdParam }, responses: { 200: jsonRes(ActionVersionDetail), ...errorResponses } }),
	apply: createRoute({ method: "post", path: "/action-versions/{id}/apply", tags, summary: "Apply a proposal: it becomes the next numbered version. Runs in progress keep theirs. 409 `invalid_manifest` names what is wrong", request: { params: IdParam }, responses: { 200: jsonRes(ActionVersion), ...errorResponses } }),
	discard: createRoute({ method: "post", path: "/action-versions/{id}/discard", tags, summary: "Discard a proposal", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } }),
	files: createRoute({ method: "get", path: "/actions/{id}/files", tags, summary: "The files of an action at a ref (the current version by default)", request: { params: IdParam, query: z.object({ ref: z.string().max(200).optional() }) }, responses: { 200: jsonRes(ActionFiles), ...errorResponses } }),
	file: createRoute({ method: "get", path: "/actions/{id}/file", tags, summary: "One file of an action at a ref", request: { params: IdParam, query: z.object({ path: z.string().min(1).max(300), ref: z.string().max(200).optional() }) }, responses: { 200: jsonRes(ActionFileContent), ...errorResponses } }),
	commit: createRoute({ method: "post", path: "/actions/{id}/commit", tags, summary: "Commit edited files on a branch, as a proposed version", request: { params: IdParam, body: jsonBody(CommitActionFilesBody) }, responses: { 200: jsonRes(ActionVersion), ...errorResponses } }),
	run: createRoute({ method: "post", path: "/actions/{id}/runs", tags, summary: "Run an action with its form's inputs (file inputs are paths in the workspace: uploads/, files/). Queued while the workspace runs as many as it allows", request: { params: IdParam, body: jsonBody(RunActionBody) }, responses: { 200: jsonRes(ActionRunDetail), ...errorResponses } }),
	runs: createRoute({ method: "get", path: "/workspaces/{ws}/action-runs", tags, summary: "Runs of the workspace's actions, newest first", request: { params: WsParam, query: z.object({ filter: ActionRunFilter.default("all"), action: z.string().optional(), limit: z.coerce.number().int().min(1).max(500).default(100) }) }, responses: { 200: jsonRes(ActionRunList), ...errorResponses } }),
	runDetail: createRoute({ method: "get", path: "/action-runs/{id}", tags, summary: "A run with every step's status, duration, events and the files it made", request: { params: IdParam }, responses: { 200: jsonRes(ActionRunDetail), ...errorResponses } }),
	runLog: createRoute({ method: "get", path: "/action-runs/{id}/log", tags, summary: "A step's log (secrets masked, the last 256 KB)", request: { params: IdParam, query: z.object({ step: z.string().max(64) }) }, responses: { 200: jsonRes(ActionLog), ...errorResponses } }),
	approve: createRoute({ method: "post", path: "/action-runs/{id}/approve", tags, summary: "Approve the step a run waits at (or confirm a wait in Yard); only its approvers may", request: { params: IdParam }, responses: { 200: jsonRes(ActionRunDetail), ...errorResponses } }),
	cancel: createRoute({ method: "post", path: "/action-runs/{id}/cancel", tags, summary: "Cancel a run", request: { params: IdParam }, responses: { 200: jsonRes(ActionRunDetail), ...errorResponses } }),
	diagnose: createRoute({ method: "post", path: "/action-runs/{id}/diagnose", tags, summary: "Ask the agent in the action's chat what went wrong in a failed run", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } }),
	secrets: createRoute({ method: "get", path: "/workspaces/{ws}/action-secrets", tags, summary: "Secrets of actions: names, scopes, who uses them; never values", request: { params: WsParam }, responses: { 200: jsonRes(ActionSecretList), ...errorResponses } }),
	addSecret: createRoute({ method: "post", path: "/workspaces/{ws}/action-secrets", tags, summary: "Add a secret (sealed in the browser), or only name it", request: { params: WsParam, body: jsonBody(PutActionSecretBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } }),
	putSecret: createRoute({ method: "put", path: "/action-secrets/{id}", tags, summary: "Change a secret's value or scope", request: { params: IdParam, body: jsonBody(PutActionSecretBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } }),
	deleteSecret: createRoute({ method: "delete", path: "/action-secrets/{id}", tags, summary: "Delete a secret", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } }),
	toolbox: createRoute({ method: "get", path: "/workspaces/{ws}/action-toolbox", tags, summary: "The toolbox (programs with their install scripts and where they are cached) and the files/ folders actions share", request: { params: WsParam }, responses: { 200: jsonRes(ActionToolbox), ...errorResponses } }),
	putTool: createRoute({ method: "post", path: "/workspaces/{ws}/action-toolbox/tools", tags, summary: "Add or replace a tool and install it on the runner", request: { params: WsParam, body: jsonBody(PutActionToolBody) }, responses: { 200: jsonRes(ToolLog), ...errorResponses } }),
	deleteTool: createRoute({ method: "delete", path: "/workspaces/{ws}/action-toolbox/tools/{id}", tags, summary: "Remove a tool from the toolbox", request: { params: z.object({ ws: z.string(), id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } }),
	putFolder: createRoute({ method: "post", path: "/workspaces/{ws}/action-toolbox/folders", tags, summary: "Name a files/ folder and how long its contents are kept", request: { params: WsParam, body: jsonBody(PutActionFolderBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } }),
	deleteFolder: createRoute({ method: "delete", path: "/workspaces/{ws}/action-toolbox/folders/{id}", tags, summary: "Forget a files/ folder (its files stay)", request: { params: z.object({ ws: z.string(), id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } }),
	settings: createRoute({ method: "get", path: "/workspaces/{ws}/action-settings", tags, summary: "Workspace settings › Actions", request: { params: WsParam }, responses: { 200: jsonRes(ActionSettings), ...errorResponses } }),
	putSettings: createRoute({ method: "put", path: "/workspaces/{ws}/action-settings", tags, summary: "Change Workspace settings › Actions (owners)", request: { params: WsParam, body: jsonBody(PatchActionSettingsBody) }, responses: { 200: jsonRes(ActionSettings), ...errorResponses } }),
	chat: createRoute({ method: "post", path: "/actions/{id}/chat", tags, summary: "The action's own chat (made the first time): where its agent changes it, runs its agent steps and reads its failures", request: { params: IdParam }, responses: { 200: jsonRes(ActionChatRef), ...errorResponses } }),
	tools: createRoute({ method: "get", path: "/workspaces/{ws}/action-tools", tags, summary: "The actions an agent of a project (or a chat) may call as tools, with their parameters", request: { params: WsParam, query: z.object({ container: z.string().optional(), chat: z.string().optional() }) }, responses: { 200: jsonRes(ActionToolList), ...errorResponses } }),
	giveChat: createRoute({ method: "post", path: "/actions/{id}/chats", tags, summary: "Give a chat's agent this action as a tool (an action dropped into its composer)", request: { params: IdParam, body: jsonBody(GiveActionToChatBody) }, responses: { 200: jsonRes(Ok), ...errorResponses } }),
	pull: createRoute({ method: "post", path: "/workspaces/{ws}/action-settings/pull", tags, summary: "Fetch the actions repository's remote: commits made elsewhere become versions as the settings say", request: { params: WsParam }, responses: { 200: jsonRes(Pulled), ...errorResponses } }),
};

export default function registerActionRoutes(v1: App, deps: AppDeps): void {
	const actions = () => deps.actions;
	const authorOf = (scope: { auth: { user: { id: string } } }) => ({ userId: scope.auth.user.id });

	v1.openapi(r.list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await actions().list(scope.workspace.id, { archived: c.req.valid("query").archived === "true" }), 200);
	});

	v1.openapi(r.create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		const row = await actions().create({ id: scope.workspace.id, orgId: scope.org.id }, body, authorOf(scope));
		// Described rather than written: the agent builds it in the action's chat.
		if (body.describe?.trim() && !body.files.length) await actions().runs.buildFromDescription(row, scope.auth.user.id, body.describe, body.agentId, { context: body.context, contextPaths: body.contextPaths }).catch((err) => console.error(JSON.stringify({ tag: "action_describe_failed", actionId: row.id, error: String(err) })));
		return c.json(await actions().detail((await actions().byId(row.id)) ?? row, true), 200);
	});

	v1.openapi(r.get, async (c) => {
		const { row, canEdit } = await requireMonitorRow(c, action, c.req.valid("param").id, "view", "action_not_found");
		return c.json(await actions().detail(row, canEdit), 200);
	});

	v1.openapi(r.patch, async (c) => {
		const { row } = await requireMonitorRow(c, action, c.req.valid("param").id, "edit", "action_not_found");
		return c.json(await actions().detail(await actions().patch(row, c.req.valid("json")), true), 200);
	});

	v1.openapi(r.remove, async (c) => {
		const { row, scope } = await requireMonitorRow(c, action, c.req.valid("param").id, "edit", "action_not_found");
		await actions().remove(row, authorOf(scope));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(r.archive, async (c) => {
		const { row } = await requireMonitorRow(c, action, c.req.valid("param").id, "edit", "action_not_found");
		return c.json(await actions().detail(await actions().setArchived(row, c.req.valid("json").archived), true), 200);
	});

	v1.openapi(r.pause, async (c) => {
		const { row } = await requireMonitorRow(c, action, c.req.valid("param").id, "edit", "action_not_found");
		return c.json(await actions().detail(await actions().setPaused(row, c.req.valid("json").paused), true), 200);
	});

	v1.openapi(r.duplicate, async (c) => {
		const { row, scope } = await requireMonitorRow(c, action, c.req.valid("param").id, "edit", "action_not_found");
		return c.json(await actions().detail(await actions().duplicate(row, authorOf(scope)), true), 200);
	});

	v1.openapi(r.versions, async (c) => {
		const { row } = await requireMonitorRow(c, action, c.req.valid("param").id, "view", "action_not_found");
		return c.json({ versions: await actions().versions(row) }, 200);
	});

	v1.openapi(r.version, async (c) => {
		const { row } = await requireMonitorRow(c, actionVersion, c.req.valid("param").id, "view", "version_not_found");
		const [v] = await actions().toVersions([row]);
		return c.json({ ...v!, diff: await actions().diffOf(row) }, 200);
	});

	v1.openapi(r.apply, async (c) => {
		const { row, scope } = await requireMonitorRow(c, actionVersion, c.req.valid("param").id, "edit", "version_not_found");
		const applied = await actions().apply(row, scope.auth.user.id);
		const [v] = await actions().toVersions([applied]);
		return c.json(v!, 200);
	});

	v1.openapi(r.discard, async (c) => {
		const { row } = await requireMonitorRow(c, actionVersion, c.req.valid("param").id, "edit", "version_not_found");
		await actions().discard(row);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(r.files, async (c) => {
		const { row } = await requireMonitorRow(c, action, c.req.valid("param").id, "view", "action_not_found");
		const ref = await refOf(row, c.req.valid("query").ref);
		const listed = await actions().git(row.workspaceId, { op: "list", ref, slug: row.slug });
		return c.json({ ref, files: listed.files }, 200);
	});

	v1.openapi(r.file, async (c) => {
		const { row } = await requireMonitorRow(c, action, c.req.valid("param").id, "view", "action_not_found");
		const q = c.req.valid("query");
		const ref = await refOf(row, q.ref);
		const read = await actions().git(row.workspaceId, { op: "read", ref, slug: row.slug, path: q.path });
		if (read.content === null) throw notFound("file_not_found");
		return c.json({ ref, path: q.path, content: read.content }, 200);
	});

	v1.openapi(r.commit, async (c) => {
		const { row, scope } = await requireMonitorRow(c, action, c.req.valid("param").id, "edit", "action_not_found");
		const body = c.req.valid("json");
		const version = await actions().propose(row, { branch: body.branch, writes: body.files, summary: body.message, by: authorOf(scope) });
		const [v] = await actions().toVersions([version]);
		return c.json(v!, 200);
	});

	/** A proposal's or version's commit; the current version's (or the draft's) when none is named. */
	async function refOf(row: typeof action.$inferSelect, ref: string | undefined): Promise<string> {
		if (ref) {
			if (!/^[A-Za-z0-9._\-/]{1,200}$/.test(ref) || ref.includes("..")) throw new RequestError(400, "invalid_ref", "That is not a branch or commit.");
			return ref;
		}
		const v = (await actions().current(row)) ?? (await actions().draftVersion(row));
		if (!v) throw new RequestError(409, "no_version", "This action has no files yet.");
		return v.commitSha;
	}

	// Runs ---------------------------------------------------------------------

	v1.openapi(r.run, async (c) => {
		const { row, scope } = await requireMonitorRow(c, action, c.req.valid("param").id, "edit", "action_not_found");
		const body = c.req.valid("json");
		const run = await actions().runs.start(row, body, { userId: scope.auth.user.id, trigger: scope.auth.apiKey ? "cli" : Object.keys(body.inputs).length ? "form" : "manual" });
		return c.json(await actions().runs.detail(run, scope.auth.user.id), 200);
	});

	v1.openapi(r.runs, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const q = c.req.valid("query");
		if (q.action) {
			const owned = await actions().byId(q.action);
			if (!owned || owned.workspaceId !== scope.workspace.id) throw notFound("action_not_found");
		}
		return c.json({ runs: await actions().runs.list(scope.workspace.id, q.filter, scope.auth.user.id, { actionId: q.action, limit: q.limit }) }, 200);
	});

	v1.openapi(r.runDetail, async (c) => {
		const { row, scope } = await requireMonitorRow(c, actionRun, c.req.valid("param").id, "view", "run_not_found");
		return c.json(await actions().runs.detail(row, scope.auth.user.id), 200);
	});

	v1.openapi(r.runLog, async (c) => {
		const { row } = await requireMonitorRow(c, actionRun, c.req.valid("param").id, "view", "run_not_found");
		return c.json(await actions().runs.log(row, c.req.valid("query").step), 200);
	});

	v1.openapi(r.approve, async (c) => {
		const { row, scope } = await requireMonitorRow(c, actionRun, c.req.valid("param").id, "edit", "run_not_found");
		// A key acts for software (an agent's CLI); approving is a person's word.
		if (scope.auth.apiKey) throw new RequestError(403, "people_only", "Only a person signed in to Yard approves a step.");
		const run = await actions().runs.approve(row, scope.auth.user.id);
		return c.json(await actions().runs.detail(run, scope.auth.user.id), 200);
	});

	v1.openapi(r.cancel, async (c) => {
		const { row, scope } = await requireMonitorRow(c, actionRun, c.req.valid("param").id, "edit", "run_not_found");
		await actions().runs.cancel(row);
		return c.json(await actions().runs.detail((await actions().runs.byId(row.id)) ?? row, scope.auth.user.id), 200);
	});

	v1.openapi(r.diagnose, async (c) => {
		const { row, scope } = await requireMonitorRow(c, actionRun, c.req.valid("param").id, "edit", "run_not_found");
		if (row.status !== "failed") throw new RequestError(409, "not_failed", "Only a failed run is diagnosed.");
		void actions().runs.diagnose(row, { userId: scope.auth.user.id }).catch(() => undefined);
		return c.json({ ok: true as const }, 200);
	});

	// Secrets, toolbox, settings ---------------------------------------------------

	v1.openapi(r.secrets, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ secrets: await actions().secrets.list(scope.workspace.id) }, 200);
	});

	v1.openapi(r.addSecret, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		await actions().secrets.put({ id: scope.workspace.id, orgId: scope.org.id }, c.req.valid("json"), { userId: scope.auth.user.id });
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(r.putSecret, async (c) => {
		const { row, scope } = await requireMonitorRow(c, actionSecret, c.req.valid("param").id, "edit", "secret_not_found");
		await actions().secrets.put({ id: row.workspaceId, orgId: row.orgId }, c.req.valid("json"), { userId: scope.auth.user.id }, row);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(r.deleteSecret, async (c) => {
		const { row } = await requireMonitorRow(c, actionSecret, c.req.valid("param").id, "edit", "secret_not_found");
		await actions().secrets.remove(row);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(r.toolbox, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await actions().toolbox.list(scope.workspace.id), 200);
	});

	v1.openapi(r.putTool, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		return c.json(await actions().toolbox.putTool(scope.workspace.id, c.req.valid("json")), 200);
	});

	v1.openapi(r.deleteTool, async (c) => {
		const p = c.req.valid("param");
		const scope = await requireWorkspace(c, p.ws, "edit");
		await actions().toolbox.removeTool(scope.workspace.id, p.id);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(r.putFolder, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		await actions().toolbox.putFolder(scope.workspace.id, c.req.valid("json"));
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(r.deleteFolder, async (c) => {
		const p = c.req.valid("param");
		const scope = await requireWorkspace(c, p.ws, "edit");
		await actions().toolbox.removeFolder(scope.workspace.id, p.id);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(r.settings, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const { pushedAt: _p, pushError: _e, ...s } = await actions().settings(scope.workspace.id);
		return c.json(s, 200);
	});

	v1.openapi(r.putSettings, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		return c.json(await actions().putSettings(scope.workspace.id, c.req.valid("json")), 200);
	});

	v1.openapi(r.chat, async (c) => {
		const { row, scope } = await requireMonitorRow(c, action, c.req.valid("param").id, "edit", "action_not_found");
		const made = await actions().runs.actionChat(row, scope.auth.user.id);
		if (!made) throw notFound("chat_not_found");
		return c.json({ chatId: made.id }, 200);
	});

	v1.openapi(r.tools, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const q = c.req.valid("query");
		return c.json({ tools: await actions().toolsFor(scope.workspace.id, { containerId: q.container ?? null, chatId: q.chat ?? null }) }, 200);
	});

	v1.openapi(r.giveChat, async (c) => {
		const { row } = await requireMonitorRow(c, action, c.req.valid("param").id, "edit", "action_not_found");
		const chatRow = await deps.chats.byId(c.req.valid("json").chatId);
		if (!chatRow || chatRow.workspaceId !== row.workspaceId) throw notFound("chat_not_found");
		await actions().giveToChat(row, chatRow.id);
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(r.pull, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "edit");
		return c.json({ versions: await actions().pullRemote(scope.workspace.id, scope.auth.user.id) }, 200);
	});
}
