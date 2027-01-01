/**
 * Changing the research library: filing research (a doc in the home project plus its row, sources, object and search
 * entry), revising it, sharing it, moving it to the org's research library project, recording uses, adding examples
 * (bundles the runner writes) and asking for research (an item with the research brief, then Start work).
 * Nothing here touches files: docs go through the doc rooms, bundles through `objects.create` / `objects.import`.
 */
import { newId, RequestError } from "@yard/shared";
import { addDoc, archiveMovedDoc, docIds, pageFragment, renameDoc } from "@yard/shared/canvas";
import { ExampleManifest, ResearchCreate, ResearchExampleCreate, ResearchPatch, ResearchRefresh, ResearchRequest, ResearchShareBody, ResearchSourceInput, ResearchUseBody, StartWork } from "@yard/shared/contract";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import { OBJECTS_FEATURE, OBJECTS_IMPORT_FEATURE } from "@yard/shared/protocol";
import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import type { z } from "zod";
import { item, object, project, research, researchExample, researchShare, researchSource, researchUse, type ResearchRow } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { agentItem } from "../agent-items.ts";
import { startWork } from "../items/work.ts";
import { ensureObject } from "../objects.ts";
import { assignKey } from "../project-key.ts";
import { indexEntry, unindex } from "../search.ts";
import { docHome } from "../sheets.ts";
import { requireLive, type WorkspaceRow } from "../workspace-scope.ts";
import { type ExampleRow, libraryProjectOf, readMarkdown, versionSeen } from "./library.ts";

export type ResearchWriteDeps = Pick<AppDeps, "db" | "rooms" | "links" | "workspaces" | "broker" | "containers" | "chats">;
export interface Author {
	id: string;
	name: string;
	email: string;
}

export const LIBRARY_NAME = "Research library";
const searchKey = (id: string) => `research:${id}`;
const outdated = () => new RequestError(409, "runner_outdated", "This project's computer is too old for research examples: update it (yard update on its machine).");

/** The home's runner, connected and able to do `feature`. */
function liveWith(deps: Pick<AppDeps, "links">, ws: WorkspaceRow, feature?: string): string {
	const runnerId = requireLive({ workspace: ws }, (id) => deps.links.isOnline(id));
	if (feature && !(deps.links.capabilities(runnerId)?.features ?? []).includes(feature)) throw outdated();
	return runnerId;
}

async function runnerCall<T>(call: () => Promise<T>): Promise<T> {
	try {
		return await call();
	} catch (err) {
		if (err instanceof RequestError) throw err;
		const code = (err as { code?: string }).code;
		const message = err instanceof Error ? err.message : "The computer refused.";
		if (code === "unknown_method") throw outdated();
		if (code === "not_found") throw new RequestError(404, "folder_not_found", message);
		throw new RequestError(409, code ?? "runner_error", message);
	}
}

async function projectRow(deps: Pick<AppDeps, "db">, id: string): Promise<WorkspaceRow> {
	const [row] = await deps.db.select().from(project).where(eq(project.id, id));
	if (!row) throw new RequestError(404, "workspace_not_found");
	return row;
}

/**
 * The org's research library project, made on first use on `runnerId` (the computer of the project research is
 * moved from): `kind: library`, left out of project lists, open to the org (`org_access: edit`).
 */
export async function ensureLibraryProject(deps: ResearchWriteDeps, orgId: string, runnerId: string | null, createdBy: string): Promise<WorkspaceRow> {
	const existing = await libraryProjectOf(deps.db, orgId);
	if (existing) return existing;
	if (!runnerId) throw new RequestError(409, "workspace_not_ready", "This project has no computer to keep the org's research on.");
	const [row] = await deps.db
		.insert(project)
		.values({ orgId, runnerId, name: LIBRARY_NAME, slug: await deps.workspaces.freeSlug(orgId, LIBRARY_NAME), createdBy, kind: "library" })
		.returning();
	row!.key = await assignKey(deps.db, row!.id);
	// Its home is made now: the doc that is filed next goes there.
	await deps.workspaces.provision(row!);
	return projectRow(deps, row!.id);
}

