import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin, RequestError } from "@yard/shared";
import { ActiveModList, CreateModDraft, DecideModDraft, KV_SCOPES, ModDetail, ModDraftDto, ModKvValue, ModList, ModRunResult, ModSummary, NewMod, RunModAction, SetModEnabled, SetModKv } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { container, modInstall } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { activeDto, activeMods, findMod, getKv, installsOf, setKv, summarize, visibleMods, type ModPlace } from "../lib/mods/catalog.ts";
import { createDraft, decideDraft, draftDto, draftRow, draftsOf, draftUpdate, historyOf, mayChange, restoreRevision, type ModActor } from "../lib/mods/drafts.ts";
import { runModAction } from "../lib/mods/runner.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["mods"];
const WsParam = z.object({ ws: z.string() });
const ModParam = z.object({ ws: z.string(), mod: z.string().min(1).max(40) });
const DraftParam = ModParam.extend({ draft: z.string().min(1).max(64) });
const ActionParam = z.object({ ws: z.string(), action: z.string().min(3).max(200) });
const KvParam = ModParam.extend({ key: z.string().min(1).max(200) });
const PlaceQuery = z.object({ project: z.string().max(80).optional() });
const KvQuery = PlaceQuery.extend({ scope: z.enum(KV_SCOPES).default("member") });
const Restore = z.object({ rev: z.number().int().min(1) });
const UpdateResult = z.object({ draft: ModDraftDto.nullable(), conflicts: z.array(z.string()) });

