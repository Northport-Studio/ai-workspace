/**
 * The research library's pure helpers (wave 17, `.yard/sources/research/design.md`): layer and depth names, how fresh
 * a doc is, the scope chip a row shows from where it is seen, how relevant it is, the rows grouped by layer or by
 * category, the category tree the sidebar folds, and the layered sections of a research doc's Markdown.
 */
import { isResearchStale, RESEARCH_LAYERS, type Research, type ResearchCounts, type ResearchLayer, type ResearchProjectTag, type ResearchShare } from "@yard/shared/contract";
import type { Project } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui/icons.ts";

export { RESEARCH_LAYERS };

/** A row of a list as the web reads it. */
export type ResearchRow = Research & {
	/** A refresh is running for it. */
	refreshing?: boolean;
};

export const LAYER_LABEL: Record<ResearchLayer, string> = { foundation: "Foundations", topic: "Topics", deep: "Deep dives" };
/** One doc's depth badge. */
export const DEPTH_LABEL: Record<ResearchLayer, string> = { foundation: "Overview", topic: "Topic", deep: "Deep dive" };
export const LAYER_ICON: Record<ResearchLayer, IconName> = { foundation: "book-open", topic: "layers", deep: "flask-conical" };
/** What a layer holds, under its head on the library page (`{project}`: the project's name). */
export const LAYER_NOTE: Record<ResearchLayer, string> = {
	foundation: "Start here: what each area is and why it matters for {project}",
	topic: "Choices and techniques, compared for our engine and targets",
	deep: "Measured, in-depth work: papers, profiles and prototypes",
};
/** The bars of a depth badge, of three. */
export const DEPTH_BARS: Record<ResearchLayer, number> = { foundation: 1, topic: 2, deep: 3 };
/** "6 more foundations". */
export const LAYER_NOUN: Record<ResearchLayer, [string, string]> = { foundation: ["foundation", "foundations"], topic: ["topic", "topics"], deep: ["deep dive", "deep dives"] };

const DAY = 86_400_000;

/** "today", "yesterday", "4 days ago", "3 weeks ago", "1 month ago", "2 years ago". */
export function agoText(iso: string | null, now = Date.now()): string {
	if (!iso) return "never";
	const days = Math.floor((now - Date.parse(iso)) / DAY);
	if (!Number.isFinite(days)) return "never";
	if (days <= 0) return "today";
	if (days === 1) return "yesterday";
	if (days < 14) return `${days} days ago`;
	if (days < 30) return `${Math.round(days / 7)} weeks ago`;
	if (days < 365) return `${Math.round(days / 30)} months ago`.replace(/^1 months/, "1 month");
	const years = Math.round(days / 365);
	return years === 1 ? "1 year ago" : `${years} years ago`;
}

/** "4 days", "3 weeks": the phone's short form, without "ago". */
export const agoShort = (iso: string | null, now = Date.now()): string => agoText(iso, now).replace(/ ago$/, "");

export type FreshTone = "ok" | "warn" | "danger";

export interface Freshness {
	/** "3 weeks ago" (when last checked, or written when never checked). */
	label: string;
	tone: FreshTone;
	stale: boolean;
	/** When the next re-check is due, with keep-fresh on. */
	next: string | null;
}

/**
 * How fresh a doc is: stale (red) once `lastCheckedAt + refreshDays` is past, amber in the last quarter of its
 * window (or after 60 days with no keep-fresh), green otherwise.
 */
export function freshness(r: Pick<Research, "lastCheckedAt" | "updatedAt" | "refreshDays"> & { stale?: boolean }, now = Date.now()): Freshness {
	const from = r.lastCheckedAt ?? r.updatedAt;
	const stale = r.stale ?? isResearchStale(r, now);
	const age = (now - Date.parse(from)) / DAY;
	const next = r.refreshDays ? new Date(Date.parse(from) + r.refreshDays * DAY).toISOString() : null;
	const tone: FreshTone = stale ? "danger" : r.refreshDays ? (age > r.refreshDays * 0.6 ? "warn" : "ok") : age > 60 ? "warn" : "ok";
	return { label: agoText(from, now), tone, stale, next };
}

/** "Every 90 days, next 26 Mar"; "Not kept fresh". */
export function refreshText(r: Pick<Research, "lastCheckedAt" | "updatedAt" | "refreshDays">, now = Date.now()): string {
	if (!r.refreshDays) return "Not kept fresh";
	const { next, stale } = freshness(r, now);
	const when = next ? new Date(next).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "";
	return `Every ${r.refreshDays} days, ${stale ? "due since" : "next"} ${when}`;
}

export interface ScopeChip {
	label: string;
	icon: IconName;
	/** `org`: drawn in the accent (org research); the others are neutral. */
	tone: "org" | "neutral";
}