/** Puts research in the search index of its home (the org's search reads objects; a project's reads these). */
export async function indexResearch(deps: Pick<AppDeps, "db">, row: ResearchRow, markdown: string | null, by?: string | null): Promise<void> {
	await indexEntry(deps.db, {
		workspaceId: row.homeProjectId,
		key: searchKey(row.id),
		kind: "research",
		title: row.title,
		body: [row.summary ?? "", `${row.layer} · ${row.category}`, row.tags.join(" "), markdown ?? ""].filter(Boolean).join("\n\n"),
		by: by ?? null,
	});
}

async function writeSources(deps: Pick<AppDeps, "db">, row: ResearchRow, sources: z.output<typeof ResearchSourceInput>[]): Promise<void> {
	await deps.db.delete(researchSource).where(eq(researchSource.researchId, row.id));
	if (!sources.length) return;
	await deps.db.insert(researchSource).values(
		sources.map((s, i) => ({ researchId: row.id, orgId: row.orgId, n: i + 1, title: s.title, url: s.url ?? null, kind: s.kind, accessedAt: s.accessedAt ? new Date(s.accessedAt) : null })),
	);
}

/** A new doc in `home`'s own document of docs: its id. */
async function makeDoc(deps: ResearchWriteDeps, home: WorkspaceRow, title: string, markdown: string, by: Author): Promise<string> {
	const runnerId = liveWith(deps, home);
	return deps.rooms.edit(docIds.workspace(home.id), runnerId, (ydoc) => {
		const meta = addDoc(ydoc, { title, by: by.name, byId: by.id });
		applyMarkdownToFragment(pageFragment(ydoc, meta.id), markdown, "api");
		return meta.id;
	});
}

/** Files research from project `from`: into it, or (scope `org`) into the org's research library project. */
export async function createResearch(deps: ResearchWriteDeps, from: WorkspaceRow, body: z.output<typeof ResearchCreate>, by: Author, madeBy?: string): Promise<ResearchRow> {
	const { db } = deps;
	// Checked before a library project is made for it.
	liveWith(deps, from);
	const home = body.scope === "org" ? await ensureLibraryProject(deps, from.orgId, from.runnerId, by.id) : from;
	const markdown = body.markdown.trim() ? body.markdown : `${body.summary ?? ""}`;
	const docId = await makeDoc(deps, home, body.title, markdown, by);
	const [row] = await db
		.insert(research)
		.values({
			orgId: from.orgId,
			homeProjectId: home.id,
			madeInProjectId: home.id === from.id ? null : from.id,
			docId,
			title: body.title,
			summary: body.summary ?? null,
			layer: body.layer,
			category: body.category,
			tags: [...new Set(body.tags)],
			scope: body.scope === "org" ? "org" : "project",
			confidence: body.confidence ?? null,
			refreshDays: body.refreshDays ?? null,
			lastCheckedAt: new Date(),
			madeBy: madeBy ?? by.id,
		})
		.returning();
	await writeSources(deps, row!, body.sources);
	// The doc is an object of its project too: its tab, chips and search name it.
	await ensureObject(db, { kind: "doc", refId: docId, orgId: row!.orgId, projectId: home.id, title: row!.title });
	const objectId = await ensureObject(db, { kind: "research", refId: row!.id, orgId: row!.orgId, projectId: home.id, title: row!.title });
	const [done] = await db.update(research).set({ objectId }).where(eq(research.id, row!.id)).returning();
	await indexResearch(deps, done!, markdown, by.name);
	return done!;
}

