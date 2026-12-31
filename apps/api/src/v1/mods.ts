import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin, RequestError, workspaceHref } from "@yard/shared";
import {
	ActiveModList,
	FoldMods,
	FoldModsResult,
	CreateModDraft,
	CreateModWebhook,
	DecideModDraft,
	InspectModRepo,
	InstalledFromRepo,
	InstallModsFromRepo,
	KV_SCOPES,
	ModLockDto,
	ModPublished,
	ModPublishPlan,
	ModRepoDto,
	ModRepoSearch,
	PublishMod,
	ModDetail,
	ModDraftDto,
	ModKvList,
	ModKvValue,
	ModList,
	ModRunList,
	PendingMod,
	ModReportDto,
	ModRunResult,
	ModSetupDto,
	ModSummary,
	ModWebhookCreated,
	ModWebhookEvents,
	ModWebhookList,
	NewMod,
	PutModSecret,
	PutModSetupAnswer,
	PutModConsent,
	ReportModBroken,
	RotateModWebhook,
	ModApproval,
	RequestModApproval,
	RunModAction,
	RunModSystem,
	SetModEnabled,
	SetModKv,
	ModOAuthStart,
	StartModOAuth,
} from "@yard/shared/contract";
import { checkSetupAnswer, guardedNeeds, isAnswerStep, networkHosts } from "@yard/shared/mod";
import { and, eq } from "drizzle-orm";
import { createHash, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { cookieOptions } from "../auth/session.ts";
import { safeNext } from "../lib/github/oauth-state.ts";
import { disconnectOAuth, finishOAuth, MOD_OAUTH_CALLBACK, modOAuthStates, oauthStatus, startOAuth } from "../lib/mods/oauth.ts";
import type { App, AppEnv } from "../app.ts";
import { container, modInstall, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { foldMods } from "../lib/mods/fold.ts";
import { featureAsMod, featureOfModId, setFeatureAsMod } from "../lib/mods/feature-compat.ts";
import { requireOrgAdmin } from "../lib/scope.ts";
import { activeDto, activeMods, allowedNeeds, setAllowedNeeds, clearKv, featuresOff, findMod, foldedInto, getKv, installsOf, isCoreMod, isOn, kvChanged, listKv, modItemId, neededByLinks, needsLinks, setKv, summarize, visibleMods, type ModEntry, type ModPlace } from "../lib/mods/catalog.ts";
import { foldOf, isCoreFeatureMod } from "@yard/shared/mod";
import { modRuns } from "../lib/mods/runs.ts";
import { createDraft, decideDraft, draftDto, draftRow, draftsOf, draftUpdate, historyOf, mayChange, pendingDraft, pendingDrafts, restoreRevision, type ModActor } from "../lib/mods/drafts.ts";
import { deleteModSecret, putModSecret, RATE_LIMIT_KEY, secretStatus } from "../lib/mods/outside.ts";
import { inspectRepo as inspectModRepo, installFromRepo, publishMod, publishPlan, removeMod, searchModRepos, syncLock, updateFromRepo } from "../lib/mods/github.ts";
import { startProjectEvents } from "../lib/mods/project-events.ts";
import { startRepoEvents } from "../lib/mods/repo-events.ts";
import { forgetProjectMods, forgetWorkspaceProjectMods, loadProjectMods, startProjectModsWatch } from "../lib/mods/project-mods.ts";
import { reportBroken } from "../lib/mods/report.ts";
import { actionOwner, runModAction, runModSystem } from "../lib/mods/runner.ts";
import { consumeApproval, issueApproval } from "../lib/mods/approvals.ts";
import { checkCoreCaller, coreAction, isCoreAction } from "../lib/mods/core-actions.ts";
import { createWebhook, deleteWebhook, hasHookSecret, replayWebhookEvent, rotateWebhookSecret, webhookDto, webhookEvents, webhookRow, webhooksOf } from "../lib/mods/webhooks.ts";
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

const reload = createRoute({ method: "post", path: "/workspaces/{ws}/mods/reload", tags, summary: "Read a project's own .yard/mods again now (every project's read so far, when none is named); the mods seen there", request: { params: WsParam, query: PlaceQuery }, responses: { 200: jsonRes(ModList), ...errorResponses } });
const list = createRoute({ method: "get", path: "/workspaces/{ws}/mods", tags, summary: "Every mod the caller can see here, By Yard ones included, with whether each is on", request: { params: WsParam, query: PlaceQuery }, responses: { 200: jsonRes(ModList), ...errorResponses } });
const active = createRoute({ method: "get", path: "/workspaces/{ws}/active-mods", tags, summary: "The mods that are on here (for the caller and the project given): their kinds, actions and views", request: { params: WsParam, query: PlaceQuery }, responses: { 200: jsonRes(ActiveModList), ...errorResponses } });
const show = createRoute({ method: "get", path: "/workspaces/{ws}/mods/{mod}", tags, summary: "One mod with its files, history and drafts", request: { params: ModParam, query: PlaceQuery }, responses: { 200: jsonRes(ModDetail), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/mods", tags, summary: "Start a new mod: a draft of its folder, on nowhere until someone approves it", request: { params: WsParam, body: jsonBody(NewMod) }, responses: { 200: jsonRes(ModDraftDto), ...errorResponses } });
const enable = createRoute({ method: "put", path: "/workspaces/{ws}/mods/{mod}/enabled", tags, summary: "Turn a mod on or off for me, a project, the workspace or the org", request: { params: ModParam, body: jsonBody(SetModEnabled) }, responses: { 200: jsonRes(ModSummary), ...errorResponses } });
const draft = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/drafts", tags, summary: "Propose a change to a mod's files; a By Yard mod changed this way becomes a copy", request: { params: ModParam, body: jsonBody(CreateModDraft) }, responses: { 200: jsonRes(ModDraftDto), ...errorResponses } });
const decide = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/drafts/{draft}/decision", tags, summary: "Approve, refine (send a note back) or reject a draft", request: { params: DraftParam, body: jsonBody(DecideModDraft) }, responses: { 200: jsonRes(ModDraftDto), ...errorResponses } });
const restore = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/restore", tags, summary: "Put an earlier version of a mod back, as a new version", request: { params: ModParam, body: jsonBody(Restore) }, responses: { 200: jsonRes(ModDetail), ...errorResponses } });
const update = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/update", tags, summary: "A copy of a By Yard mod: a draft with Yard's newer version merged under the copy's changes", request: { params: ModParam }, responses: { 200: jsonRes(UpdateResult), ...errorResponses } });
const run = createRoute({ method: "post", path: "/workspaces/{ws}/mod-actions/{action}/run", tags, summary: "Run a mod's action; one that writes, or that asks, runs only with an approval issued for this run", request: { params: ActionParam, body: jsonBody(RunModAction) }, responses: { 200: jsonRes(ModRunResult), ...errorResponses } });
const approve = createRoute({ method: "post", path: "/workspaces/{ws}/mod-actions/{action}/approvals", tags, summary: "The caller confirms one run of a mod's action with these inputs: an approval, good for 5 minutes and one run", request: { params: ActionParam, body: jsonBody(RequestModApproval) }, responses: { 200: jsonRes(ModApproval), ...errorResponses } });
const kvGet = createRoute({ method: "get", path: "/workspaces/{ws}/mods/{mod}/kv/{key}", tags, summary: "A value from a mod's key–value cache, for me, the project or the org", request: { params: KvParam, query: KvQuery }, responses: { 200: jsonRes(ModKvValue), ...errorResponses } });
// Step 2 (plan 04): setup, secrets, webhooks, systems, Report broken.
const SecretParam = ModParam.extend({ name: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/) });
const HookParam = ModParam.extend({ hook: z.string().min(3).max(80) });
const EventParam = HookParam.extend({ event: z.string().regex(/^\d{1,18}$/) });
const SystemParam = ModParam.extend({ system: z.string().min(1).max(120) });
const SecretScopeQuery = z.object({ scope: z.enum(["org", "person"]), project: z.string().max(80).optional() });
const Ok = z.object({ ok: z.boolean() });

// Step 2: mods on GitHub.
const RepoSearchQuery = z.object({ q: z.string().max(200).default("") });
const inspectRepo = createRoute({ method: "post", path: "/workspaces/{ws}/mod-repos/inspect", tags, summary: "What a GitHub repo offers: its mod folders, what each adds and needs, and what is missing here", request: { params: WsParam, body: jsonBody(InspectModRepo) }, responses: { 200: jsonRes(ModRepoDto), ...errorResponses } });
const installRepo = createRoute({ method: "post", path: "/workspaces/{ws}/mod-repos/install", tags, summary: "Install some or all mods of a GitHub repo (and those of its mods they need) and write .yard/mods.lock", request: { params: WsParam, body: jsonBody(InstallModsFromRepo) }, responses: { 200: jsonRes(InstalledFromRepo), ...errorResponses } });
const searchRepos = createRoute({ method: "get", path: "/workspaces/{ws}/mod-repos/search", tags, summary: "Repos with the yard-mod topic, the org's own first", request: { params: WsParam, query: RepoSearchQuery }, responses: { 200: jsonRes(ModRepoSearch), ...errorResponses } });
const lockGet = createRoute({ method: "post", path: "/workspaces/{ws}/mod-repos/lock", tags, summary: "Write .yard/mods.lock again from the mods installed from GitHub, and show it", request: { params: WsParam }, responses: { 200: jsonRes(ModLockDto), ...errorResponses } });
const removeRoute = createRoute({ method: "delete", path: "/workspaces/{ws}/mods/{mod}", tags, summary: "Remove a mod installed from GitHub: its folder, history, cache and webhooks; the lock follows", request: { params: ModParam }, responses: { 200: jsonRes(ModLockDto), ...errorResponses } });
const publishPlanRoute = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/publish/plan", tags, summary: "The version, changelog and checks a publish would use; nothing is sent", request: { params: ModParam, body: jsonBody(PublishMod) }, responses: { 200: jsonRes(ModPublishPlan), ...errorResponses } });
const publishRoute = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/publish", tags, summary: "Publish a mod to GitHub: commit its folder, tag <id>-v<version> and make a release", request: { params: ModParam, body: jsonBody(PublishMod) }, responses: { 200: jsonRes(ModPublished), ...errorResponses } });
const setupGet = createRoute({ method: "get", path: "/workspaces/{ws}/mods/{mod}/setup", tags, summary: "A mod's setup page: its steps, which secrets are set (never their values), its hosts and whether it is waiting out a rate limit", request: { params: ModParam, query: PlaceQuery }, responses: { 200: jsonRes(ModSetupDto), ...errorResponses } });
const setupAnswerPut = createRoute({ method: "put", path: "/workspaces/{ws}/mods/{mod}/setup/{key}", tags, summary: "Keep an org admin's answer to a field or mapping step of a mod's setup (the Jira site, its status mapping) in the mod's org cache", request: { params: ModParam.extend({ key: z.string().min(1).max(64) }), query: PlaceQuery, body: jsonBody(PutModSetupAnswer) }, responses: { 200: jsonRes(ModSetupDto), ...errorResponses } });
const consentPut = createRoute({ method: "put", path: "/workspaces/{ws}/mods/{mod}/consent", tags, summary: "An org admin allows (or takes back) what a mod asks to reach in Yard: reading tasks, projects and agents, adding an agent, core actions on tasks and projects", request: { params: ModParam, query: PlaceQuery, body: jsonBody(PutModConsent) }, responses: { 200: jsonRes(ModSetupDto), ...errorResponses } });
const secretPut = createRoute({ method: "put", path: "/workspaces/{ws}/mods/{mod}/secrets/{name}", tags, summary: "Set a secret the mod lists, for the org (admins) or for me; sealed to the org's vault when it has one", request: { params: SecretParam, query: PlaceQuery, body: jsonBody(PutModSecret) }, responses: { 200: jsonRes(ModSetupDto), ...errorResponses } });
const secretDelete = createRoute({ method: "delete", path: "/workspaces/{ws}/mods/{mod}/secrets/{name}", tags, summary: "Remove a mod's secret, for the org (admins) or for me", request: { params: SecretParam, query: SecretScopeQuery }, responses: { 200: jsonRes(ModSetupDto), ...errorResponses } });
const hookList = createRoute({ method: "get", path: "/workspaces/{ws}/mods/{mod}/webhooks", tags, summary: "A mod's webhooks: addresses, how each is checked, and refusals since the last good call", request: { params: ModParam }, responses: { 200: jsonRes(ModWebhookList), ...errorResponses } });
const hookCreate = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/webhooks", tags, summary: "Make a webhook for one of the mod's systems; its secret is shown this once", request: { params: ModParam, body: jsonBody(CreateModWebhook) }, responses: { 200: jsonRes(ModWebhookCreated), ...errorResponses } });
const hookRotate = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/webhooks/{hook}/rotate", tags, summary: "Give a webhook a new secret (or the service's, pasted); shown this once", request: { params: HookParam, body: jsonBody(RotateModWebhook) }, responses: { 200: jsonRes(ModWebhookCreated), ...errorResponses } });
const hookDelete = createRoute({ method: "delete", path: "/workspaces/{ws}/mods/{mod}/webhooks/{hook}", tags, summary: "Remove a webhook and the calls it kept", request: { params: HookParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const hookEvents = createRoute({ method: "get", path: "/workspaces/{ws}/mods/{mod}/webhooks/{hook}/events", tags, summary: "The calls a webhook kept, newest first, with how each went", request: { params: HookParam }, responses: { 200: jsonRes(ModWebhookEvents), ...errorResponses } });
const hookReplay = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/webhooks/{hook}/events/{event}/replay", tags, summary: "Run a kept call through its system again", request: { params: EventParam }, responses: { 200: jsonRes(ModWebhookEvents), ...errorResponses } });
const systemRun = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/systems/{system}/run", tags, summary: "Run a mod's system now (Sync now), as me", request: { params: SystemParam, body: jsonBody(RunModSystem) }, responses: { 200: jsonRes(ModRunResult), ...errorResponses } });
const report = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/report", tags, summary: "Report broken: Yard's first read of what went wrong, its fixes, and what the agent is given to look further", request: { params: ModParam, body: jsonBody(ReportModBroken) }, responses: { 200: jsonRes(ModReportDto), ...errorResponses } });
// Step 3 (plan 16): a mod's OAuth.
const OAuthParam = ModParam.extend({ provider: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/) });
const oauthStart = createRoute({ method: "post", path: "/workspaces/{ws}/mods/{mod}/oauth/{provider}/start", tags, summary: "Start connecting a mod's OAuth provider: the address to send the browser to", request: { params: OAuthParam, body: jsonBody(StartModOAuth) }, responses: { 200: jsonRes(ModOAuthStart), ...errorResponses } });
const oauthDelete = createRoute({ method: "delete", path: "/workspaces/{ws}/mods/{mod}/oauth/{provider}", tags, summary: "Forget a mod's OAuth tokens, mine or (admins) the org's", request: { params: OAuthParam, query: PlaceQuery }, responses: { 200: jsonRes(ModSetupDto), ...errorResponses } });
const OAUTH_COOKIE = "yard_mod_oauth";
const stateHash = (state: string) => createHash("sha256").update(state).digest("base64url");
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const kvList = createRoute({ method: "get", path: "/workspaces/{ws}/mods/{mod}/kv", tags, summary: "What a mod keeps that I can see (mine, the project's, the org's): keys and sizes, not values", request: { params: ModParam, query: PlaceQuery }, responses: { 200: jsonRes(ModKvList), ...errorResponses } });
const kvClear = createRoute({ method: "delete", path: "/workspaces/{ws}/mods/{mod}/kv", tags, summary: "Clear cache: every value a mod keeps for me, the project or (admins) the org", request: { params: ModParam, query: KvQuery }, responses: { 200: jsonRes(ModKvList), ...errorResponses } });
const runsList = createRoute({ method: "get", path: "/workspaces/{ws}/mods/{mod}/runs", tags, summary: "A mod's runs here, newest first, with who ran each, its steps and how it ended", request: { params: ModParam }, responses: { 200: jsonRes(ModRunList), ...errorResponses } });
const fold = createRoute({ method: "post", path: "/orgs/{org}/mods/fold", tags, summary: "Fold mods into their core apps for the org (tickets and plan into Items, everything into Files), or take that back; org admins, idempotent", request: { params: z.object({ org: z.string() }), body: jsonBody(FoldMods) }, responses: { 200: jsonRes(FoldModsResult), ...errorResponses } });
const kvSet = createRoute({ method: "put", path: "/workspaces/{ws}/mods/{mod}/kv/{key}", tags, summary: "Keep a value in a mod's key–value cache (null removes it)", request: { params: KvParam, query: KvQuery, body: jsonBody(SetModKv) }, responses: { 200: jsonRes(ModKvValue), ...errorResponses } });

/**
 * Mods, step 1 (docs/public/mods/; plan 03). Anyone who may open the workspace sees its mods and runs actions that
 * read; changing data, mods or where they are on needs edit rights there (and an org admin for the org's).
 */
/**
 * The Mods page lists add-ons only (spec D5): no core feature (the checklist runs on the mod runtime but is Yard's)
 * and no folded mod. Both ids still resolve one by one.
 */
const addOns = (mods: ModEntry[]): ModEntry[] => mods.filter((m) => !isCoreMod(m) && !m.checked.manifest?.foldedInto);

export function registerModRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;
	startProjectEvents(deps);
	startRepoEvents(deps);
	startProjectModsWatch(deps);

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
		// A project's own `.yard/mods`, read through its computer.
		if (projectId) await loadProjectMods(deps, { workspaceId: scope.workspace.id, projectId });
		return { scope, orgId: scope.org.id, workspaceId: scope.workspace.id, userId: scope.auth.user.id, projectId, orgRole: scope.orgRole, canEditWorkspace: scope.role !== "viewer" };
	}

	const changed = (place: ModPlace, modId: string) => deps.broker.publish(`ws:${place.workspaceId}`, "mods.changed", { modId });

	/** What a mod being made calls itself: its draft's `mod.json`, or its id. */
	function draftManifest(row: { modId: string; changes: Record<string, string | null> }): { name: string; description: string; icon: string | null; version: string } {
		let manifest: Record<string, unknown> = {};
		try {
			manifest = JSON.parse(row.changes["mod.json"] ?? "{}") as Record<string, unknown>;
		} catch {
			// Not JSON yet: its draft shows the problem.
		}
		const text = (key: string) => (typeof manifest[key] === "string" ? (manifest[key] as string) : null);
		return { name: text("name") ?? row.modId, description: text("description") ?? "", icon: text("icon"), version: text("version") ?? "0.0.0" };
	}

	async function pendingList(actor: ModActor, mods: { id: string }[]): Promise<z.infer<typeof PendingMod>[]> {
		const rows = await pendingDrafts(db, actor, new Set(mods.map((m) => m.id)));
		return Promise.all(
			rows.map(async (row) => {
				const dto = await draftDto(db, actor, row, null);
				return { id: row.modId, name: draftManifest(row).name, summary: row.summary, draftId: row.id, status: row.status as "open" | "refining", by: dto.byName, problems: dto.problems.length, createdAt: dto.createdAt };
			}),
		);
	}

	async function detail(actor: ModActor, modId: string): Promise<z.infer<typeof ModDetail>> {
		const entry = await findMod(db, actor, modId).catch(async (error: unknown) => {
			const row = await pendingDraft(db, actor, modId);
			if (!row) throw error;
			return row;
		});
		if ("modId" in entry) {
			// Being made: only its draft so far.
			const named = draftManifest(entry);
			const home = (entry.home ?? "workspace") as "org" | "workspace" | "user";
			const drafts = await draftsOf(db, actor, modId);
			return {
				id: modId,
				...named,
				by: "you",
				source: "local",
				home,
				projectId: null,
				on: false,
				feature: null,
				foldedInto: null,
				installs: [],
				surfaces: [],
				copiedTo: null,
				copiedFrom: null,
				origin: null,
				openDrafts: drafts.filter((d) => d.status === "open" || d.status === "refining").length,
				problems: [],
				manifest: null,
				files: {},
				rev: 0,
				history: [],
				drafts: await Promise.all(drafts.map((row) => draftDto(db, actor, row, null))),
				canEdit: actor.canEditWorkspace,
				canAdmin: mayChange(actor, home, entry.homeId),
				pending: true,
			};
		}
		const [summary] = await summarize(db, actor, [entry]);
		const drafts = await draftsOf(db, actor, modId);
		return {
			...summary!,
			manifest: (entry.checked.manifest as Record<string, unknown> | null) ?? null,
			files: entry.files,
			rev: entry.rev,
			history: entry.source !== "byyard" ? await historyOf(db, actor.orgId, modId) : [],
			drafts: await Promise.all(drafts.map((row) => draftDto(db, actor, row, entry))),
			canEdit: actor.canEditWorkspace,
			canAdmin: mayChange(actor, entry.home, entry.homeId),
		};
	}

	// Before `/mods/{mod}/…`: `reload` is not a mod.
	v1.openapi(fold, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		const result = await foldMods(db, scope.org.id, scope.auth.user.id, { mods: body.mods, undo: body.undo });
		const spaces = await db.select({ id: workspace.id }).from(workspace).where(eq(workspace.orgId, scope.org.id));
		for (const ws of spaces) for (const m of result.folded) changed({ orgId: scope.org.id, workspaceId: ws.id, userId: scope.auth.user.id, projectId: null }, m.id);
		return c.json(result, 200);
	});

	v1.openapi(reload, async (c) => {
		const ws = c.req.valid("param").ws;
		const project = c.req.valid("query").project;
		const scope = await requireWorkspace(c, ws, "view");
		const projectId = await projectIn(scope.workspace.id, project);
		if (projectId) forgetProjectMods(projectId);
		else forgetWorkspaceProjectMods(scope.workspace.id);
		const actor = await actorFor(c, ws, "view", project);
		deps.broker.publish(`ws:${actor.workspaceId}`, "mods.changed", { modId: null, projectId });
		const mods = await visibleMods(db, actor);
		return c.json({ mods: await summarize(db, actor, addOns(mods), undefined, mods), pending: await pendingList(actor, mods) }, 200);
	});

	v1.openapi(list, async (c) => {
		const actor = await actorFor(c, c.req.valid("param").ws, "view", c.req.valid("query").project);
		const mods = await visibleMods(db, actor);
		return c.json({ mods: await summarize(db, actor, addOns(mods), undefined, mods), pending: await pendingList(actor, mods) }, 200);
	});

	v1.openapi(active, async (c) => {
		const actor = await actorFor(c, c.req.valid("param").ws, "view", c.req.valid("query").project);
		const [on, off] = await Promise.all([activeMods(db, actor), featuresOff(db, actor)]);
		return c.json({ mods: on.map(activeDto), featuresOff: off }, 200);
	});

	v1.openapi(show, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view", c.req.valid("query").project);
		// A switchable core feature asked for by its old mod id (CLI ≤ 0.73): its switch, drawn as the mod it was.
		const feature = featureOfModId(params.mod);
		if (feature) return c.json(await featureAsMod(db, actor, feature, { canEdit: actor.scope.role === "owner", canAdmin: isOrgAdmin(actor.orgRole) }), 200);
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
		if (isCoreFeatureMod(body.id) || foldOf(body.id)) throw new RequestError(409, "mod_core", `"${body.id}" is part of Yard; give the mod another id`);
		if (await pendingDraft(db, actor, body.id)) throw new RequestError(409, "mod_exists", `A mod "${body.id}" is already being made; open it to change its draft`);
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
		const feature = featureOfModId(params.mod);
		const actor = await actorFor(c, params.ws, body.scope === "user" ? "view" : "edit", body.scope === "project" && !feature ? body.scopeId : undefined);
		// A switchable core feature switched by its old mod id (CLI ≤ 0.73): the switch it became (migration 0178), with
		// the rights Settings › Features asks for: the org's by an org admin, a project's by its owners.
		if (feature) {
			if (body.scope === "org" && !isOrgAdmin(actor.orgRole)) throw new RequestError(403, "forbidden", "Only org admins can turn a feature on or off for the org.");
			if ((body.scope === "workspace" || body.scope === "project") && actor.scope.role !== "owner") throw new RequestError(403, "forbidden", "Only the project's owners can turn a feature on or off for it.");
			await setFeatureAsMod(db, actor, feature, body.scope, body.enabled);
			return c.json(await featureAsMod(db, actor, feature, { canEdit: actor.scope.role === "owner", canAdmin: isOrgAdmin(actor.orgRole) }), 200);
		}
		if (isCoreFeatureMod(params.mod)) throw new RequestError(409, "mod_core", `"${params.mod}" is part of Yard now: switch it in Settings › Features, not as a mod.`);
		const fold = foldOf(params.mod);
		if (fold) throw new RequestError(409, "mod_folded", `"${params.mod}" is part of ${fold.into} now: it can't be turned on or off.`, { foldedInto: fold.into });
		const entry = await findMod(db, actor, params.mod);
		if (isCoreMod(entry)) throw new RequestError(409, "mod_core", `${entry.checked.manifest?.name ?? entry.id} is part of Yard now and always on: it can't be turned on or off as a mod.`);
		const into = foldedInto(entry, await installsOf(db, actor.orgId, entry.id));
		if (into) throw new RequestError(409, "mod_folded", `${entry.checked.manifest?.name ?? entry.id} is part of ${into} now: it can't be turned on or off.`, { foldedInto: into });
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
		// Dependencies (`mod: <id>` needs): turning off a mod others need, or on one whose needs are off, asks first.
		const visible = await visibleMods(db, actor);
		const before = await installsOf(db, actor.orgId);
		const alsoOn: ModEntry[] = [];
		if (!body.enabled) {
			const dependents = neededByLinks(entry, visible, before, actor).filter((m) => m.on);
			if (dependents.length && !body.confirm) {
				const names = dependents.map((m) => m.name).join(", ");
				throw new RequestError(409, "mod_needed_by", `${names} ${dependents.length === 1 ? "needs" : "need"} ${entry.checked.manifest?.name ?? entry.id}. Turn it off anyway?`, { mods: dependents });
			}
		} else {
			const off = needsLinks(entry, visible, before, actor).filter((m) => !m.on && !m.missing);
			if (off.length && body.withNeeded === undefined) {
				const names = off.map((m) => m.name).join(", ");
				throw new RequestError(409, "mod_needs_off", `${entry.checked.manifest?.name ?? entry.id} needs ${names}, which ${off.length === 1 ? "is" : "are"} off. Turn ${off.length === 1 ? "it" : "them"} on too?`, { mods: off });
			}
			if (body.withNeeded) alsoOn.push(...off.flatMap((m) => visible.filter((e) => e.id === m.id && !e.checked.problems.length)));
		}
		for (const target of [entry, ...alsoOn]) {
			const version = target.checked.manifest?.version ?? "0.0.0";
			await db
				.insert(modInstall)
				// A project's own mod (its repo's `.yard/mods`) is kept as a local one.
				.values({ orgId: actor.orgId, modId: target.id, scope: body.scope, scopeId, itemId: modItemId(body.scope, scopeId), source: target.source === "project" ? "local" : target.source, version, enabled: body.enabled, installedBy: actor.userId })
				.onConflictDoUpdate({ target: [modInstall.orgId, modInstall.modId, modInstall.scope, modInstall.scopeId], set: { enabled: body.enabled, version, updatedAt: new Date() } });
			changed(actor, target.id);
		}
		const [summary] = await summarize(db, actor, [entry], await installsOf(db, actor.orgId), visible);
		return c.json(summary!, 200);
	});

	v1.openapi(draft, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "edit");
		const body = c.req.valid("json");
		const entry = await findMod(db, actor, params.mod).catch(async (error: unknown) => {
			// A mod being made: the new draft builds on its open one.
			if (!(await pendingDraft(db, actor, params.mod))) throw error;
			return null;
		});
		if (entry?.source === "project") throw new RequestError(409, "project_mod", `${entry.id} lives in the project's repo (.yard/mods/${entry.id}); change it there`);
		const row = await createDraft(db, actor, { modId: params.mod, summary: body.summary, changes: body.files, by: actor.userId, baseRev: body.baseRev, ...(body.replaces ? { replaces: body.replaces } : {}) });
		changed(actor, params.mod);
		return c.json(await draftDto(db, actor, row, entry), 200);
	});

	v1.openapi(decide, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		const row = await draftRow(db, actor.orgId, params.draft);
		if (row.modId !== params.mod) throw new RequestError(404, "draft_not_found", "No such draft");
		const body = c.req.valid("json");
		const decided = await decideDraft(db, actor, row.id, body.decision, body.feedback);
		if (decided.status === "approved" && decided.origin) await syncLock(deps, actor, actor.scope.workspace.runnerId);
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
		const entry = await findMod(db, actor, params.mod);
		const { draft: row, conflicts } = entry.source === "github" ? await updateFromRepo(deps, actor, entry) : await draftUpdate(db, actor, params.mod, actor.userId);
		if (row) changed(actor, params.mod);
		return c.json({ draft: row ? await draftDto(db, actor, row) : null, conflicts }, 200);
	});

	v1.openapi(run, async (c) => {
		const params = c.req.valid("param");
		const body = c.req.valid("json");
		const actor = await actorFor(c, params.ws, "view", body.project);
		// The request's own flag is never trusted: only an approval this server issued for this exact run counts.
		if (body.approved && !body.approval) throw new RequestError(409, "needs_approval", "approved is not accepted on its own: confirm the run (POST …/approvals with the same inputs) and send the approval");
		if (body.approval) {
			if (isCoreAction(params.action)) coreAction(params.action);
			else await actionOwner(deps, actor, params.action);
			await consumeApproval(db, actor, actor.userId, params.action, body.with, body.approval);
		}
		const result = await runModAction(deps, { place: actor, by: actor.userId, action: params.action, args: body.with, approved: !!body.approval, canWrite: actor.canEditWorkspace, caller: body.caller });
		return c.json(result, 200);
	});

	v1.openapi(approve, async (c) => {
		const params = c.req.valid("param");
		const body = c.req.valid("json");
		const actor = await actorFor(c, params.ws, "view", body.project);
		// Only someone who may run it gets a yes for it: the action is on here, and one that writes needs edit rights.
		let writes: boolean;
		if (isCoreAction(params.action)) {
			writes = coreAction(params.action).write;
			if (body.caller) await checkCoreCaller(deps, actor, body.caller, params.action);
		} else writes = (await actionOwner(deps, actor, params.action)).checked.manifest!.actions[params.action]!.write;
		if (writes && !actor.canEditWorkspace) throw new RequestError(403, "forbidden", "You have view-only access to this workspace.");
		return c.json(await issueApproval(db, actor, actor.userId, params.action, body.with), 200);
	});

	/** A mod's cache: the member's own needs only view rights; the project's and the org's need edit rights to write. */
	const kvPlace = async (c: Context<AppEnv>, params: { ws: string; mod: string }, query: { scope: (typeof KV_SCOPES)[number]; project?: string }, write: boolean) => {
		const actor = await actorFor(c, params.ws, write && query.scope !== "member" ? "edit" : "view", query.project);
		if (write && query.scope === "org" && !isOrgAdmin(actor.orgRole)) throw new RequestError(403, "forbidden", "Only org admins can change org-wide values.");
		const entry = await findMod(db, actor, params.mod);
		return { orgId: actor.orgId, workspaceId: actor.workspaceId, modId: entry.id, scope: query.scope, userId: actor.userId, projectId: actor.projectId };
	};

	v1.openapi(kvGet, async (c) => {
		const params = c.req.valid("param");
		const place = await kvPlace(c, params, c.req.valid("query"), false);
		const found = await getKv(db, place, params.key);
		return c.json({ key: params.key, value: found?.value ?? null, updatedAt: found?.updatedAt.toISOString() ?? null }, 200);
	});

	const kvListOf = async (place: { orgId: string; modId: string; userId: string; projectId?: string | null }) => {
		const entries = await listKv(db, place);
		return { entries: entries.map((e) => ({ ...e, updatedAt: e.updatedAt.toISOString(), expiresAt: e.expiresAt?.toISOString() ?? null })), bytes: entries.reduce((sum, e) => sum + e.bytes, 0) };
	};

	v1.openapi(kvList, async (c) => {
		const params = c.req.valid("param");
		const place = await kvPlace(c, params, { scope: "member", project: c.req.valid("query").project }, false);
		return c.json(await kvListOf(place), 200);
	});

	v1.openapi(kvClear, async (c) => {
		const place = await kvPlace(c, c.req.valid("param"), c.req.valid("query"), true);
		await clearKv(db, place);
		kvChanged(deps.broker, place, "*");
		return c.json(await kvListOf(place), 200);
	});

	v1.openapi(runsList, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		const entry = await findMod(db, actor, params.mod);
		return c.json(await modRuns(db, actor.workspaceId, entry.id), 200);
	});

	v1.openapi(kvSet, async (c) => {
		const params = c.req.valid("param");
		const query = c.req.valid("query");
		const body = c.req.valid("json");
		const place = await kvPlace(c, params, { ...query, project: body.project ?? query.project }, true);
		await setKv(db, place, params.key, body.value ?? null);
		kvChanged(deps.broker, place, params.key);
		return c.json({ key: params.key, value: body.value ?? null, updatedAt: new Date().toISOString() }, 200);
	});

	// --- step 2 -------------------------------------------------------------------------------------------------

	async function setupOf(actor: ModActor, modId: string): Promise<z.infer<typeof ModSetupDto>> {
		const entry = await findMod(db, actor, modId);
		const waiting = await getKv(db, { orgId: actor.orgId, modId: entry.id, scope: "org", userId: actor.userId }, RATE_LIMIT_KEY);
		const until = typeof waiting?.value === "string" && new Date(waiting.value) > new Date() ? waiting.value : null;
		const answers: Record<string, Record<string, string>> = {};
		for (const step of entry.checked.setup.filter(isAnswerStep)) {
			const kept = await getKv(db, { orgId: actor.orgId, modId: entry.id, scope: "org", userId: actor.userId }, step.key);
			const value = kept?.value;
			if (value && typeof value === "object" && !Array.isArray(value)) answers[step.key] = Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === "string"));
		}
		return {
			steps: entry.checked.setup,
			secrets: await secretStatus(deps, actor, entry),
			networks: networkHosts(entry.checked.manifest?.needs ?? []),
			rateLimitedUntil: until,
			problems: entry.checked.problems,
			oauth: await oauthStatus(deps, actor, entry, isOrgAdmin(actor.orgRole)),
			answers,
			consent: await consentOf(actor, entry),
		};
	}

	/** What a mod asks to reach that an org admin allows, and what is allowed; null for Yard's own and for mods that ask for none. */
	async function consentOf(actor: ModActor, entry: ModEntry): Promise<{ needs: string[]; allowed: string[] } | null> {
		const needs = guardedNeeds(entry.checked.manifest?.needs ?? []);
		if (entry.source === "byyard" || !needs.length) return null;
		const allowed = await allowedNeeds(db, actor.orgId, entry.id);
		return { needs, allowed: needs.filter((n) => allowed.includes(n)) };
	}

	/** An org secret or webhook is for org admins; a person's own needs only view rights. */
	const mustAdmin = (actor: ModActor, what: string) => {
		if (!isOrgAdmin(actor.orgRole)) throw new RequestError(403, "forbidden", `Only org admins can change ${what}.`);
	};

	v1.openapi(setupGet, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view", c.req.valid("query").project);
		return c.json(await setupOf(actor, params.mod), 200);
	});

	v1.openapi(setupAnswerPut, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "edit", c.req.valid("query").project);
		mustAdmin(actor, "a mod's setup");
		const entry = await findMod(db, actor, params.mod);
		const step = entry.checked.setup.filter(isAnswerStep).find((s) => s.key === params.key);
		if (!step) throw new RequestError(404, "not_found", `${params.key} is not a field or mapping step of this mod's setup.`);
		const checked = checkSetupAnswer(step, c.req.valid("json").value);
		if ("error" in checked) throw new RequestError(400, "invalid_answer", checked.error);
		const place = { orgId: actor.orgId, workspaceId: actor.workspaceId, modId: entry.id, scope: "org" as const, userId: actor.userId, projectId: actor.projectId };
		await setKv(db, place, step.key, checked.value);
		kvChanged(deps.broker, place, step.key);
		changed(actor, entry.id);
		return c.json(await setupOf(actor, params.mod), 200);
	});

	v1.openapi(consentPut, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view", c.req.valid("query").project);
		mustAdmin(actor, "what a mod may reach");
		const entry = await findMod(db, actor, params.mod);
		const needs = guardedNeeds(entry.checked.manifest?.needs ?? []);
		if (entry.source === "byyard" || !needs.length) throw new RequestError(400, "no_consent", "This mod asks for nothing an org admin allows.");
		await setAllowedNeeds(db, actor.orgId, entry.id, c.req.valid("json").allow ? needs : [], actor.userId);
		changed(actor, entry.id);
		return c.json(await setupOf(actor, params.mod), 200);
	});

	v1.openapi(secretPut, async (c) => {
		const params = c.req.valid("param");
		const body = c.req.valid("json");
		const actor = await actorFor(c, params.ws, "view", c.req.valid("query").project);
		if (body.scope === "org") mustAdmin(actor, "the org's secrets");
		const entry = await findMod(db, actor, params.mod);
		await putModSecret(deps, actor, entry, params.name, body.scope, { sealed: body.sealed, value: body.value });
		changed(actor, entry.id);
		return c.json(await setupOf(actor, params.mod), 200);
	});

	v1.openapi(secretDelete, async (c) => {
		const params = c.req.valid("param");
		const { scope, project } = c.req.valid("query");
		const actor = await actorFor(c, params.ws, "view", project);
		if (scope === "org") mustAdmin(actor, "the org's secrets");
		const entry = await findMod(db, actor, params.mod);
		await deleteModSecret(deps, actor, entry, params.name, scope);
		changed(actor, entry.id);
		return c.json(await setupOf(actor, params.mod), 200);
	});

	// --- step 3: OAuth --------------------------------------------------------------------------------------------

	v1.openapi(oauthStart, async (c) => {
		const params = c.req.valid("param");
		const body = c.req.valid("json");
		const actor = await actorFor(c, params.ws, "view", body.project);
		const entry = await findMod(db, actor, params.mod);
		const next = safeNext(body.next, `${workspaceHref(actor.scope.org.slug, actor.scope.workspace.slug)}/mods/${entry.id}`);
		const { url, state } = await startOAuth(deps, actor, entry, params.provider, { isAdmin: isOrgAdmin(actor.orgRole), next });
		// The callback needs this browser: a link someone else started fails there.
		setCookie(c, OAUTH_COOKIE, stateHash(state), { ...cookieOptions(deps.env), path: MOD_OAUTH_CALLBACK, maxAge: 10 * 60 });
		return c.json({ url }, 200);
	});

	v1.get(MOD_OAUTH_CALLBACK.replace(/^\/v1/, ""), async (c) => {
		const raw = c.req.query("state");
		const flow = modOAuthStates.consume(raw);
		const code = c.req.query("code");
		const bound = getCookie(c, OAUTH_COOKIE);
		deleteCookie(c, OAUTH_COOKIE, { ...cookieOptions(deps.env), path: MOD_OAUTH_CALLBACK });
		const web = deps.env.PUBLIC_WEB_URL;
		if (!flow || !raw || !bound || !sameHash(bound, stateHash(raw))) return c.redirect(`${web}/?oauth=failed`);
		const join = flow.next.includes("?") ? "&" : "?";
		if (!code) return c.redirect(`${web}${flow.next}${join}oauth=failed`);
		try {
			const place: ModPlace = { orgId: flow.orgId, workspaceId: flow.workspaceId, userId: flow.userId, projectId: flow.projectId };
			await loadProjectMods(deps, place);
			await finishOAuth(deps, flow, await findMod(db, place, flow.modId), code);
		} catch {
			return c.redirect(`${web}${flow.next}${join}oauth=failed`);
		}
		deps.broker.publish(`ws:${flow.workspaceId}`, "mods.changed", { modId: flow.modId });
		return c.redirect(`${web}${flow.next}${join}oauth=connected`);
	});

	v1.openapi(oauthDelete, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view", c.req.valid("query").project);
		const entry = await findMod(db, actor, params.mod);
		await disconnectOAuth(deps, actor, entry, params.provider, isOrgAdmin(actor.orgRole));
		changed(actor, entry.id);
		return c.json(await setupOf(actor, params.mod), 200);
	});

	/** The webhooks the caller sees: the org's and this workspace's, and their own. */
	const visibleHooks = async (actor: ModActor, modId: string) =>
		(await webhooksOf(db, actor.orgId, modId)).filter((h) => h.scope === "org" || (h.scope === "workspace" && h.workspaceId === actor.workspaceId) || (h.scope === "user" && h.createdBy === actor.userId));

	/** A webhook the caller may change: an org one for admins, a workspace one for its editors, a person's own. */
	async function hookFor(actor: ModActor & { canEditWorkspace: boolean }, modId: string, hookId: string) {
		const row = await webhookRow(db, actor.orgId, modId, hookId);
		if (row.scope === "workspace" && row.workspaceId !== actor.workspaceId) throw new RequestError(404, "webhook_not_found", "No such webhook");
		if (row.scope === "user" && row.createdBy !== actor.userId) throw new RequestError(404, "webhook_not_found", "No such webhook");
		if (row.scope === "org") mustAdmin(actor, "the org's webhooks");
		if (row.scope === "workspace" && !actor.canEditWorkspace) throw new RequestError(403, "forbidden", "You have view-only access to this workspace.");
		return row;
	}

	v1.openapi(hookList, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		const entry = await findMod(db, actor, params.mod);
		const rows = await visibleHooks(actor, entry.id);
		return c.json({ webhooks: await Promise.all(rows.map(async (r) => webhookDto(deps.env, r, await hasHookSecret(deps, r.id)))) }, 200);
	});

	v1.openapi(hookCreate, async (c) => {
		const params = c.req.valid("param");
		const body = c.req.valid("json");
		const actor = await actorFor(c, params.ws, body.scope === "user" ? "view" : "edit");
		if (body.scope === "org") mustAdmin(actor, "the org's webhooks");
		const entry = await findMod(db, actor, params.mod);
		const system = entry.checked.manifest?.systems[body.system];
		if (!system) throw new RequestError(404, "system_not_found", `${entry.id} has no system "${body.system}"`);
		if (!system.on.includes("webhook")) throw new RequestError(400, "not_a_webhook_system", `${body.system} does not list on: [webhook]`);
		const { row, secret } = await createWebhook(deps, { orgId: actor.orgId, workspaceId: actor.workspaceId, userId: actor.userId, modId: entry.id, system: body.system, scope: body.scope, verify: system.webhook?.verify ?? "hmac-sha256", header: system.webhook?.header ?? null, secret: body.secret });
		changed(actor, entry.id);
		return c.json({ webhook: webhookDto(deps.env, row, secret !== null), secret }, 200);
	});

	v1.openapi(hookRotate, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		const row = await hookFor(actor, params.mod, params.hook);
		const secret = await rotateWebhookSecret(deps, row, c.req.valid("json").secret);
		const fresh = await webhookRow(db, actor.orgId, params.mod, params.hook);
		return c.json({ webhook: webhookDto(deps.env, fresh, true), secret }, 200);
	});

	v1.openapi(hookDelete, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		await deleteWebhook(deps, await hookFor(actor, params.mod, params.hook));
		changed(actor, params.mod);
		return c.json({ ok: true }, 200);
	});

	v1.openapi(hookEvents, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		const row = (await visibleHooks(actor, params.mod)).find((h) => h.id === params.hook);
		if (!row) throw new RequestError(404, "webhook_not_found", "No such webhook");
		return c.json({ events: await webhookEvents(db, row.id) }, 200);
	});

	v1.openapi(hookReplay, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		const row = await hookFor(actor, params.mod, params.hook);
		await replayWebhookEvent(deps, row, Number(params.event));
		return c.json({ events: await webhookEvents(db, row.id) }, 200);
	});

	v1.openapi(systemRun, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "edit", c.req.valid("json").project);
		const entry = await findMod(db, actor, params.mod);
		if (!isOn(entry, await installsOf(db, actor.orgId, entry.id), actor)) throw new RequestError(409, "mod_off", `${entry.id} is off here${entry.checked.problems.length ? " (it has problems)" : ""}`);
		return c.json(await runModSystem(deps, { place: actor, by: actor.userId, entry, system: params.system, trigger: "manual", args: {} }), 200);
	});

	v1.openapi(report, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		const entry = await findMod(db, actor, params.mod);
		return c.json(await reportBroken(deps, actor, entry, c.req.valid("json")), 200);
	});

	v1.openapi(inspectRepo, async (c) => {
		const actor = await actorFor(c, c.req.valid("param").ws, "view");
		const body = c.req.valid("json");
		return c.json(await inspectModRepo(deps, actor, body.repo, body.ref), 200);
	});

	v1.openapi(installRepo, async (c) => {
		const body = c.req.valid("json");
		const actor = await actorFor(c, c.req.valid("param").ws, "view", body.for === "project" ? body.project : undefined);
		const result = await installFromRepo(deps, actor, actor.scope.workspace.runnerId, body);
		for (const id of result.installed) changed(actor, id);
		return c.json(result, 200);
	});

	v1.openapi(searchRepos, async (c) => {
		const actor = await actorFor(c, c.req.valid("param").ws, "view");
		return c.json(await searchModRepos(deps, actor, c.req.valid("query").q), 200);
	});

	v1.openapi(lockGet, async (c) => {
		const actor = await actorFor(c, c.req.valid("param").ws, "edit");
		return c.json(await syncLock(deps, actor, actor.scope.workspace.runnerId), 200);
	});

	v1.openapi(removeRoute, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		const lock = await removeMod(deps, actor, actor.scope.workspace.runnerId, params.mod);
		changed(actor, params.mod);
		return c.json(lock, 200);
	});

	v1.openapi(publishPlanRoute, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "view");
		return c.json(publishPlan(await findMod(db, actor, params.mod), c.req.valid("json")), 200);
	});

	v1.openapi(publishRoute, async (c) => {
		const params = c.req.valid("param");
		const actor = await actorFor(c, params.ws, "edit");
		const result = await publishMod(deps, actor, await findMod(db, actor, params.mod), c.req.valid("json"));
		changed(actor, params.mod);
		return c.json(result, 200);
	});
}
