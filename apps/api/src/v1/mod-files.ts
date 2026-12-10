import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { ModLiveFiles, ModSettings, PatchModSettingsBody, SaveModLiveFilesBody, SavedModLiveFiles } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { findMod } from "../lib/mods/catalog.ts";
import { createDraft, decideDraft, draftDto, liveFiles, modFileSource, registerModFileSource, type ModActor } from "../lib/mods/drafts.ts";
import { HEALTH_CHECKS_MOD, healthCheckSource } from "../lib/mods/health-check-files.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace, satisfies } from "../lib/workspace-scope.ts";

const tags = ["mods"];
const ModParams = z.object({ ws: z.string(), mod: z.string() });
const WsParam = z.object({ ws: z.string() });

const getFiles = createRoute({
	method: "get",
	path: "/workspaces/{ws}/mods/{mod}/live-files",
	tags,
	summary: "A mod's files as they are in this workspace now, with the config it keeps as files (the health-checks mod's `checks/*.yaml` are the workspace's flows). Change them with a draft (`POST …/drafts`), or by hand with PUT",
	request: { params: ModParams },
	responses: { 200: jsonRes(ModLiveFiles), ...errorResponses },
});
const saveFiles = createRoute({
	method: "put",
	path: "/workspaces/{ws}/mods/{mod}/live-files",
	tags,
	summary: "Change a mod's config files by hand: saved straight away, as a draft approved at once (in the mod's history). Only the config paths (`live`); the mod's own files change through drafts. 400 `mod_has_problems` / `unknown_environment`, 409 `draft_stale` when a check changed meanwhile",
	request: { params: ModParams, body: jsonBody(SaveModLiveFilesBody) },
	responses: { 200: jsonRes(SavedModLiveFiles), ...errorResponses },
});
const getSettings = createRoute({
	method: "get",
	path: "/workspaces/{ws}/mod-settings",
	tags,
	summary: "Who can change mods here: whether an agent's change to a mod waits for a person (`review`) or applies at once (`apply`)",
	request: { params: WsParam },
	responses: { 200: jsonRes(ModSettings), ...errorResponses },
});
const patchSettings = createRoute({
	method: "patch",
	path: "/workspaces/{ws}/mod-settings",
	tags,
	summary: "Set whether agents' changes to mods wait for review or apply at once (workspace owners). Changes asking for secrets or network access, and changes to org mods, always wait",
	request: { params: WsParam, body: jsonBody(PatchModSettingsBody) },
	responses: { 200: jsonRes(ModSettings), ...errorResponses },
});

/** Mods' config as files (`drafts.ts` → file sources) and the workspace's setting for agents' changes to mods. */
export function registerModFileRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;
	registerModFileSource(HEALTH_CHECKS_MOD, healthCheckSource(deps));

	async function actorFor(c: Context<AppEnv>, ws: string, need: "view" | "edit"): Promise<ModActor> {
		const scope = await requireWorkspace(c, ws, need);
		return { orgId: scope.org.id, workspaceId: scope.workspace.id, userId: scope.auth.user.id, projectId: null, orgRole: scope.orgRole, canEditWorkspace: scope.role !== "viewer" };
	}

	v1.openapi(getFiles, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		const entry = await findMod(db, actor, params.mod);
		const source = modFileSource(params.mod);
		const files = await liveFiles(actor, params.mod, entry);
		return c.json({ modId: entry.id, files, live: source ? Object.keys(files).filter((path) => source.owns(path)) : [] }, 200);
	});

	v1.openapi(saveFiles, async (c) => {
		const params = c.req.valid("param");
		const body = c.req.valid("json");
		const actor = await actorFor(c, params.ws, "edit");
		const entry = await findMod(db, actor, params.mod);
		const source = modFileSource(params.mod);
		if (!source) throw new RequestError(409, "no_live_files", `${params.mod} keeps no config as files; change it with a draft`);
		const outside = Object.keys(body.files).filter((path) => !source.owns(path));
		if (outside.length) throw new RequestError(400, "not_live_files", `Not config files of ${params.mod}: ${outside.join(", ")}. Change those with a draft.`);
		const row = await createDraft(db, actor, { modId: params.mod, summary: body.summary, changes: body.files, by: actor.userId });
		let decided: typeof row;
		try {
			decided = await decideDraft(db, actor, row.id, "approve");
		} catch (err) {
			// Not saved: nothing is left waiting either.
			await decideDraft(db, actor, row.id, "reject", err instanceof Error ? err.message : String(err)).catch(() => undefined);
			throw err;
		}
		deps.broker.publish(`ws:${actor.workspaceId}`, "mods.changed", { modId: params.mod });
		return c.json({ draft: await draftDto(db, actor, decided, entry) }, 200);
	});

	v1.openapi(getSettings, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json({ aiChanges: scope.workspace.modAiChanges, canChange: satisfies(scope.role, "own") }, 200);
	});

	v1.openapi(patchSettings, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		const { aiChanges } = c.req.valid("json");
		await db.update(workspace).set({ modAiChanges: aiChanges }).where(eq(workspace.id, scope.workspace.id));
		deps.broker.publish(`ws:${scope.workspace.id}`, "mods.changed", { modId: null });
		return c.json({ aiChanges, canChange: true }, 200);
	});
}