/** Layer, category, tags, trust fields; a new body (`markdown`) or a revision (`newVersion`) bumps the version. */
export async function patchResearch(deps: ResearchWriteDeps, row: ResearchRow, body: z.output<typeof ResearchPatch>, by: Author): Promise<ResearchRow> {
	const { db } = deps;
	const set: Partial<typeof research.$inferInsert> = { updatedAt: new Date() };
	if (body.title !== undefined) set.title = body.title;
	if (body.summary !== undefined) set.summary = body.summary;
	if (body.layer !== undefined) set.layer = body.layer;
	if (body.category !== undefined) set.category = body.category;
	if (body.tags !== undefined) set.tags = [...new Set(body.tags)];
	if (body.confidence !== undefined) set.confidence = body.confidence;
	if (body.refreshDays !== undefined) set.refreshDays = body.refreshDays;
	if (body.reviewerId !== undefined) set.reviewerId = body.reviewerId;
	if (body.checked) set.lastCheckedAt = new Date();
	if (body.newVersion) set.version = row.version + 1;
	if (body.markdown !== undefined || (body.title !== undefined && body.title !== row.title)) {
		const home = await projectRow(deps, row.homeProjectId);
		const runnerId = liveWith(deps, home);
		const place = await docHome(db, deps.rooms, runnerId, home.id, row.docId);
		if (!place) throw new RequestError(409, "doc_missing", "The research doc is gone from its project: file it again.");
		await deps.rooms.edit(place.docId, runnerId, (ydoc) => {
			if (body.title !== undefined && body.title !== row.title) renameDoc(ydoc, row.docId, body.title, "api");
			if (body.markdown !== undefined) applyMarkdownToFragment(pageFragment(ydoc, row.docId), body.markdown, "api");
		});
		// A new body is checked research.
		if (body.markdown !== undefined) set.lastCheckedAt = new Date();
	}
	const [next] = await db.update(research).set(set).where(eq(research.id, row.id)).returning();
	if (next!.objectId && next!.title !== row.title) await ensureObject(db, { kind: "research", refId: row.id, orgId: row.orgId, projectId: row.homeProjectId, title: next!.title });
	if (next!.title !== row.title) await ensureObject(db, { kind: "doc", refId: row.docId, orgId: row.orgId, projectId: row.homeProjectId, title: next!.title });
	await indexResearch(deps, next!, body.markdown ?? (await readMarkdown(deps, next!)), by.name);
	return next!;
}

/** Scope and shares: `project` takes every share back, `projects` keeps exactly the ones given (a pin stays put). */
export async function shareResearch(deps: Pick<AppDeps, "db">, row: ResearchRow, body: z.output<typeof ResearchShareBody>): Promise<ResearchRow> {
	const { db } = deps;
	if (row.scope === "org" && body.scope !== "org") throw new RequestError(409, "research_in_org", "Org research stays org research: it lives in the org's research library.");
	if (body.scope === "org" && row.scope !== "org") throw new RequestError(409, "move_to_org", "Move it to the org (move-to-org) to make it org research.");
	const wanted = body.scope === "projects" ? body.projects.filter((p) => p.projectId !== row.homeProjectId) : [];
	const ids = [...new Set(wanted.map((p) => p.projectId))];
	if (ids.length) {
		const found = await db.select({ id: project.id }).from(project).where(and(inArray(project.id, ids), eq(project.orgId, row.orgId)));
		if (found.length !== ids.length) throw new RequestError(404, "project_not_found", "One of the projects is not in this org.");
	}
	const existing = new Map((await db.select().from(researchShare).where(eq(researchShare.researchId, row.id))).map((s) => [s.projectId, s]));
	await db.delete(researchShare).where(ids.length ? and(eq(researchShare.researchId, row.id), notInArray(researchShare.projectId, ids)) : eq(researchShare.researchId, row.id));
	for (const p of wanted) {
		const was = existing.get(p.projectId);
		// Pinned to the version it had when the pin was made; an existing pin is kept.
		const pinnedVersion = p.versionMode === "pinned" ? (was?.versionMode === "pinned" && was.pinnedVersion ? was.pinnedVersion : row.version) : null;
		await db
			.insert(researchShare)
			.values({ researchId: row.id, projectId: p.projectId, orgId: row.orgId, versionMode: p.versionMode, pinnedVersion, canEdit: p.canEdit })
			.onConflictDoUpdate({ target: [researchShare.researchId, researchShare.projectId], set: { versionMode: p.versionMode, pinnedVersion, canEdit: p.canEdit } });
	}
	const scope = body.scope === "projects" && !wanted.length ? "project" : body.scope;
	const [next] = await db
		.update(research)
		.set({ scope, ...(body.agentsCanCite !== undefined ? { agentsCanCite: body.agentsCanCite } : {}), updatedAt: new Date() })
		.where(eq(research.id, row.id))
		.returning();
	return next!;
}

