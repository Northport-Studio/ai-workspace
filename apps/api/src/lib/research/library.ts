/**
 * The research library (wave 17, `.yard/sources/research/design.md`): what a caller sees of the org's research and
 * from where. A research row is seen from a project as its `own` (the project is its home), `shared` (scope
 * `projects` and a share names the project) or `org` (scope `org`: every member of the org). Access to one row is
 * through its home project, else through a project it is shared with; neither is a 404 (cross-tenant included).
 * Org-level research lives in the org's research library project (`project.kind = 'library'`, made on first use).
 */
import { canEditWorkspace, type OrgRole, type WorkspaceRole } from "@yard/shared";
import { pageFragment } from "@yard/shared/canvas";
import { isResearchStale, sourceParts, type Research, type ResearchCounts, type ResearchDetail, type ResearchExample, type ResearchListQuery, type ResearchProjectTag, type ResearchUse, type ResearchVia } from "@yard/shared/contract";
import { fragmentToMarkdown } from "@yard/shared/doc";
import { and, count, desc, eq, inArray, like } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { object, project, research, researchExample, researchShare, researchSource, researchUse, searchDocument, type ResearchRow } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { ApiKeyAuth } from "../api-keys.ts";
import { likeContains } from "../search.ts";
import { docHome } from "../sheets.ts";
import { type WorkspaceScope, workspaceAccess } from "../workspace-scope.ts";

export type ShareRow = typeof researchShare.$inferSelect;
export type ExampleRow = typeof researchExample.$inferSelect;
export type ResearchDeps = Pick<AppDeps, "db" | "rooms" | "links">;

/** Who is asking: a person (a session or an API key), or the person a box acts for. */
export interface ResearchCaller {
	userId: string;
	apiKey?: ApiKeyAuth;
}

/** The org's research library project, once made. */
export async function libraryProjectOf(db: Db, orgId: string): Promise<typeof project.$inferSelect | null> {
	const [row] = await db
		.select()
		.from(project)
		.where(and(eq(project.orgId, orgId), eq(project.kind, "library")))
		.limit(1);
	return row ?? null;
}

/** How project `projectId` sees `row` (null: not at all). */
export function viaOf(row: ResearchRow, projectId: string, share: ShareRow | undefined): ResearchVia | null {
	if (row.homeProjectId === projectId) return row.scope === "org" ? "org" : "own";
	if (row.scope === "org") return "org";
	if (row.scope === "projects" && share) return "shared";
	return null;
}

/** The version a project sees: the pinned one of its share, else the latest. */
export const versionSeen = (row: ResearchRow, share: ShareRow | null | undefined): number => (share?.versionMode === "pinned" && share.pinnedVersion ? share.pinnedVersion : row.version);

export async function projectTags(db: Db, ids: (string | null | undefined)[]): Promise<Map<string, ResearchProjectTag>> {
	const wanted = [...new Set(ids.filter((id): id is string => !!id))];
	if (!wanted.length) return new Map();
	const rows = await db.select({ id: project.id, key: project.key, name: project.name }).from(project).where(inArray(project.id, wanted));
	return new Map(rows.map((r) => [r.id, r]));
}

type Tallies = Pick<DtoContext, "uses" | "examples" | "sources" | "shares">;

/** Uses, examples, sources and shares per research row. */
async function tallies(db: Db, ids: string[]): Promise<Tallies> {
	if (!ids.length) return { uses: new Map(), examples: new Map(), sources: new Map(), shares: new Map() };
	const uses = await db.select({ id: researchUse.researchId, n: count() }).from(researchUse).where(inArray(researchUse.researchId, ids)).groupBy(researchUse.researchId);
	const examples = await db.select({ id: researchExample.researchId, n: count() }).from(researchExample).where(inArray(researchExample.researchId, ids)).groupBy(researchExample.researchId);
	const sources = await db.select({ id: researchSource.researchId, n: count() }).from(researchSource).where(inArray(researchSource.researchId, ids)).groupBy(researchSource.researchId);
	const shareRows = await db.select().from(researchShare).where(inArray(researchShare.researchId, ids)).orderBy(researchShare.addedAt);
	const shares = new Map<string, ShareRow[]>();
	for (const s of shareRows) shares.set(s.researchId, [...(shares.get(s.researchId) ?? []), s]);
	return { uses: new Map(uses.map((u) => [u.id, Number(u.n)])), examples: new Map(examples.map((e) => [e.id, Number(e.n)])), sources: new Map(sources.map((s) => [s.id, Number(s.n)])), shares };
}

