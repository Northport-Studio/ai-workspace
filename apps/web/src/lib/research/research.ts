/**
 * The research library's pure helpers (wave 17, `.yard/sources/research/design.md`): how fresh a doc is, the chip that
 * says where it comes from, the category tree the sidebar folds, where a doc opens, and the numbered citations of its
 * text.
 */
import { isResearchStale, type Research, type ResearchProjectTag } from "@yard/shared/contract";
import type { Project } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui/icons.ts";

/** A row of a list as the web reads it. */
export type ResearchRow = Research;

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
	orgName: string;
}

/**
 * Where a row comes from, when that is not simply "here": "Northport" (org research), "From Driftwood" (shared with
 * this project), "Shared · 2 projects" / "Shared · Tidepool" (this project's, shared out). In the org's view, the
 * project it is from. Research a project keeps to itself says nothing there.
 */
export function scopeChip(r: ResearchRow, viewer: Viewer): ScopeChip | null {
	if (r.scope === "org") return { label: viewer.orgName, icon: "building-2", tone: "org" };
	const maker = r.madeIn?.name ?? "another project";
	if (!viewer.projectId) return { label: maker, icon: "folder", tone: "neutral" };
	if (r.homeProjectId !== viewer.projectId || r.via === "shared") return { label: `From ${maker}`, icon: "link", tone: "neutral" };
	if (r.scope !== "projects") return null;
	const shares = r.sharedWith ?? [];
	const label = shares.length === 1 ? `Shared · ${shares[0]!.project.name}` : shares.length > 1 ? `Shared · ${shares.length} projects` : "Shared";
	return { label, icon: "share-2", tone: "neutral" };
}

/** Confidence in words. */
export const CONFIDENCE_LABEL: Record<"low" | "medium" | "high", string> = { low: "Low", medium: "Medium", high: "High" };

/** A category's parts, however it was typed: "Rendering / Shadows" is `["Rendering", "Shadows"]`. */
export const partsOf = (category: string): string[] => category.split("/").map((p) => p.trim()).filter(Boolean);
/** A category as the sidebar and the address write it: `Rendering/Shadows`. */
export const categoryPath = (category: string): string => partsOf(category).join("/");

/** The row is in a category or under it. */
export function inCategory(category: string, filter: string | null): boolean {
	if (!filter) return true;
	const path = categoryPath(category);
	return path === filter || path.startsWith(`${filter}/`);
}

export const topOf = (category: string): string => partsOf(category)[0] ?? category;

export interface CategoryNode {
	name: string;
	/** The full slash path. */
	path: string;
	/** Its own docs and those under it. */
	count: number;
	children: CategoryNode[];
}

/** The category tree of `counts.categories` (per full path; a parent's count is summed here), by name. */
export function categoryTree(categories: Readonly<Record<string, number>>): CategoryNode[] {
	const root: CategoryNode = { name: "", path: "", count: 0, children: [] };
	for (const [path, n] of Object.entries(categories)) {
		let at = root;
		const parts = partsOf(path);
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
	const sort = (nodes: CategoryNode[]): CategoryNode[] => nodes.sort((a, b) => a.name.localeCompare(b.name)).map((n) => ({ ...n, children: sort(n.children) }));
	return sort(root.children);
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

// ── A research doc's text ──

const SOURCES = /^##\s+(sources|references|papers and sources)\s*#*\s*$/i;

/**
 * The text without a `## Sources` section of its own: the reader lists the sources from the API's rows. Fenced code is
 * never read as a heading.
 */
export function withoutSources(markdown: string): string {
	const out: string[] = [];
	let fence: string | null = null;
	let dropping = false;
	for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
		const f = /^\s*(```+|~~~+)/.exec(line);
		if (f) fence = fence === null ? f[1]! : line.trim().startsWith(fence) ? null : fence;
		if (fence === null && !f && /^##?\s/.test(line)) dropping = SOURCES.test(line);
		if (!dropping) out.push(line);
	}
	return out.join("\n").trimEnd();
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

/** The rows a search and a category leave. Every word must be somewhere in the title, the summary, the topic or the tags. */
export function shownRows<T extends ResearchRow>(rows: readonly T[], f: { category?: string | null; q?: string }): T[] {
	const words = (f.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
	return rows.filter((r) => {
		if (!inCategory(r.category, f.category ?? null)) return false;
		const text = [r.title, r.summary ?? "", r.category, ...r.tags].join("\n").toLowerCase();
		return words.every((w) => text.includes(w));
	});
}

/** A category's colour (1–9 of Pane's labels), the same for every doc under its top category. */
export function categoryHue(category: string): number {
	const top = topOf(category).toLowerCase();
	let h = 0;
	for (const ch of top) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
	return (h % 9) + 1;
}

/** What people call a project in one word: its key, else its name. */
export const projectTag = (p: ResearchProjectTag): string => p.key ?? p.name;