/**
 * Moves research to the org: its doc is made again in the org's research library project and the old one archived
 * (kept, not deleted). It keeps its `madeIn` project tag; shares are dropped (the org sees it). Examples stay where
 * they were built (`research_example.project_id`).
 */

export async function moveToOrg(deps: ResearchWriteDeps, row: ResearchRow, by: Author): Promise<{ row: ResearchRow; libraryId: string }> {
	const { db } = deps;
	const oldHome = await projectRow(deps, row.homeProjectId);
	if (oldHome.kind === "library" || row.scope === "org") throw new RequestError(409, "already_org", "This research is already the org's.");
	const oldRunner = liveWith(deps, oldHome);
	const markdown = await readMarkdown(deps, row);
	if (markdown === null) throw new RequestError(409, "doc_missing", "The research doc could not be read from its project.");
	const library = await ensureLibraryProject(deps, row.orgId, oldHome.runnerId, by.id);
	const docId = await makeDoc(deps, library, row.title, markdown, by);
	const place = await docHome(db, deps.rooms, oldRunner, oldHome.id, row.docId);
	// The old doc is archived, not deleted: its files stay and its link opens it, saying where it went. Its object
	// leaves the project's lists now; the runner's next listing says the same from the doc's `.meta/meta.json`.
	if (place) await deps.rooms.edit(place.docId, oldRunner, (ydoc) => archiveMovedDoc(ydoc, row.docId, { id: docId, projectId: library.id }, "api"));
	await db
		.update(object)
		.set({ archivedAt: new Date() })
		.where(and(eq(object.orgId, row.orgId), eq(object.kind, "doc"), eq(object.refId, row.docId), isNull(object.archivedAt)));
	await db.delete(researchShare).where(eq(researchShare.researchId, row.id));
	const [moved] = await db
		.update(research)
		.set({ homeProjectId: library.id, madeInProjectId: row.madeInProjectId ?? oldHome.id, scope: "org", docId, updatedAt: new Date() })
		.where(eq(research.id, row.id))
		.returning();
	await ensureObject(db, { kind: "research", refId: row.id, orgId: row.orgId, projectId: library.id, title: row.title });
	await ensureObject(db, { kind: "doc", refId: docId, orgId: row.orgId, projectId: library.id, title: row.title });
	await unindex(db, oldHome.id, searchKey(row.id));
	await indexResearch(deps, moved!, markdown, by.name);
	return { row: moved!, libraryId: library.id };
}

/** One use: the project it was used in, the run, what it informed; the version defaults to the one the project sees. */
export async function recordUse(deps: Pick<AppDeps, "db">, row: ResearchRow, body: z.output<typeof ResearchUseBody> & { projectId: string }): Promise<string> {
	const [share] = await deps.db.select().from(researchShare).where(and(eq(researchShare.researchId, row.id), eq(researchShare.projectId, body.projectId)));
	const [use] = await deps.db
		.insert(researchUse)
		.values({ researchId: row.id, orgId: row.orgId, projectId: body.projectId, runId: body.runId ?? null, objectId: body.objectId ?? null, version: body.version ?? versionSeen(row, share) })
		.returning({ id: researchUse.id });
	return use!.id;
}

export async function replaceSources(deps: Pick<AppDeps, "db">, row: ResearchRow, sources: z.output<typeof ResearchSourceInput>[]): Promise<ResearchRow> {
	await writeSources(deps, row, sources);
	const [next] = await deps.db.update(research).set({ updatedAt: new Date() }).where(eq(research.id, row.id)).returning();
	return next!;
}