export interface DtoContext {
	tags: Map<string, ResearchProjectTag>;
	uses: Map<string, number>;
	examples: Map<string, number>;
	sources: Map<string, number>;
	/** The share rows of each research row (tags for their projects are in `tags`). */
	shares: Map<string, ShareRow[]>;
	libraryId: string | null;
	now?: number;
}

/** The project tag research keeps: where it was made (its home, unless that is the library). */
export const madeInOf = (row: ResearchRow, libraryId: string | null): string | null => row.madeInProjectId ?? (row.homeProjectId === libraryId ? null : row.homeProjectId);

export function researchDto(row: ResearchRow, ctx: DtoContext, seen: { via?: ResearchVia; share?: ShareRow | null; canEdit: boolean }): Research {
	const madeIn = madeInOf(row, ctx.libraryId);
	const pinned = seen.share?.versionMode === "pinned" ? (seen.share.pinnedVersion ?? row.version) : null;
	return {
		id: row.id,
		orgId: row.orgId,
		homeProjectId: row.homeProjectId,
		madeIn: madeIn ? (ctx.tags.get(madeIn) ?? null) : null,
		docId: row.docId,
		objectId: row.objectId,
		title: row.title,
		summary: row.summary,
		layer: row.layer,
		category: row.category,
		tags: row.tags,
		scope: row.scope,
		version: row.version,
		confidence: row.confidence,
		lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
		refreshDays: row.refreshDays,
		stale: isResearchStale(row, ctx.now),
		reviewerId: row.reviewerId,
		agentsCanCite: row.agentsCanCite,
		madeBy: row.madeBy,
		createdAt: row.createdAt.toISOString(),
		updatedAt: row.updatedAt.toISOString(),
		...(seen.via ? { via: seen.via } : {}),
		...(pinned !== null ? { pinnedVersion: pinned, newerVersion: row.version > pinned } : {}),
		canEdit: seen.canEdit,
		uses: ctx.uses.get(row.id) ?? 0,
		examples: ctx.examples.get(row.id) ?? 0,
		sourceCount: ctx.sources.get(row.id) ?? 0,
		// Org scope covers every project, and narrowing drops the shares: only `projects` lists them.
		sharedWith:
			row.scope === "projects"
				? (ctx.shares.get(row.id) ?? []).map((s) => ({ project: ctx.tags.get(s.projectId) ?? { id: s.projectId, key: null, name: "" }, versionMode: s.versionMode, pinnedVersion: s.pinnedVersion }))
				: [],
	};
}

export async function dtoContext(db: Db, rows: ResearchRow[], libraryId: string | null): Promise<DtoContext> {
	const counted = await tallies(
		db,
		rows.map((r) => r.id),
	);
	const shared = [...counted.shares.values()].flat().map((s) => s.projectId);
	const tags = await projectTags(db, [...rows.flatMap((r) => [r.madeInProjectId, r.homeProjectId]), ...shared]);
	return { tags, ...counted, libraryId };
}