/** Where the viewer stands: the project the library is of (null in the org's view), and the org's name. */
export interface Viewer {
	projectId: string | null;
	projectName: string;
	orgName: string;
}

/**
 * The scope chip of a row, from where it is seen: "Northport" (org research), "From Driftwood" (shared with this
 * project), "Shared · 2 projects" / "Shared · Tidepool" (this project's, shared out), "Lantern only".
 */
export function scopeChip(r: ResearchRow, viewer: Viewer): ScopeChip {
	if (r.scope === "org") return { label: viewer.orgName, icon: "building-2", tone: "org" };
	const own = viewer.projectId ? r.homeProjectId === viewer.projectId && r.via !== "shared" : false;
	const maker = r.madeIn?.name ?? "another project";
	if (!viewer.projectId) return r.scope === "projects" ? { label: maker, icon: "link", tone: "neutral" } : { label: `${maker} only`, icon: "lock", tone: "neutral" };
	if (!own) return { label: `From ${maker}`, icon: "link", tone: "neutral" };
	if (r.scope === "projects") {
		const shares = r.sharedWith ?? [];
		const label = shares.length === 1 ? `Shared · ${shares[0]!.project.name}` : shares.length > 1 ? `Shared · ${shares.length} projects` : "Shared";
		return { label, icon: "share-2", tone: "neutral" };
	}
	return { label: `${viewer.projectName} only`, icon: "lock", tone: "neutral" };
}

export interface Relevance {
	/** Of five. */
	level: number;
	label: "Core" | "High" | "Medium" | "Low";
}

/**
 * How relevant it is to the project, from what it is used for: its own research and research used often rank higher.
 * The contract has no relevance field; this reads `uses` and `via` (noted in the wave report).
 */
export function relevance(r: Pick<Research, "uses" | "via" | "layer">): Relevance {
	let level = r.uses >= 6 ? 5 : r.uses >= 3 ? 4 : r.uses >= 1 ? 3 : 2;
	if (r.via === "own" && level < 5 && r.uses >= 1) level += 1;
	if (r.layer === "foundation" && level < 4) level += 1;
	level = Math.min(5, level);
	return { level, label: level >= 5 ? "Core" : level === 4 ? "High" : level === 3 ? "Medium" : "Low" };
}

/** Confidence as a five-step meter. */
export const CONFIDENCE_LEVEL: Record<"low" | "medium" | "high", number> = { low: 2, medium: 3, high: 4 };
export const CONFIDENCE_LABEL: Record<"low" | "medium" | "high", string> = { low: "Low", medium: "Medium", high: "High" };

/** The row is in a category or under it. */
export function inCategory(category: string, filter: string | null): boolean {
	if (!filter) return true;
	return category === filter || category.startsWith(`${filter}/`);
}

export const topOf = (category: string): string => category.split("/")[0]!.trim();

export interface LayerGroup<T> {
	layer: ResearchLayer;
	rows: T[];
}

/** The rows by layer, Foundations first; a layer with no rows is left out. */
export function groupByLayer<T extends Pick<Research, "layer" | "title">>(rows: readonly T[]): LayerGroup<T>[] {
	return RESEARCH_LAYERS.map((layer) => ({ layer, rows: rows.filter((r) => r.layer === layer).sort((a, b) => a.title.localeCompare(b.title)) })).filter((g) => g.rows.length > 0);
}

export interface CategoryGroup<T> {
	category: string;
	rows: T[];
}

/** The rows by their top category, the biggest first; inside one, Foundations before Topics before Deep dives. */
export function groupByCategory<T extends Pick<Research, "layer" | "title" | "category">>(rows: readonly T[]): CategoryGroup<T>[] {
	const by = new Map<string, T[]>();
	for (const r of rows) {
		const top = topOf(r.category);
		by.set(top, [...(by.get(top) ?? []), r]);
	}
	const order = (l: ResearchLayer) => RESEARCH_LAYERS.indexOf(l);
	return [...by]
		.map(([category, list]) => ({ category, rows: list.sort((a, b) => order(a.layer) - order(b.layer) || a.title.localeCompare(b.title)) }))
		.sort((a, b) => b.rows.length - a.rows.length || a.category.localeCompare(b.category));
}

export interface CategoryNode {
	name: string;
	/** The full slash path. */
	path: string;
	/** Its own docs and those under it. */
	count: number;
	children: CategoryNode[];
}