/**
 * An example: a `.yexample` bundle in the research's home, its `example.json` written from the manifest fields, then
 * (with `from`) the files of a folder of a project on the same computer copied in by the runner.
 */
export async function addExample(
	deps: ResearchWriteDeps,
	row: ResearchRow,
	body: z.output<typeof ResearchExampleCreate>,
	madeBy: string | null,
	origin: { item?: string; run?: string; agent?: string } | undefined,
	fromAllowed: (projectId: string) => Promise<boolean>,
): Promise<ExampleRow> {
	const { db, links } = deps;
	const home = await projectRow(deps, row.homeProjectId);
	const runnerId = liveWith(deps, home, OBJECTS_FEATURE);
	if (body.from) {
		const from = body.from.projectId === home.id ? home : await projectRow(deps, body.from.projectId).catch(() => null);
		if (!from || from.orgId !== row.orgId || !(await fromAllowed(from.id))) throw new RequestError(404, "workspace_not_found");
		if (from.runnerId !== home.runnerId) throw new RequestError(409, "other_computer", "The folder is on another computer than the research: build the example in the research's home project.");
		liveWith(deps, home, OBJECTS_IMPORT_FEATURE);
	}
	const manifest = ExampleManifest.parse({
		research: row.id,
		kind: body.kind,
		title: body.title,
		...(body.entry ? { entry: body.entry } : {}),
		...(body.viewer ? { viewer: body.viewer } : {}),
		params: body.params ?? {},
		measurements: body.measurements ?? {},
		citations: body.citations ?? [],
		...(origin && Object.keys(origin).length ? { madeBy: origin } : {}),
	});
	const { schema: _schema, title: _title, ...identity } = manifest;
	const info = await runnerCall(() => links.call(runnerId, "objects.create", { workspaceId: home.id, kind: "example", title: body.title, identity }));
	const objectId = await ensureObject(db, { kind: "example", refId: info.id ?? info.path, orgId: row.orgId, projectId: home.id, title: info.title, path: info.path });
	const [made] = await db
		.insert(researchExample)
		.values({ id: newId("rex"), researchId: row.id, orgId: row.orgId, projectId: home.id, objectId, kind: body.kind, title: body.title, path: info.path, status: body.from ? "building" : "ready", madeBy })
		.returning();
	if (!body.from) return made!;
	const from = body.from;
	try {
		await runnerCall(() => links.call(runnerId, "objects.import", { workspaceId: home.id, bundle: info.path, fromWorkspaceId: from.projectId, from: from.dir }, { timeoutMs: 5 * 60_000 }));
	} catch (err) {
		// The bundle stays (its manifest), marked failed, and the caller hears why.
		await db.update(researchExample).set({ status: "failed" }).where(eq(researchExample.id, made!.id));
		throw err;
	}
	const [done] = await db.update(researchExample).set({ status: "ready" }).where(eq(researchExample.id, made!.id)).returning();
	return done!;
}

/** The research brief: the item's body, and so the agent's instructions. */
export function researchBrief(body: z.output<typeof ResearchRequest>): string {
	const depth = { overview: "an overview: the main ideas and the trade-offs, short", details: "the details: how it works, the options and how they compare", deep: "in depth: measurements, edge cases and the performance and visual detail" }[body.depth];
	const lines = [
		`Research: ${body.topic}`,
		"",
		body.purpose ? `What it is for: ${body.purpose}` : null,
		`Depth: ${depth}.`,
		body.layer ? `Layer: ${body.layer}.` : null,
		body.category ? `File it under: ${body.category}.` : null,
		body.filing ? `Filing: ${body.filing}` : null,
		`Scope: ${body.scope === "org" ? "the whole org (file it with --scope org)" : "this project"}.`,
		body.sources.length ? `Sources to use: ${body.sources.join("; ")}.` : null,
		body.refreshDays ? `Keep it fresh: it is re-checked every ${body.refreshDays} days.` : null,
		"",
		"How:",
		"1. Run `yard research search` for the topic first; build on what the library has and cite it (`yard research cite`).",
		"2. Research it from the sources, and keep each source's title and URL.",
		`3. File it with \`yard research new "<title>" --layer … --category … --file <md> --source "<title> <url>"\`${body.scope === "org" ? " --scope org" : ""}; number the sources [1], [2] in the Markdown in the order you pass them.`,
		body.examples ? "4. Build examples for what is visual or technical (a scene, a shader, a web demo, a test), then `yard research example add <id> --kind … --title … --dir <folder>`." : null,
		"",
		"Say in the item what you filed, with the research id.",
	];
	return lines.filter((l): l is string => l !== null).join("\n");
}