/** Counts over what a scope sees, before the narrowing filters. */
export function countsOf(items: { row: ResearchRow; via: ResearchVia | null }[], now = Date.now()): ResearchCounts {
	const counts: ResearchCounts = { total: items.length, stale: 0, layers: {}, categories: {}, via: {} };
	for (const { row, via } of items) {
		if (isResearchStale(row, now)) counts.stale++;
		counts.layers[row.layer] = (counts.layers[row.layer] ?? 0) + 1;
		counts.categories[row.category] = (counts.categories[row.category] ?? 0) + 1;
		if (via) counts.via[via] = (counts.via[via] ?? 0) + 1;
	}
	return counts;
}

/** `layer`, `category` (and under it), `tag`, `q`, `stale`. */
export function matches(row: ResearchRow, q: ResearchListQuery, now = Date.now()): boolean {
	if (q.layer && row.layer !== q.layer) return false;
	if (q.category) {
		const c = q.category.split("/").map((p) => p.trim()).filter(Boolean).join("/");
		if (row.category !== c && !row.category.startsWith(`${c}/`)) return false;
	}
	if (q.tag && !row.tags.some((t) => t.toLowerCase() === q.tag!.toLowerCase())) return false;
	if (q.stale !== undefined && isResearchStale(row, now) !== q.stale) return false;
	if (q.q) {
		const words = q.q.toLowerCase().split(/\s+/).filter(Boolean);
		const text = [row.title, row.summary ?? "", row.category, ...row.tags].join(" ").toLowerCase();
		if (!words.every((w) => text.includes(w))) return false;
	}
	return true;
}

const scopeKeeps = (scope: ResearchListQuery["scope"], via: ResearchVia): boolean => {
	if (scope === "mine") return via === "own";
	if (scope === "withShared") return via === "own" || via === "shared";
	if (scope === "org") return via === "org";
	return true;
};

/** The caller's role in the library project (org research is edited there). */
async function libraryRole(db: Db, caller: ResearchCaller, libraryId: string | null): Promise<WorkspaceRole | null> {
	if (!libraryId) return null;
	return (await workspaceAccess(db, caller.userId, libraryId, caller.apiKey))?.role ?? null;
}

export interface ProjectView {
	projectId: string;
	orgId: string;
	role: WorkspaceRole;
	caller: ResearchCaller;
	/** An agent: research of others that may not be cited is left out. */
	forAgent?: boolean;
}

/** A project's library: its own research, research shared with it, and the org's. */
export async function projectLibrary(db: Db, view: ProjectView, q: ResearchListQuery): Promise<{ research: Research[]; counts: ResearchCounts; libraryProjectId: string | null; rows: { row: ResearchRow; via: ResearchVia; share: ShareRow | null }[] }> {
	const now = Date.now();
	const rows = await db.select().from(research).where(eq(research.orgId, view.orgId)).orderBy(desc(research.updatedAt));
	const shares = new Map((await db.select().from(researchShare).where(eq(researchShare.projectId, view.projectId))).map((s) => [s.researchId, s]));
	const seen = rows.flatMap((row) => {
		const share = shares.get(row.id);
		const via = viaOf(row, view.projectId, share);
		if (!via) return [];
		if (view.forAgent && via !== "own" && !row.agentsCanCite) return [];
		return [{ row, via, share: share ?? null }];
	});
	const inScope = seen.filter((s) => scopeKeeps(q.scope, s.via));
	const counts = countsOf(inScope, now);
	const picked = inScope.filter((s) => matches(s.row, q, now)).slice(0, q.limit ?? 200);
	const library = await libraryProjectOf(db, view.orgId);
	const libRole = picked.some((s) => s.via === "org") ? await libraryRole(db, view.caller, library?.id ?? null) : null;
	const ctx = { ...(await dtoContext(db, picked.map((s) => s.row), library?.id ?? null)), now };
	const canEdit = (s: (typeof picked)[number]) => {
		if (s.via === "own") return canEditWorkspace(view.role);
		if (s.via === "shared") return !!s.share?.canEdit && canEditWorkspace(view.role);
		return !!libRole && canEditWorkspace(libRole);
	};
	return {
		research: picked.map((s) => researchDto(s.row, ctx, { via: s.via, share: s.share, canEdit: canEdit(s) })),
		counts,
		libraryProjectId: library?.id ?? null,
		rows: picked,
	};
}