/** The category tree of `counts.categories` (per full path; a parent's count is summed here), biggest first. */
export function categoryTree(categories: Readonly<Record<string, number>>): CategoryNode[] {
	const root: CategoryNode = { name: "", path: "", count: 0, children: [] };
	for (const [path, n] of Object.entries(categories)) {
		let at = root;
		const parts = path.split("/").map((p) => p.trim()).filter(Boolean);
		parts.forEach((name, i) => {
			const full = parts.slice(0, i + 1).join("/");
			let node = at.children.find((c) => c.path === full);
			if (!node) {
				node = { name, path: full, count: 0, children: [] };
				at.children.push(node);
			}
			node.count += n;
			at = node;
		});
	}
	const sort = (nodes: CategoryNode[]): CategoryNode[] => nodes.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).map((n) => ({ ...n, children: sort(n.children) }));
	return sort(root.children);
}

/** The counts a library's head line shows. */
export function headCounts(rows: readonly ResearchRow[], counts: ResearchCounts | null): { docs: number; categories: number; sources: number | null; own: number; shared: number; stale: number } {
	const sources = rows.some((r) => typeof r.sourceCount === "number") ? rows.reduce((n, r) => n + (r.sourceCount ?? 0), 0) : null;
	return {
		docs: counts?.total ?? rows.length,
		categories: new Set(Object.keys(counts?.categories ?? {}).map(topOf)).size || new Set(rows.map((r) => topOf(r.category))).size,
		sources,
		own: counts?.via.own ?? rows.filter((r) => r.via === "own").length,
		shared: counts?.via.shared ?? rows.filter((r) => r.via === "shared").length,
		stale: counts?.stale ?? rows.filter((r) => r.stale).length,
	};
}

export interface VersionState {
	label: string;
	icon: IconName;
	tone: "ok" | "accent" | "neutral";
}

/**
 * A doc's version state across the projects that use it: "All on latest", "DRW on v2, v3 out" (pinned behind),
 * "DRW pinned at v1", "Refresh running".
 */
export function versionState(r: ResearchRow, keyOf: (p: ResearchProjectTag) => string = (p) => p.key ?? p.name): VersionState {
	if (r.refreshing) return { label: "Refresh running", icon: "loader-circle", tone: "neutral" };
	const pinned = (r.sharedWith ?? []).filter((s) => s.versionMode === "pinned");
	const behind = pinned.find((s) => (s.pinnedVersion ?? r.version) < r.version);
	if (behind) return { label: `${keyOf(behind.project)} on v${behind.pinnedVersion}, v${r.version} out`, icon: "refresh-cw", tone: "accent" };
	if (pinned[0]) return { label: `${keyOf(pinned[0].project)} pinned at v${pinned[0].pinnedVersion ?? r.version}`, icon: "pin", tone: "neutral" };
	return { label: "All on latest", icon: "check", tone: "ok" };
}

/** Where a research doc opens from a scope: its own project's docs, its home project's, or `?home=` for the org library's. */
export function researchHref(r: Pick<Research, "docId" | "homeProjectId">, at: { org: string; scope: string; projectId: string | null; keyOf: (projectId: string) => string | null }): string {
	const doc = encodeURIComponent(r.docId);
	if (at.projectId && r.homeProjectId === at.projectId) return `/${at.org}/${at.scope}/docs/${doc}`;
	const key = at.keyOf(r.homeProjectId);
	if (key) return `/${at.org}/${key}/docs/${doc}`;
	return `/${at.org}/${at.scope}/docs/${doc}?home=${encodeURIComponent(r.homeProjectId)}`;
}

/** The org's research library project as a project of the Docs app: hidden from project lists, so not in them. */
export function libraryProject(id: string, orgId: string, orgName: string): Project {
	return { id, orgId, slug: "research", name: `${orgName} research`, key: null, colour: "grey", itemSeq: 0, migrationState: "live", createdAt: "" };
}

// ── The layered sections of a research doc ──

export type ReadDepth = "overview" | "details" | "deep";
export const READ_DEPTHS: readonly ReadDepth[] = ["overview", "details", "deep"];
export const READ_DEPTH_LABEL: Record<ReadDepth, string> = { overview: "Overview", details: "Details", deep: "In depth" };
/** The layer badge a section shows. */
export const SECTION_BADGE: Record<ReadDepth, ResearchLayer> = { overview: "foundation", details: "topic", deep: "deep" };

export interface ResearchSection {
	depth: ReadDepth;
	/** The `##` heading's text; "" for text before the first heading. */
	heading: string;
	/** The section's Markdown, without its heading. */
	body: string;
}

const MARKERS: [RegExp, ReadDepth][] = [
	[/^overview\b/i, "overview"],
	[/^details?\b/i, "details"],
	[/^(in depth|in-depth|deep dive|deep)\b/i, "deep"],
];
const SOURCES = /^(sources|references)\s*$/i;