const DEPTH_OF_LAYER = { foundation: "overview", topic: "details", deep: "deep" } as const;

/** The brief of a refresh: re-check research `row` and update the same doc as a new version. */
export function refreshBrief(row: Pick<ResearchRow, "id" | "title" | "layer" | "category" | "version">, body: z.output<typeof ResearchRefresh>): string {
	const depth = body.depth ?? DEPTH_OF_LAYER[row.layer];
	const lines = [
		`Refresh research ${row.id}: ${row.title}`,
		"",
		`It is v${row.version}, a ${row.layer} doc under ${row.category}. Update this doc; do not file new research.`,
		body.purpose ? `What to look at again: ${body.purpose}` : null,
		`Depth: ${depth}.`,
		"",
		"How:",
		`1. Read it with \`yard research show ${row.id} --depth deep\`.`,
		"2. Re-check each source: is it still right, is there newer work? Replace what is out of date and add new sources.",
		`3. Write the whole doc again and run \`yard research update ${row.id} --file <md> --source "<title> <url>"\`… with every source, numbered [1], [2] in the order you pass them. That makes it the next version and marks it checked.`,
		"",
		"Say in the item what changed in the new version.",
	];
	return lines.filter((l): l is string => l !== null).join("\n");
}

/** Refresh research: an item with the refresh brief in project `ws`, then Start work (like `requestResearch`). */
export async function refreshResearch(deps: ResearchWriteDeps, ws: WorkspaceRow, row: ResearchRow, body: z.output<typeof ResearchRefresh>, actor: Author) {
	return startResearchItem(deps, ws, actor, { title: `Refresh research: ${row.title}`, body: refreshBrief(row, body) }, body);
}

/** "Research a topic": the item, then Start work in research mode (a 409 or 412 leaves the item to start later). */
export async function requestResearch(deps: ResearchWriteDeps, ws: WorkspaceRow, body: z.output<typeof ResearchRequest>, actor: Author) {
	return startResearchItem(deps, ws, actor, { title: `Research: ${body.topic}`, body: researchBrief(body) }, body);
}

async function startResearchItem(deps: ResearchWriteDeps, ws: WorkspaceRow, actor: Author, what: { title: string; body: string }, body: { start: boolean; agentAccountId?: string; workspaceAgentId?: string }) {
	const start = body.start ? StartWork.parse({ mode: "research", planFirst: false, agentAccountId: body.agentAccountId ?? null, workspaceAgentId: body.workspaceAgentId ?? null }) : null;
	const made = await agentItem(deps, { orgId: ws.orgId, projectId: ws.id }, actor, { title: what.title, body: what.body, start: null });
	const result = { itemId: made.itemId, key: made.key, outcome: null, containerId: null, error: null } as { itemId: string; key: string; outcome: "started" | "queued" | "planning" | null; containerId: string | null; error: string | null };
	if (!start) return result;
	// The item is made either way: when work cannot start (the computer offline, no agent account signed in) the
	// caller hears why and starts it later from the item.
	const [row] = await deps.db.select().from(item).where(eq(item.id, made.itemId));
	try {
		const work = await startWork(deps, row!, actor, start);
		return { ...result, outcome: work.outcome !== "stopped" ? work.outcome : null, containerId: work.containerId ?? null };
	} catch (err) {
		if (err instanceof RequestError && (err.status === 409 || err.status === 412)) return { ...result, error: err.message };
		throw err;
	}
}