/** What a caller may do with one research row, and the project they see it from. */
export interface ResearchAccess {
	row: ResearchRow;
	/** The project the caller reaches it through (its home, or a project it is shared with). */
	through: Omit<WorkspaceScope, "auth">;
	via: ResearchVia;
	share: ShareRow | null;
	canEdit: boolean;
	/** Edit on the home project: sharing and moving are for these. */
	homeEdit: boolean;
}

/** Null: the caller may not see it (answer 404, like a row that does not exist). */
export async function researchAccess(db: Db, caller: ResearchCaller, row: ResearchRow, from?: string): Promise<ResearchAccess | null> {
	const home = await workspaceAccess(db, caller.userId, row.homeProjectId, caller.apiKey);
	const shares = row.scope === "projects" ? await db.select().from(researchShare).where(eq(researchShare.researchId, row.id)) : [];
	let through: Omit<WorkspaceScope, "auth"> | null = null;
	let share: ShareRow | null = null;
	let canEdit = !!home && canEditWorkspace(home.role);
	for (const s of shares) {
		const access = await workspaceAccess(db, caller.userId, s.projectId, caller.apiKey);
		if (!access) continue;
		if (s.canEdit && canEditWorkspace(access.role)) canEdit = true;
		// The project asked for (a box's) wins; else the first share the caller can open.
		if (!through || s.projectId === from) {
			through = access;
			share = s;
		}
	}
	const viaHome = home && (!from || from === row.homeProjectId || !share || share.projectId !== from);
	if (viaHome) return { row, through: home, via: row.scope === "org" ? "org" : "own", share: null, canEdit, homeEdit: canEditWorkspace(home.role) };
	if (through) return { row, through, via: "shared", share, canEdit, homeEdit: false };
	return null;
}

/** The doc's Markdown from its home (null when the computer is offline or the doc is gone). */
export async function readMarkdown(deps: ResearchDeps, row: ResearchRow): Promise<string | null> {
	const [home] = await deps.db.select({ runnerId: project.runnerId, status: project.status }).from(project).where(eq(project.id, row.homeProjectId));
	if (!home?.runnerId || !deps.links.isOnline(home.runnerId)) return null;
	const place = await docHome(deps.db, deps.rooms, home.runnerId, row.homeProjectId, row.docId).catch(() => null);
	if (!place) return null;
	return deps.rooms.read(place.docId, home.runnerId, (doc) => fragmentToMarkdown(pageFragment(doc, row.docId))).catch(() => null);
}

export const exampleDto = (row: ExampleRow): ResearchExample => ({
	id: row.id,
	researchId: row.researchId,
	objectId: row.objectId,
	projectId: row.projectId,
	kind: row.kind,
	title: row.title,
	path: row.path,
	status: row.status,
	madeBy: row.madeBy,
	createdAt: row.createdAt.toISOString(),
});

export async function sourcesOf(db: Db, researchId: string) {
	const rows = await db.select().from(researchSource).where(eq(researchSource.researchId, researchId)).orderBy(researchSource.n);
	return rows.map((s) => ({ n: s.n, ...sourceParts(s.title), url: s.url, kind: s.kind, accessedAt: s.accessedAt?.toISOString() ?? null }));
}

/** Uses, newest first, with what they informed. */
export async function usesOf(db: Db, researchId: string, limit = 20): Promise<ResearchUse[]> {
	const rows = await db
		.select({ u: researchUse, title: object.title, kind: object.kind })
		.from(researchUse)
		.leftJoin(object, eq(object.id, researchUse.objectId))
		.where(eq(researchUse.researchId, researchId))
		.orderBy(desc(researchUse.at))
		.limit(limit);
	const tags = await projectTags(
		db,
		rows.map((r) => r.u.projectId),
	);
	return rows.map(({ u, title, kind }) => ({
		id: u.id,
		project: tags.get(u.projectId) ?? { id: u.projectId, key: null, name: "" },
		runId: u.runId,
		objectId: u.objectId,
		objectTitle: title ?? null,
		objectKind: kind ?? null,
		version: u.version,
		at: u.at.toISOString(),
	}));
}