const list = createRoute({ method: "get", path: "/workspaces/{ws}/mods", tags, summary: "Every mod the caller can see here, By Yard ones included, with whether each is on", request: { params: WsParam, query: PlaceQuery }, responses: { 200: jsonRes(ModList), ...errorResponses } });
const active = createRoute({ method: "get", path: "/workspaces/{ws}/active-mods", tags, summary: "The mods that are on here (for the caller and the project given): their kinds, actions and views", request: { params: WsParam, query: PlaceQuery }, responses: { 200: jsonRes(ActiveModList), ...errorResponses } });
const show = createRoute({ method: "get", path: "/workspaces/{ws}/mods/{mod}", tags, summary: "One mod with its files, history and drafts", request: { params: ModParam, query: PlaceQuery }, responses: { 200: jsonRes(ModDetail), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/mods", tags, summary: "Start a new mod: a draft of its folder, on nowhere until someone approves it", request: { params: WsParam, body: jsonBody(NewMod) }, responses: { 200: jsonRes(ModDraftDto), ...errorResponses } });
const enable = createRoute({ method: "put", path: "/workspaces/{ws}/mods/{mod}/enabled", tags, summary: "Turn a mod on or off for me, a project, the workspace or the org", request: { params: ModParam, body: jsonBody(SetModEnabled) }, responses: { 200: jsonRes(ModSummary), ...errorResponses } });
const draft = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/drafts", tags, summary: "Propose a change to a mod's files; a By Yard mod changed this way becomes a copy", request: { params: ModParam, body: jsonBody(CreateModDraft) }, responses: { 200: jsonRes(ModDraftDto), ...errorResponses } });
const decide = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/drafts/{draft}/decision", tags, summary: "Approve, refine (send a note back) or reject a draft", request: { params: DraftParam, body: jsonBody(DecideModDraft) }, responses: { 200: jsonRes(ModDraftDto), ...errorResponses } });
const restore = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/restore", tags, summary: "Put an earlier version of a mod back, as a new version", request: { params: ModParam, body: jsonBody(Restore) }, responses: { 200: jsonRes(ModDetail), ...errorResponses } });
const update = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/update", tags, summary: "A copy of a By Yard mod: a draft with Yard's newer version merged under the copy's changes", request: { params: ModParam }, responses: { 200: jsonRes(UpdateResult), ...errorResponses } });
const run = createRoute({ method: "post", path: "/workspaces/{ws}/mod-actions/{action}/run", tags, summary: "Run a mod's action; one that writes must be approved by the person first", request: { params: ActionParam, body: jsonBody(RunModAction) }, responses: { 200: jsonRes(ModRunResult), ...errorResponses } });
const kvGet = createRoute({ method: "get", path: "/workspaces/{ws}/mods/{mod}/kv/{key}", tags, summary: "A value from a mod's key–value cache, for me, the project or the org", request: { params: KvParam, query: KvQuery }, responses: { 200: jsonRes(ModKvValue), ...errorResponses } });
const kvSet = createRoute({ method: "put", path: "/workspaces/{ws}/mods/{mod}/kv/{key}", tags, summary: "Keep a value in a mod's key–value cache (null removes it)", request: { params: KvParam, query: KvQuery, body: jsonBody(SetModKv) }, responses: { 200: jsonRes(ModKvValue), ...errorResponses } });

/**
 * Mods, step 1 (docs/public/mods/; plan 03). Anyone who may open the workspace sees its mods and runs actions that
 * read; changing data, mods or where they are on needs edit rights there (and an org admin for the org's).
 */
export function registerModRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	/** The project id from `ctr_…` or `project:ctr_…`, checked to be in the workspace. */
	async function projectIn(workspaceId: string, raw: string | undefined | null): Promise<string | null> {
		if (!raw) return null;
		const id = raw.startsWith("project:") ? raw.slice(8) : raw;
		const [row] = await db
			.select({ id: container.id })
			.from(container)
			.where(and(eq(container.id, id), eq(container.workspaceId, workspaceId)));
		if (!row) throw new RequestError(404, "project_not_found", "No such project in this workspace");
		return row.id;
	}

	async function actorFor(c: Context<AppEnv>, ws: string, need: "view" | "edit", project?: string | null): Promise<ModActor & { scope: Awaited<ReturnType<typeof requireWorkspace>> }> {
		const scope = await requireWorkspace(c, ws, need);
		const projectId = await projectIn(scope.workspace.id, project);
		return { scope, orgId: scope.org.id, workspaceId: scope.workspace.id, userId: scope.auth.user.id, projectId, orgRole: scope.orgRole, canEditWorkspace: scope.role !== "viewer" };
	}

	const changed = (place: ModPlace, modId: string) => deps.broker.publish(`ws:${place.workspaceId}`, "mods.changed", { modId });

	async function detail(actor: ModActor, modId: string): Promise<z.infer<typeof ModDetail>> {
		const entry = await findMod(db, actor, modId);
		const [summary] = await summarize(db, actor, [entry]);
		const drafts = await draftsOf(db, actor, modId);
		return {
			...summary!,
			manifest: (entry.checked.manifest as Record<string, unknown> | null) ?? null,
			files: entry.files,
			rev: entry.rev,
			history: entry.source === "local" ? await historyOf(db, actor.orgId, modId) : [],
			drafts: await Promise.all(drafts.map((row) => draftDto(db, actor, row, entry))),
			canEdit: actor.canEditWorkspace,
			canAdmin: mayChange(actor, entry.home, entry.homeId),
		};
	}

	v1.openapi(list, async (c) => {
		const actor = await actorFor(c, c.req.valid("param").ws, "view", c.req.valid("query").project);
		return c.json({ mods: await summarize(db, actor, await visibleMods(db, actor)) }, 200);
	});

	v1.openapi(active, async (c) => {
		const actor = await actorFor(c, c.req.valid("param").ws, "view", c.req.valid("query").project);
		return c.json({ mods: (await activeMods(db, actor)).map(activeDto) }, 200);
	});

	v1.openapi(show, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view", c.req.valid("query").project);
		return c.json(await detail(actor, params.mod), 200);
	});

	v1.openapi(create, async (c) => {
		const actor = await actorFor(c, c.req.valid("param").ws, "edit");
		const body = c.req.valid("json");
		const exists = await findMod(db, actor, body.id).then(
			() => true,
			() => false,
		);
		if (exists) throw new RequestError(409, "mod_exists", `There is already a mod "${body.id}"; change it with a draft`);
		const files = body.files ?? {
			"mod.json": `${JSON.stringify({ id: body.id, name: body.name, version: "0.1.0", by: "you", description: "", rules: "rules.md" }, null, 2)}\n`,
			"rules.md": `What agents should know when ${body.name} is on.\n`,
		};
		const row = await createDraft(db, actor, { modId: body.id, summary: body.summary ?? `New mod: ${body.name}`, changes: files, by: actor.userId, home: body.home });
		changed(actor, body.id);
		return c.json(await draftDto(db, actor, row, null), 200);
	});

	v1.openapi(enable, async (c) => {
		const params = c.req.valid("param");
		const body = c.req.valid("json");
		const actor = await actorFor(c, params.ws, body.scope === "user" ? "view" : "edit", body.scope === "project" ? body.scopeId : undefined);
		const entry = await findMod(db, actor, params.mod);
		let scopeId: string;
		if (body.scope === "user") scopeId = actor.userId;
		else if (body.scope === "project") {
			if (!actor.projectId) throw new RequestError(400, "project_required", "Name the project");
			scopeId = actor.projectId;
		} else if (body.scope === "workspace") scopeId = actor.workspaceId;
		else {
			if (!isOrgAdmin(actor.orgRole)) throw new RequestError(403, "forbidden", "Only org admins can turn a mod on or off for the org.");
			scopeId = actor.orgId;
		}
		const version = entry.checked.manifest?.version ?? "0.0.0";
		await db
			.insert(modInstall)
			.values({ orgId: actor.orgId, modId: entry.id, scope: body.scope, scopeId, source: entry.source, version, enabled: body.enabled, installedBy: actor.userId })
			.onConflictDoUpdate({ target: [modInstall.orgId, modInstall.modId, modInstall.scope, modInstall.scopeId], set: { enabled: body.enabled, version, updatedAt: new Date() } });
		changed(actor, entry.id);
		const [summary] = await summarize(db, actor, [entry], await installsOf(db, actor.orgId));
		return c.json(summary!, 200);
	});

	v1.openapi(draft, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "edit");
		const entry = await findMod(db, actor, params.mod);
		const body = c.req.valid("json");
		const row = await createDraft(db, actor, { modId: entry.id, summary: body.summary, changes: body.files, by: actor.userId, baseRev: body.baseRev });
		changed(actor, entry.id);
		return c.json(await draftDto(db, actor, row, entry), 200);
	});

	v1.openapi(decide, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		const row = await draftRow(db, actor.orgId, params.draft);
		if (row.modId !== params.mod) throw new RequestError(404, "draft_not_found", "No such draft");
		const body = c.req.valid("json");
		const decided = await decideDraft(db, actor, row.id, body.decision, body.feedback);
		changed(actor, row.modId);
		return c.json(await draftDto(db, actor, decided), 200);
	});

	v1.openapi(restore, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		await restoreRevision(db, actor, params.mod, c.req.valid("json").rev);
		changed(actor, params.mod);
		return c.json(await detail(actor, params.mod), 200);
	});

	v1.openapi(update, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "edit");
		const { draft: row, conflicts } = await draftUpdate(db, actor, params.mod, actor.userId);
		if (row) changed(actor, params.mod);
		return c.json({ draft: row ? await draftDto(db, actor, row) : null, conflicts }, 200);
	});

	v1.openapi(run, async (c) => {
		const params = c.req.valid("param");
		const body = c.req.valid("json");
		const actor = await actorFor(c, params.ws, "view", body.project);
		const result = await runModAction(deps, { place: actor, by: actor.userId, action: params.action, args: body.with, approved: body.approved, canWrite: actor.canEditWorkspace });
		return c.json(result, 200);
	});

	/** A mod's cache: the member's own needs only view rights; the project's and the org's need edit rights to write. */
	const kvPlace = async (c: Context<AppEnv>, params: { ws: string; mod: string }, query: { scope: (typeof KV_SCOPES)[number]; project?: string }, write: boolean) => {
		const actor = await actorFor(c, params.ws, write && query.scope !== "member" ? "edit" : "view", query.project);
		if (write && query.scope === "org" && !isOrgAdmin(actor.orgRole)) throw new RequestError(403, "forbidden", "Only org admins can change org-wide values.");
		const entry = await findMod(db, actor, params.mod);
		return { orgId: actor.orgId, modId: entry.id, scope: query.scope, userId: actor.userId, projectId: actor.projectId };
	};

	v1.openapi(kvGet, async (c) => {
		const params = c.req.valid("param");
		const place = await kvPlace(c, params, c.req.valid("query"), false);
		const found = await getKv(db, place, params.key);
		return c.json({ key: params.key, value: found?.value ?? null, updatedAt: found?.updatedAt.toISOString() ?? null }, 200);
	});

	v1.openapi(kvSet, async (c) => {
		const params = c.req.valid("param");
		const query = c.req.valid("query");
		const body = c.req.valid("json");
		const place = await kvPlace(c, params, { ...query, project: body.project ?? query.project }, true);
		await setKv(db, place, params.key, body.value ?? null);
		return c.json({ key: params.key, value: body.value ?? null, updatedAt: new Date().toISOString() }, 200);
	});
}
