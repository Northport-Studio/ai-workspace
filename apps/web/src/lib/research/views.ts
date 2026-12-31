/**
 * What the research screens draw, worked out from the rows (pure): the Docs column's Research section, a library's
 * rows, groups, filters and head line, and the org's. The layout and the pages call these; the catalog stories too.
 */
import type { OrgResearch, ResearchCounts, ResearchDetail, ResearchLayer, ResearchProjectTag } from "@yard/shared/contract";
import type { ResearchAsideView } from "./ResearchAside.svelte";
import type { LibraryFilterChip, LibraryGroup } from "./ResearchLibraryView.svelte";
import type { ResearchRowView } from "./ResearchRow.svelte";
import type { ResearchSide, ResearchSideCategory } from "./ResearchSideSection.svelte";
import {
	agoText,
	categoryTree,
	CONFIDENCE_LABEL,
	CONFIDENCE_LEVEL,
	refreshText,
	freshness,
	groupByCategory,
	groupByLayer,
	headCounts,
	LAYER_ICON,
	LAYER_LABEL,
	LAYER_NOTE,
	RESEARCH_LAYERS,
	relevance,
	scopeChip,
	topOf,
	versionState,
	type CategoryNode,
	type ResearchRow,
	type Viewer,
} from "./research.ts";

/** The address query of a library page. */
export interface LibraryQuery {
	view: "layer" | "category";
	layer: ResearchLayer | null;
	category: string | null;
	via: "own" | "shared" | "org" | null;
	stale: boolean;
}

export function readQuery(params: Pick<URLSearchParams, "get">): LibraryQuery {
	const layer = params.get("layer");
	const via = params.get("via");
	return {
		view: params.get("view") === "category" ? "category" : "layer",
		layer: (RESEARCH_LAYERS as readonly string[]).includes(layer ?? "") ? (layer as ResearchLayer) : null,
		category: params.get("category") || null,
		via: via === "own" || via === "shared" || via === "org" ? via : null,
		stale: params.get("stale") === "1",
	};
}

/** The query with some keys changed (null drops one), as `?a=b` or "". */
export function withQuery(q: Partial<LibraryQuery>, change: Partial<Record<keyof LibraryQuery, string | boolean | null>>): string {
	const out = new URLSearchParams();
	const all = { ...q, ...change } as Record<string, unknown>;
	for (const key of ["view", "layer", "category", "via", "stale"]) {
		const v = all[key];
		if (v === null || v === undefined || v === false || v === "") continue;
		if (key === "view" && v === "layer") continue;
		out.set(key, v === true ? "1" : String(v));
	}
	const s = out.toString();
	return s ? `?${s}` : "";
}

/** The item of the Docs column open now. */
export function sideActive(q: LibraryQuery | null, docId: string | null): string | null {
	if (docId) return `doc:${docId}`;
	if (!q) return null;
	if (q.category) return `cat:${q.category}`;
	if (q.layer) return `layer:${q.layer}`;
	if (q.via) return `via:${q.via}`;
	if (q.stale) return "stale";
	return "library";
}

function sideTree(nodes: CategoryNode[], open: string | null, rows: readonly ResearchRow[], href: (path: string) => string, docHref: (r: ResearchRow) => string): ResearchSideCategory[] {
	return nodes.map((n) => {
		const isOpen = !!open && (open === n.path || open.startsWith(`${n.path}/`));
		return {
			path: n.path,
			name: n.name,
			count: n.count,
			href: href(n.path),
			open: isOpen,
			children: isOpen ? sideTree(n.children, open, rows, href, docHref) : [],
			docs: isOpen ? rows.filter((r) => r.category.split("/").map((p) => p.trim()).join("/") === n.path).map((r) => ({ key: r.docId, title: r.title, href: docHref(r) })) : [],
		};
	});
}

export interface SideInput {
	rows: readonly ResearchRow[];
	counts: ResearchCounts | null;
	projectName: string;
	orgName: string;
	/** The research page with a query. */
	pageHref: (query: string) => string;
	docHref: (r: ResearchRow) => string;
	active: string | null;
	/** The category open in the tree (the open doc's, or the filter's). */
	openCategory: string | null;
	onrequest?: () => void;
}