/**
 * A research doc's Markdown in its layers (design.md "Markdown shape"): a `## Overview`, `## Details` or
 * `## In depth` heading opens that layer, and the `##` sections after it stay in it until the next marker. Text
 * before the first heading is the overview. `## Sources` is dropped: the sources list comes from the API's rows.
 * Fenced code is never read as a heading.
 */
export function layerSections(markdown: string): ResearchSection[] {
	const out: ResearchSection[] = [];
	let current: ResearchSection = { depth: "overview", heading: "", body: "" };
	let fence: string | null = null;
	let dropping = false;
	const push = () => {
		if (!dropping && (current.heading || current.body.trim())) out.push({ ...current, body: current.body.trim() });
	};
	for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
		const f = /^\s*(```+|~~~+)/.exec(line);
		if (f) fence = fence === null ? f[1]! : line.trim().startsWith(fence) ? null : fence;
		const h = fence === null && !f ? /^##\s+(.+?)\s*#*\s*$/.exec(line) : null;
		if (h) {
			push();
			const heading = h[1]!.trim();
			const marker = MARKERS.find(([re]) => re.test(heading));
			dropping = SOURCES.test(heading);
			current = { depth: marker ? marker[1] : current.depth, heading, body: "" };
			continue;
		}
		current.body += `${line}\n`;
	}
	push();
	return out;
}

/** The sections a depth shows: each layer adds detail, so Details is Overview and Details. */
export function sectionsAt(sections: readonly ResearchSection[], depth: ReadDepth): ResearchSection[] {
	const max = READ_DEPTHS.indexOf(depth);
	return sections.filter((s) => READ_DEPTHS.indexOf(s.depth) <= max);
}

/** A citation and the space before it, so the number sits on the word it backs. */
const CITE = /[ \t]?\[\^?(\d{1,3}(?:\s*,\s*\^?\d{1,3})*)\]/g;

/**
 * Numbered citations in rendered HTML (`[1]`, `[^2]`, `[1, 2]`) as superscript links to the sources list, outside
 * code. Only numbers that name a source become links. The HTML is markdown-it's with raw HTML off.
 */
export function citeHtml(html: string, sources: number, anchor = "src"): string {
	return html
		.split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>)/)
		.map((part, i) =>
			i % 2 === 1
				? part
				: part.replace(CITE, (whole, list: string) => {
						const ns = list.split(",").map((n) => Number(n.replace("^", "").trim()));
						if (ns.some((n) => n < 1 || n > sources)) return whole;
						return `<sup class="cite">${ns.map((n) => `<a href="#${anchor}-${n}">${n}</a>`).join(",")}</sup>`;
					}),
		)
		.join("");
}

/** The depth of a request in the Research a topic dialog: its badge, what it gives, and how long it takes. */
export const REQUEST_DEPTHS: { value: ReadDepth; layer: ResearchLayer; label: string; text: string; time: string }[] = [
	{ value: "overview", layer: "foundation", label: "Overview", text: "What it is and why it matters.", time: "About 5 minutes." },
	{ value: "details", layer: "topic", label: "Topic", text: "Compares techniques for our engine.", time: "About 20 minutes." },
	{ value: "deep", layer: "deep", label: "Deep dive", text: "Papers, measurements and a test run.", time: "About 1 hour." },
];

/** The kinds of source a request may use. */
export const REQUEST_SOURCES = ["Web", "Papers and talks", "Our repos", "Profiling runs"] as const;

/** The filters of a library page, from its address. */
export interface LibraryFilter {
	layer?: ResearchLayer | null;
	category?: string | null;
	via?: "own" | "shared" | "org" | null;
	q?: string;
	stale?: boolean;
}

/** The rows a library page shows under its filters. */
export function shownRows<T extends ResearchRow>(rows: readonly T[], f: LibraryFilter): T[] {
	const q = (f.q ?? "").trim().toLowerCase();
	return rows.filter(
		(r) =>
			(!f.layer || r.layer === f.layer) &&
			inCategory(r.category, f.category ?? null) &&
			(!f.via || (r.via ?? (r.scope === "org" ? "org" : "own")) === f.via) &&
			(!f.stale || r.stale) &&
			(!q || [r.title, r.summary ?? "", r.category, ...r.tags].some((t) => t.toLowerCase().includes(q))),
	);
}

/** The scope switch of a library page and the list query each asks. */
export type ScopeMode = "withShared" | "mine" | "all";
export const SCOPE_QUERY: Record<ScopeMode, "mine" | "all" | undefined> = { withShared: undefined, mine: "mine", all: "all" };

/** A category's colour (1–9 of Pane's labels), the same for every doc under its top category. */
export function categoryHue(category: string): number {
	const top = topOf(category).toLowerCase();
	let h = 0;
	for (const ch of top) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
	return (h % 9) + 1;
}
