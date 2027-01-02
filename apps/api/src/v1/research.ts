/**
 * The research library (wave 17, `.yard/sources/research/design.md`): a project's library (its own research, what is
 * shared with it, the org's), the org's research page, filing and revising research, sharing it, moving it to the
 * org's research library project, uses, sources, examples, and asking an agent for research or to check a doc again
 * (a chat of the person who asks). Reads and writes are in `lib/research/`; a row is reached through its home project
 * or a project it is shared with, anything else is a 404.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { canEditWorkspace, notFound, RequestError } from "@yard/shared";
import {
	ExampleManifest,
	MoveToOrgResult,
	ObjectFileContent,
	ObjectFileQuery,
	OrgResearch,
	Research,
	ResearchAsk,
	ResearchAskResult,
	ResearchCreate,
	ResearchDetail,
	ResearchExample,
	ResearchExampleCreate,
	ResearchExampleDetail,
	ResearchList,
	ResearchListQuery,
	ResearchPatch,
	ResearchRefresh,

	ResearchShareBody,
	ResearchSourcesBody,
	ResearchUseBody,
} from "@yard/shared/contract";
import { OBJECTS_FEATURE } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "../app.ts";
import { project, research, researchExample, researchShare, type ResearchRow } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { requireFeatureOn } from "../lib/features.ts";
import { visibleProjects } from "../lib/object-search.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { runnerCall } from "./objects.ts";
import { dtoContext, exampleDto, libraryProjectOf, orgLibrary, projectLibrary, type ResearchAccess, researchAccess, researchDetail, researchDto, viaOf } from "../lib/research/library.ts";
import { askedIn, askResearch, askText, askTitle, refreshText } from "../lib/research/ask.ts";
import { addExample, createResearch, moveToOrg, patchResearch, recordUse, replaceSources, shareResearch } from "../lib/research/write.ts";
import { requireOrgMember } from "../lib/scope.ts";
import { requireWorkspace, workspaceAccess } from "../lib/workspace-scope.ts";
import { requireAuth } from "../middleware/auth.ts";

const tags = ["research"];
const projectParam = z.object({ project: z.string() });
const orgParam = z.object({ org: z.string() });
const idParam = z.object({ id: z.string() });
const UseRecorded = z.object({ id: z.string() }).meta({ id: "ResearchUseRecorded" });

const list = createRoute({ method: "get", path: "/projects/{project}/research", tags, summary: "A project's research library: its own, shared with it, and the org's", request: { params: projectParam, query: ResearchListQuery }, responses: { 200: jsonRes(ResearchList), ...errorResponses } });
const orgList = createRoute({ method: "get", path: "/orgs/{org}/research", tags, summary: "The org's research: org-level, shared by projects, and per project what it made, shared and used", request: { params: orgParam }, responses: { 200: jsonRes(OrgResearch), ...errorResponses } });
const create = createRoute({ method: "post", path: "/projects/{project}/research", tags, summary: "File research: a doc with its layer, category, tags and sources", request: { params: projectParam, body: jsonBody(ResearchCreate) }, responses: { 200: jsonRes(ResearchDetail), ...errorResponses } });
const get = createRoute({ method: "get", path: "/research/{id}", tags, summary: "One research doc: its row, Markdown, sources, shares, uses, examples and related research", request: { params: idParam }, responses: { 200: jsonRes(ResearchDetail), ...errorResponses } });
const patch = createRoute({ method: "patch", path: "/research/{id}", tags, summary: "Change research's layer, category, tags or trust fields; a new body or version", request: { params: idParam, body: jsonBody(ResearchPatch) }, responses: { 200: jsonRes(ResearchDetail), ...errorResponses } });
const share = createRoute({ method: "put", path: "/research/{id}/share", tags, summary: "Who research is shared with: scope, projects, version mode, can edit, agents can cite", request: { params: idParam, body: jsonBody(ResearchShareBody) }, responses: { 200: jsonRes(ResearchDetail), ...errorResponses } });
const move = createRoute({ method: "post", path: "/research/{id}/move-to-org", tags, summary: "Move research to the org's research library project (it keeps its project tag)", request: { params: idParam }, responses: { 200: jsonRes(MoveToOrgResult), ...errorResponses } });
const uses = createRoute({ method: "post", path: "/research/{id}/uses", tags, summary: "Record that research informed a run, an item or a file", request: { params: idParam, body: jsonBody(ResearchUseBody) }, responses: { 200: jsonRes(UseRecorded), ...errorResponses } });
const sources = createRoute({ method: "put", path: "/research/{id}/sources", tags, summary: "Replace research's numbered sources", request: { params: idParam, body: jsonBody(ResearchSourcesBody) }, responses: { 200: jsonRes(ResearchDetail), ...errorResponses } });
const addEx = createRoute({ method: "post", path: "/research/{id}/examples", tags, summary: "Add an example: a `.yexample` bundle the runner writes, files copied from a folder", request: { params: idParam, body: jsonBody(ResearchExampleCreate) }, responses: { 200: jsonRes(ResearchExample), ...errorResponses } });
const exFile = createRoute({ method: "get", path: "/research/examples/{id}/file", tags, summary: "One file of an example, for anyone who can open its research", request: { params: idParam, query: ObjectFileQuery }, responses: { 200: jsonRes(ObjectFileContent), ...errorResponses } });
const getEx = createRoute({ method: "get", path: "/research/examples/{id}", tags, summary: "An example: its manifest and file URLs", request: { params: idParam }, responses: { 200: jsonRes(ResearchExampleDetail), ...errorResponses } });
const ask = createRoute({ method: "post", path: "/projects/{project}/research/ask", tags, summary: "Ask an agent to research a topic, a question or a direction: starts a chat of your own with it, which files what it finds", request: { params: projectParam, body: jsonBody(ResearchAsk) }, responses: { 200: jsonRes(ResearchAskResult), ...errorResponses } });
const refresh = createRoute({ method: "post", path: "/research/{id}/refresh", tags, summary: "Refresh research: a chat of your own in which an agent re-checks it and updates the same doc as a new version", request: { params: idParam, body: jsonBody(ResearchRefresh) }, responses: { 200: jsonRes(ResearchAskResult), ...errorResponses } });

const viewOnly = () => new RequestError(403, "forbidden", "You can read this research but not change it.");

export function registerResearchRoutes(v1: App, deps: AppDeps): void {
	const { db, links } = deps;

	/** The row and what the caller may do with it; no access at all reads as not found. */
	async function researchFor(c: Context<AppEnv>, id: string, need: "view" | "edit" | "home") {
		const auth = requireAuth(c);
		const [row] = await db.select().from(research).where(eq(research.id, id));
		const access = row ? await researchAccess(db, { userId: auth.user.id, apiKey: auth.apiKey }, row) : null;
		if (!row || !access) throw notFound("research_not_found");
		await requireFeatureOn(c, { orgId: row.orgId, workspaceId: access.through.workspace.id, userId: auth.user.id });
		if (need === "edit" && !access.canEdit) throw viewOnly();
		if (need === "home" && !access.homeEdit) throw new RequestError(403, "forbidden", "Only editors of the project it lives in can share or move it.");
		return { auth, access };
	}

	/** Project `projectId` (default: the one `access` reaches it through), when the caller may change it and it sees the research. */
	async function projectSeeing(auth: ReturnType<typeof requireAuth>, access: ResearchAccess, projectId = access.through.workspace.id) {
		const where = projectId === access.through.workspace.id ? access.through : await workspaceAccess(db, auth.user.id, projectId, auth.apiKey);
		if (!where || where.org.id !== access.row.orgId) throw notFound("workspace_not_found");
		if (!canEditWorkspace(where.role)) throw new RequestError(403, "forbidden", "You have view-only access to this project.");
		const [seenShare] = await db.select().from(researchShare).where(and(eq(researchShare.researchId, access.row.id), eq(researchShare.projectId, projectId)));
		if (!viaOf(access.row, projectId, seenShare)) throw new RequestError(409, "not_shared", "That project does not see this research: share it first.");
		return where;
	}

	const author = (auth: ReturnType<typeof requireAuth>) => ({ id: auth.user.id, name: auth.user.name, email: auth.user.email });

	/** The detail of `row` again, after a change, as the caller sees it. */
	async function detailAfter(c: Context<AppEnv>, row: ResearchRow) {
		const auth = requireAuth(c);
		const caller = { userId: auth.user.id, apiKey: auth.apiKey };
		const access = await researchAccess(db, caller, row);
		if (!access) throw notFound("research_not_found");
		return researchDetail(deps, access, caller);
	}

	v1.openapi(list, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "view");
		const out = await projectLibrary(db, { projectId: scope.workspace.id, orgId: scope.org.id, role: scope.role, caller: { userId: scope.auth.user.id, apiKey: scope.auth.apiKey } }, c.req.valid("query"));
		return c.json({ research: out.research, asked: await askedIn(deps, [scope.workspace.id]), counts: out.counts, libraryProjectId: out.libraryProjectId }, 200);
	});

	v1.openapi(orgList, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const visible = await visibleProjects(db, { orgId: scope.org.id, userId: scope.auth.user.id, orgRole: scope.role });
		const library = await orgLibrary(db, { orgId: scope.org.id, caller: { userId: scope.auth.user.id, apiKey: scope.auth.apiKey }, orgRole: scope.role, visible });
		return c.json({ ...library, asked: await askedIn(deps, [...visible.keys()]) }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const row = await createResearch(deps, scope.workspace, c.req.valid("json"), author(scope.auth));
		return c.json(await detailAfter(c, row), 200);
	});

	v1.openapi(get, async (c) => {
		const { auth, access } = await researchFor(c, c.req.valid("param").id, "view");
		return c.json(await researchDetail(deps, access, { userId: auth.user.id, apiKey: auth.apiKey }), 200);
	});

	v1.openapi(patch, async (c) => {
		const { auth, access } = await researchFor(c, c.req.valid("param").id, "edit");
		const body = c.req.valid("json");
		// The reviewer is someone who can see it.
		if (body.reviewerId) {
			const seen = await researchAccess(db, { userId: body.reviewerId }, access.row);
			if (!seen) throw new RequestError(400, "invalid_reviewer", "The reviewer must be able to open this research.");
		}
		const row = await patchResearch(deps, access.row, body, author(auth));
		return c.json(await detailAfter(c, row), 200);
	});

	v1.openapi(share, async (c) => {
		const { access } = await researchFor(c, c.req.valid("param").id, "home");
		const row = await shareResearch(deps, access.row, c.req.valid("json"));
		return c.json(await detailAfter(c, row), 200);
	});

	v1.openapi(move, async (c) => {
		const { auth, access } = await researchFor(c, c.req.valid("param").id, "home");
		const moved = await moveToOrg(deps, access.row, author(auth));
		const library = await libraryProjectOf(db, moved.row.orgId);
		const ctx = await dtoContext(db, [moved.row], library?.id ?? null);
		const after = await researchAccess(db, { userId: auth.user.id, apiKey: auth.apiKey }, moved.row);
		return c.json({ research: researchDto(moved.row, ctx, { via: "org", canEdit: !!after?.canEdit }), libraryProjectId: moved.libraryId }, 200);
	});

	v1.openapi(uses, async (c) => {
		const { auth, access } = await researchFor(c, c.req.valid("param").id, "view");
		const body = c.req.valid("json");
		// A use is written into a project the caller may change and that can see the research.
		const where = await projectSeeing(auth, access, body.projectId);
		return c.json({ id: await recordUse(deps, access.row, { ...body, projectId: where.workspace.id }) }, 200);
	});

	v1.openapi(sources, async (c) => {
		const { access } = await researchFor(c, c.req.valid("param").id, "edit");
		const row = await replaceSources(deps, access.row, c.req.valid("json").sources);
		return c.json(await detailAfter(c, row), 200);
	});

	v1.openapi(addEx, async (c) => {
		const { auth, access } = await researchFor(c, c.req.valid("param").id, "edit");
		const allowed = async (projectId: string) => !!(await workspaceAccess(db, auth.user.id, projectId, auth.apiKey));
		const made = await addExample(deps, access.row, c.req.valid("json"), auth.user.id, undefined, allowed);
		return c.json(exampleDto(made), 200);
	});

	/** An example and its research, for a caller who can open the research (examples are read with it). */
	async function exampleFor(c: Context<AppEnv>, id: string) {
		const auth = requireAuth(c);
		const [ex] = await db.select().from(researchExample).where(eq(researchExample.id, id));
		const [row] = ex ? await db.select().from(research).where(eq(research.id, ex.researchId)) : [];
		const access: ResearchAccess | null = row ? await researchAccess(db, { userId: auth.user.id, apiKey: auth.apiKey }, row) : null;
		if (!ex || !row || !access) throw notFound("example_not_found");
		await requireFeatureOn(c, { orgId: row.orgId, workspaceId: access.through.workspace.id, userId: auth.user.id });
		return { ex, row };
	}

	v1.openapi(exFile, async (c) => {
		const { ex } = await exampleFor(c, c.req.valid("param").id);
		const { path } = c.req.valid("query");
		const [home] = await db.select().from(project).where(eq(project.id, ex.projectId));
		const runnerId = home?.runnerId;
		if (!runnerId || !links.isOnline(runnerId)) throw new RequestError(409, "runner_offline", "The computer this example is on is offline.");
		if (!(links.capabilities(runnerId)?.features ?? []).includes(OBJECTS_FEATURE)) throw new RequestError(409, "runner_outdated", "This project's computer is too old for research examples: update it (yard update on its machine).");
		const file = await runnerCall(() => links.call(runnerId, "objects.read", { workspaceId: ex.projectId, bundle: ex.path, path }, { timeoutMs: 60_000 }));
		return c.json({ path, ...file }, 200);
	});

	v1.openapi(getEx, async (c) => {
		const { ex, row } = await exampleFor(c, c.req.valid("param").id);
		const [home] = await db.select().from(project).where(eq(project.id, ex.projectId));
		let manifest: z.infer<typeof ExampleManifest> | null = null;
		let files: { path: string; size: number; url: string }[] = [];
		const runnerId = home?.runnerId;
		if (runnerId && links.isOnline(runnerId) && (links.capabilities(runnerId)?.features ?? []).includes(OBJECTS_FEATURE)) {
			const bundle = { workspaceId: ex.projectId, bundle: ex.path };
			const read = await links.call(runnerId, "objects.read", { ...bundle, path: "example.json" }).catch(() => null);
			if (read) {
				try {
					const parsed = ExampleManifest.safeParse(JSON.parse(read.content));
					manifest = parsed.success ? parsed.data : null;
				} catch {
					manifest = null;
				}
			}
			const tree = await links.call(runnerId, "objects.tree", bundle).catch(() => null);
			if (tree) files = tree.files.filter((f) => !f.dir && !f.readOnly).map((f) => ({ path: f.path, size: f.size, url: `/v1/research/examples/${ex.id}/file?path=${encodeURIComponent(f.path)}` }));
		}
		return c.json({ ...exampleDto(ex), manifest, files, research: { id: row.id, title: row.title, layer: row.layer, category: row.category, version: row.version } }, 200);
	});

	v1.openapi(refresh, async (c) => {
		const { auth, access } = await researchFor(c, c.req.valid("param").id, "edit");
		const { purpose, projectId, ...choice } = c.req.valid("json");
		// The agent works in a project the caller may change that sees the research (default: the one it is reached through).
		const where = await projectSeeing(auth, access, projectId);
		return c.json(await askResearch(deps, where.workspace, auth.user, { title: askTitle(access.row.title), text: refreshText(access.row, purpose), choice }), 200);
	});

	v1.openapi(ask, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const { topic, ...choice } = c.req.valid("json");
		return c.json(await askResearch(deps, scope.workspace, scope.auth.user, { title: askTitle(topic), text: askText(topic), choice }), 200);
	});
}