/** The project's Research section of the Docs column. */
export function projectSide(i: SideInput): ResearchSide {
	const h = headCounts(i.rows, i.counts);
	const layer = (l: ResearchLayer) => i.counts?.layers[l] ?? i.rows.filter((r) => r.layer === l).length;
	return {
		label: "Research",
		total: h.docs,
		active: i.active,
		onrequest: i.onrequest,
		groups: [
			{
				items: [
					{ key: "library", label: "Research library", icon: "library", count: h.docs, href: i.pageHref("") },
					...RESEARCH_LAYERS.map((l) => ({ key: `layer:${l}`, label: LAYER_LABEL[l], icon: LAYER_ICON[l], count: layer(l), href: i.pageHref(`?layer=${l}`), sub: true })),
				],
			},
			{
				label: "Sharing",
				items: [
					{ key: "via:own", label: `Made in ${i.projectName}`, icon: "lock", count: h.own, href: i.pageHref("?via=own") },
					{ key: "via:shared", label: `Shared with ${i.projectName}`, icon: "share-2", count: h.shared, href: i.pageHref("?via=shared") },
					{ key: "via:org", label: `${i.orgName} research`, icon: "building-2", count: i.counts?.via.org ?? i.rows.filter((r) => r.via === "org").length, href: i.pageHref("?via=org") },
				],
			},
		],
		categories: sideTree(categoryTree(i.counts?.categories ?? countCategories(i.rows)), i.openCategory, i.rows, (p) => i.pageHref(`?category=${encodeURIComponent(p)}`), i.docHref),
	};
}

export interface OrgSideInput {
	data: OrgResearch | null;
	orgName: string;
	pageHref: (query: string) => string;
	docHref: (r: ResearchRow) => string;
	active: string | null;
	openCategory: string | null;
	hueOf: (p: ResearchProjectTag) => number;
	onrequest?: () => void;
}

/** The org's: its research, made at org level, shared by projects, in need of a refresh; layers; by project tag. */
export function orgSide(i: OrgSideInput): ResearchSide {
	const rows = orgRows(i.data);
	const counts = i.data?.counts ?? null;
	return {
		label: `${i.orgName} library`,
		total: counts?.total ?? rows.length,
		active: i.active,
		onrequest: i.onrequest,
		groups: [
			{
				items: [
					{ key: "library", label: "Research", icon: "library", count: counts?.total ?? rows.length, href: i.pageHref("") },
					{ key: "via:org", label: `Made in ${i.orgName}`, icon: "building-2", count: i.data?.org.length ?? 0, href: i.pageHref("?via=org") },
					{ key: "via:shared", label: "Shared by projects", icon: "share-2", count: i.data?.shared.length ?? 0, href: i.pageHref("?via=shared") },
					{ key: "stale", label: "Needs a refresh", icon: "refresh-cw", count: counts?.stale ?? rows.filter((r) => r.stale).length, href: i.pageHref("?stale=1") },
				],
			},
			{
				label: "Layers",
				items: RESEARCH_LAYERS.map((l) => ({ key: `layer:${l}`, label: LAYER_LABEL[l], icon: LAYER_ICON[l], count: counts?.layers[l] ?? rows.filter((r) => r.layer === l).length, href: i.pageHref(`?layer=${l}`) })),
			},
			{
				label: "By project tag",
				items: (i.data?.projects ?? []).map((p) => ({ key: `project:${p.project.id}`, label: p.project.name, hue: i.hueOf(p.project), count: p.made + p.shared, href: i.pageHref(`?project=${encodeURIComponent(p.project.id)}`) })),
			},
		],
		categories: [],
	};
}

/** The org's rows: org research, then project research shared out, each once. */
export function orgRows(data: OrgResearch | null): ResearchRow[] {
	if (!data) return [];
	const seen = new Set<string>();
	return [...data.org.map((r) => ({ ...r, via: "org" as const })), ...data.shared.map((r) => ({ ...r, via: "shared" as const }))].filter((r) => !seen.has(r.id) && !!seen.add(r.id));
}

function countCategories(rows: readonly ResearchRow[]): Record<string, number> {
	const out: Record<string, number> = {};
	for (const r of rows) out[r.category] = (out[r.category] ?? 0) + 1;
	return out;
}

export interface RowContext {
	viewer: Viewer;
	href: (r: ResearchRow) => string;
	now?: number;
	hueOf?: (p: ResearchProjectTag) => number;
}

export function rowView(r: ResearchRow, c: RowContext): ResearchRowView {
	const usedBy = [...(r.madeIn ? [r.madeIn] : []), ...(r.sharedWith ?? []).map((s) => s.project)].filter((p, i, all) => all.findIndex((x) => x.id === p.id) === i);
	return {
		row: r,
		href: c.href(r),
		chip: scopeChip(r, c.viewer),
		fresh: freshness(r, c.now),
		relevance: relevance(r),
		usedBy: c.hueOf ? usedBy.map((p) => ({ ...p, hue: c.hueOf!(p) })) : undefined,
		version: versionState(r),
	};
}

/** The groups of a library page: by layer, with each layer's note, or by top category. */
export function libraryGroups(views: ResearchRowView[], by: "layer" | "category", projectName: string): LibraryGroup[] {
	if (by === "category") {
		const ids = new Map(views.map((v) => [v.row.id, v]));
		return groupByCategory(views.map((v) => v.row)).map((g) => ({ key: `cat:${g.category}`, label: g.category, rows: g.rows.map((r) => ids.get(r.id)!) }));
	}
	const ids = new Map(views.map((v) => [v.row.id, v]));
	return groupByLayer(views.map((v) => v.row)).map((g) => ({
		key: g.layer,
		layer: g.layer,
		label: LAYER_LABEL[g.layer],
		note: LAYER_NOTE[g.layer].replace("{project}", projectName),
		rows: g.rows.map((r) => ids.get(r.id)!),
	}));
}