/** The research a doc's text links to: `[[research:res_…]](Title)`, `[Title](res_…)` or its address. */
export const linkedResearch = (markdown: string): string[] => [...new Set([...markdown.matchAll(/(?:\[\[research:|\]\(|\/docs\/)(res_[0-9A-Za-z]+)/g)].map((m) => m[1]!))];

/** How many neighbours a doc lists by category or tag, beside those its text links to. */
const NEAR_MAX = 5;

/** A doc's neighbours the caller can see: research its text links to or that links to it, then the same category or a shared tag. */
async function neighboursOf(db: Db, access: ResearchAccess, caller: ResearchCaller, markdown: string | null): Promise<ResearchDetail["related"]> {
	const { row } = access;
	const top = row.category.split("/")[0]!;
	const rows = (await db.select().from(research).where(eq(research.orgId, row.orgId)).orderBy(desc(research.updatedAt))).filter((r) => r.id !== row.id);
	const named = linkedResearch(markdown ?? "");
	// Who links here: each doc's search entry holds the ids its text links to (`indexResearch`).
	const back = new Set(
		rows.length
			? (await db.select({ key: searchDocument.entityKey }).from(searchDocument).where(and(inArray(searchDocument.entityKey, rows.map((r) => `research:${r.id}`)), like(searchDocument.body, likeContains(row.id))))).map((d) => d.key.slice("research:".length))
			: [],
	);
	const linked = [...named.flatMap((id) => rows.find((r) => r.id === id) ?? []), ...rows.filter((r) => back.has(r.id) && !named.includes(r.id))];
	const near = rows.filter((r) => !linked.includes(r) && (r.category.split("/")[0] === top || r.tags.some((t) => row.tags.includes(t))));
	const seen = async (r: ResearchRow) => r.scope === "org" || r.homeProjectId === access.through.workspace.id || (await researchAccess(db, caller, r)) !== null;
	const out: ResearchDetail["related"] = [];
	const add = (r: ResearchRow, isLinked: boolean) => out.push({ id: r.id, title: r.title, summary: r.summary, docId: r.docId, homeProjectId: r.homeProjectId, layer: r.layer, category: r.category, version: r.version, stale: isResearchStale(r), linked: isLinked });
	for (const r of linked) if (await seen(r)) add(r, true);
	let found = 0;
	for (const r of near) {
		if (found >= NEAR_MAX) break;
		if (await seen(r)) {
			add(r, false);
			found++;
		}
	}
	return out;
}

/** One research row in full, as `access` sees it. */
export async function researchDetail(deps: ResearchDeps, access: ResearchAccess, caller: ResearchCaller): Promise<ResearchDetail> {
	const { db } = deps;
	const { row } = access;
	const library = await libraryProjectOf(db, row.orgId);
	const ctx = await dtoContext(db, [row], library?.id ?? null);
	const base = researchDto(row, ctx, { via: access.via, share: access.share, canEdit: access.canEdit });
	const shareRows = await db.select().from(researchShare).where(eq(researchShare.researchId, row.id));
	const shareTags = await projectTags(
		db,
		shareRows.map((s) => s.projectId),
	);
	const examples = await db.select().from(researchExample).where(eq(researchExample.researchId, row.id)).orderBy(desc(researchExample.createdAt));
	const markdown = await readMarkdown(deps, row);
	return {
		...base,
		markdown,
		sources: await sourcesOf(db, row.id),
		shares: shareRows.map((s) => ({
			project: shareTags.get(s.projectId) ?? { id: s.projectId, key: null, name: "" },
			versionMode: s.versionMode,
			pinnedVersion: s.pinnedVersion,
			canEdit: s.canEdit,
			addedAt: s.addedAt.toISOString(),
		})),
		recentUses: await usesOf(db, row.id, 10),
		exampleList: examples.map(exampleDto),
		related: await neighboursOf(db, access, caller, markdown),
	};
}

/** The org's research page: org-level research, project research shared out, and per project what it made, shared and used. */
export async function orgLibrary(db: Db, scope: { orgId: string; caller: ResearchCaller; orgRole: OrgRole; visible: Map<string, { key: string | null }> }) {
	const now = Date.now();
	const rows = await db.select().from(research).where(eq(research.orgId, scope.orgId)).orderBy(desc(research.updatedAt));
	const library = await libraryProjectOf(db, scope.orgId);
	const shares = rows.length ? await db.select().from(researchShare).where(inArray(researchShare.researchId, rows.map((r) => r.id))) : [];
	const sharesOf = (id: string) => shares.filter((s) => s.researchId === id);
	const orgRows = rows.filter((r) => r.scope === "org");
	const sharedRows = rows.filter((r) => r.scope === "projects" && (scope.visible.has(r.homeProjectId) || sharesOf(r.id).some((s) => scope.visible.has(s.projectId))));
	const ownRows = rows.filter((r) => r.scope === "project" && scope.visible.has(r.homeProjectId));
	const roles = new Map<string, WorkspaceRole | null>();
	const roleIn = async (projectId: string) => {
		if (!roles.has(projectId)) roles.set(projectId, (await workspaceAccess(db, scope.caller.userId, projectId, scope.caller.apiKey))?.role ?? null);
		return roles.get(projectId) ?? null;
	};
	const ctx = { ...(await dtoContext(db, [...orgRows, ...sharedRows, ...ownRows], library?.id ?? null)), now };
	const dto = async (r: ResearchRow, via: ResearchVia) => {
		const role = await roleIn(r.homeProjectId);
		return researchDto(r, ctx, { via, canEdit: !!role && canEditWorkspace(role) });
	};
	const projectIds = [...scope.visible.keys()].filter((id) => id !== library?.id);
	const tags = await projectTags(db, projectIds);
	const useRows = projectIds.length ? await db.select({ id: researchUse.projectId, n: count() }).from(researchUse).where(inArray(researchUse.projectId, projectIds)).groupBy(researchUse.projectId) : [];
	const uses = new Map(useRows.map((u) => [u.id, Number(u.n)]));
	const weekAgo = now - 7 * 86_400_000;
	const thisWeek = new Set([...shares.filter((s) => s.addedAt.getTime() >= weekAgo).map((s) => s.researchId), ...orgRows.filter((r) => r.updatedAt.getTime() >= weekAgo && r.madeInProjectId).map((r) => r.id)]);
	return {
		org: await Promise.all(orgRows.map((r) => dto(r, "org"))),
		shared: await Promise.all(sharedRows.map((r) => dto(r, "shared"))),
		own: await Promise.all(ownRows.map((r) => dto(r, "own"))),
		projects: projectIds
			.filter((id) => tags.has(id))
			.map((id) => ({
				project: tags.get(id)!,
				made: rows.filter((r) => madeInOf(r, library?.id ?? null) === id).length,
				shared: rows.filter((r) => r.homeProjectId === id && r.scope === "projects").length,
				uses: uses.get(id) ?? 0,
			})),
		sharedThisWeek: [...thisWeek].filter((id) => orgRows.some((r) => r.id === id) || sharedRows.some((r) => r.id === id)).length,
		counts: countsOf([...orgRows.map((row) => ({ row, via: "org" as const })), ...sharedRows.map((row) => ({ row, via: "shared" as const })), ...ownRows.map((row) => ({ row, via: "own" as const }))], now),
		libraryProjectId: library?.id ?? null,
	};
}