/** All, then the top categories biggest first. */
export function filterChips(rows: readonly ResearchRow[], counts: ResearchCounts | null, current: string | null, href: (category: string | null) => string, max = 8): LibraryFilterChip[] {
	const tops = new Map<string, number>();
	for (const [path, n] of Object.entries(counts?.categories ?? countCategories(rows))) tops.set(topOf(path), (tops.get(topOf(path)) ?? 0) + n);
	const total = counts?.total ?? rows.length;
	const sorted = [...tops].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max);
	const top = current ? topOf(current) : null;
	return [{ label: "All", count: total, href: href(null), on: !current }, ...sorted.map(([label, count]) => ({ label, count, href: href(label), on: top === label }))];
}

export interface AsideContext {
	orgName: string;
	/** A person's or agent's name by id. */
	nameOf: (id: string | null) => string | null;
	/** Where an example opens. */
	exampleHref: (id: string) => string;
	/** Where related research opens. */
	researchHref: (id: string) => string;
	/** Where an item or file it informed opens. */
	objectHref?: (objectId: string) => string | undefined;
	now?: number;
}

/** The Research tab of a research doc. */
export function asideView(d: ResearchDetail, c: AsideContext): ResearchAsideView {
	const pinned = d.shares.filter((s) => s.versionMode === "pinned");
	const usedIn = (u: ResearchDetail["recentUses"][number]) => (u.objectTitle ? ` for ${u.objectTitle}` : u.runId ? " in a run" : "");
	return {
		confidence: d.confidence ? { level: CONFIDENCE_LEVEL[d.confidence], label: CONFIDENCE_LABEL[d.confidence] } : null,
		fresh: freshness(d, c.now),
		refresh: refreshText(d, c.now),
		reviewer: c.nameOf(d.reviewerId),
		examples: d.exampleList.map((e) => ({ id: e.id, title: e.title, kind: e.kind, status: e.status, href: c.exampleHref(e.id) })),
		examplesHref: d.exampleList[0] ? c.exampleHref(d.exampleList[0].id) : null,
		home: d.madeIn?.name ?? c.orgName,
		sharedWith: d.shares.map((s) => s.project.name),
		sharedNote: d.scope === "org" ? `Every project in ${c.orgName}` : undefined,
		theyGet: !d.shares.length ? "—" : pinned.length === d.shares.length ? "The version they add" : pinned.length ? `Latest, ${pinned.map((s) => s.project.name).join(", ")} pinned` : "Latest version",
		uses: d.recentUses.slice(0, 4).map((u) => ({
			id: u.id,
			text: `${u.project.key ?? u.project.name} read v${u.version}${usedIn(u)}`,
			when: agoText(u.at, c.now).replace(/^./, (ch) => ch.toUpperCase()),
		})),
		informed: d.recentUses
			.filter((u) => u.objectId && u.objectTitle)
			.filter((u, i, all) => all.findIndex((x) => x.objectId === u.objectId) === i)
			.map((u) => ({ id: u.objectId!, label: u.objectTitle!, href: c.objectHref?.(u.objectId!) })),
		related: d.related.map((r) => ({ id: r.id, title: r.title, layer: r.layer, stale: r.stale, href: c.researchHref(r.id) })),
	};
}

/** "Updated 4 days ago by Claude, reviewed by Mira Okafor". */
export function bylineOf(d: Pick<ResearchDetail, "updatedAt" | "madeBy" | "reviewerId">, nameOf: (id: string | null) => string | null, now = Date.now()): string {
	const by = nameOf(d.madeBy);
	const reviewer = nameOf(d.reviewerId);
	return `Updated ${agoText(d.updatedAt, now)}${by ? ` by ${by}` : ""}${reviewer ? `, reviewed by ${reviewer}` : ""}`;
}

/** The head line of a project's library. */
export function libraryStats(rows: readonly ResearchRow[], counts: ResearchCounts | null, projectName: string): { n: number; label: string }[] {
	const h = headCounts(rows, counts);
	return [
		{ n: h.docs, label: h.docs === 1 ? "doc" : "docs" },
		{ n: h.categories, label: h.categories === 1 ? "category" : "categories" },
		...(h.sources !== null ? [{ n: h.sources, label: h.sources === 1 ? "source" : "sources" }] : []),
		{ n: h.own, label: `made in ${projectName}` },
		{ n: h.shared, label: `shared with ${projectName}` },
		{ n: h.stale, label: h.stale === 1 ? "needs a refresh" : "need a refresh" },
	];
}
