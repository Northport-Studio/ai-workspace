/**
 * What the research screens draw, worked out from the rows (pure): the Research page's groups and what is being
 * researched, the Docs column's Research section, and a doc's neighbours and Research tab. The layout, the pages and the
 * catalog stories call these.
 */
import type { OrgResearch, ResearchAsked, ResearchDetail } from "@yard/shared/contract";
import type { StatusTone } from "@yard/shared/ui";
import type { ResearchAsideView } from "./ResearchAside.svelte";
import type { ResearchSide, ResearchSideCategory } from "./ResearchSideSection.svelte";
import { agoText, categoryPath, categoryTree, CONFIDENCE_LABEL, freshness, partsOf, projectTag, refreshText, scopeChip, type CategoryNode, type ResearchRow, type ScopeChip, type Viewer } from "./research.ts";

// ── The Research page ──

export interface ResearchRowView {
	id: string;
	title: string;
	summary: string | null;
	/** "Shadows · 11 sources · Updated 4 days ago". */
	detail: string;
	/** "Due for a check", once its keep-fresh time is past. */
	due: string | null;
	href: string;
	chip: ScopeChip | null;
}

export interface ResearchGroup {
	/** The topic: the category's first part, or its next one inside a chosen category. */
	name: string;
	rows: ResearchRowView[];
}

export interface GroupContext {
	viewer: Viewer;
	href: (r: ResearchRow) => string;
	/** The category shown: its rows are grouped by what is under it. */
	category?: string | null;
	now?: number;
}

/** The rows by topic, topics and titles in order; in a chosen category, by the topic under it (its own rows first). */
export function researchGroups(rows: readonly ResearchRow[], c: GroupContext): ResearchGroup[] {
	const at = c.category ? partsOf(c.category) : [];
	const own = at.at(-1) ?? "";
	const by = new Map<string, ResearchRowView[]>();
	for (const r of [...rows].sort((a, b) => a.title.localeCompare(b.title))) {
		const under = partsOf(r.category).slice(at.length);
		const name = under[0] ?? own;
		const below = under.slice(1).join(" / ");
		const sources = r.sourceCount ?? 0;
		const detail = [below, sources ? `${sources} ${sources === 1 ? "source" : "sources"}` : "", `Updated ${agoText(r.updatedAt, c.now)}`].filter(Boolean).join(" · ");
		by.set(name, [...(by.get(name) ?? []), { id: r.id, title: r.title, summary: r.summary, detail, due: r.stale ? "Due for a check" : null, href: c.href(r), chip: scopeChip(r, c.viewer) }]);
	}
	return [...by].map(([name, list]) => ({ name, rows: list })).sort((a, b) => Number(b.name === own) - Number(a.name === own) || a.name.localeCompare(b.name));
}

export interface AskedView {
	key: string;
	chatId: string;
	topic: string;
	/** What the agent is doing, or what happened, with who asked when it was somebody else. */
	detail: string;
	label: string;
	tone: StatusTone;
	working: boolean;
	/** Still going, or waiting for an answer. */
	open: boolean;
	/** Its chat; absent for the moment it takes to start. */
	href?: string;
}

const ASKED: Record<ResearchAsked["status"], { label: string; tone: StatusTone; detail: string }> = {
	working: { label: "Researching", tone: "info", detail: "An agent is working on it" },
	asks: { label: "Has a question", tone: "warn", detail: "The agent waits for an answer in the chat" },
	failed: { label: "Stopped", tone: "danger", detail: "It ended with an error. The chat says why" },
	done: { label: "Answered", tone: "ok", detail: "The answer is in the chat" },
};

export function askedViews(asked: readonly ResearchAsked[], c: { meId: string | null; href: (chatId: string) => string; /** The page of the doc it filed. */ docHref?: (r: { docId: string; homeProjectId: string }) => string; projectName?: (id: string) => string | null }): AskedView[] {
	return asked.map((a) => {
		const word = ASKED[a.status];
		const who = a.by && a.by.id !== c.meId ? `Asked by ${a.by.name}` : "";
		const starting = !a.chatId;
		const filed = a.status === "done" && a.made && c.docHref ? { text: a.made.title === a.topic ? "Filed below" : `Filed as “${a.made.title}”`, href: c.docHref({ docId: a.made.docId, homeProjectId: a.projectId }) } : null;
		return {
			key: a.chatId || `new:${a.topic}`,
			chatId: a.chatId,
			topic: a.topic,
			detail: [starting ? "Starting an agent" : (filed?.text ?? a.step) || word.detail, c.projectName?.(a.projectId) ?? "", who].filter(Boolean).join(" · "),
			label: starting ? "Starting" : filed ? "Filed" : word.label,
			tone: word.tone,
			working: a.status === "working",
			open: a.status === "working" || a.status === "asks",
			...(starting ? {} : { href: filed?.href ?? c.href(a.chatId) }),
		};
	});
}

/** The org page's rows: org research, what projects share, and what the person's projects keep, each once. */
export function orgRows(data: OrgResearch | null): ResearchRow[] {
	if (!data) return [];
	const seen = new Set<string>();
	return [...data.org, ...data.shared, ...data.own].filter((r) => !seen.has(r.id) && !!seen.add(r.id));
}

// ── The Docs column ──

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
			docs: isOpen ? rows.filter((r) => categoryPath(r.category) === n.path).map((r) => ({ key: r.docId, title: r.title, href: docHref(r) })) : [],
		};
	});
}

export interface SideInput {
	rows: readonly ResearchRow[];
	/** The research page with a query. */
	pageHref: (query: string) => string;
	docHref: (r: ResearchRow) => string;
	/** The research page itself, a category (`cat:<path>`) or a doc (`doc:<docId>`). */
	active: string | null;
	/** The category open in the tree (the open doc's, or the page's). */
	openCategory: string | null;
}

/** The Research part of the Docs column: the page, and under it the topics with the docs of the one that is open. */
export function researchSide(i: SideInput): ResearchSide {
	const counts: Record<string, number> = {};
	for (const r of i.rows) counts[categoryPath(r.category)] = (counts[categoryPath(r.category)] ?? 0) + 1;
	return { total: i.rows.length, href: i.pageHref(""), active: i.active, categories: sideTree(categoryTree(counts), i.openCategory, i.rows, (p) => i.pageHref(`?category=${encodeURIComponent(p)}`), i.docHref) };
}

// ── A doc ──

export interface NeighbourView {
	id: string;
	title: string;
	summary: string | null;
	href: string;
}

/** The research its text links to or that links to it, and what else is near: the same topic or a shared tag. */
export function neighbours(d: ResearchDetail, href: (r: Pick<ResearchRow, "docId" | "homeProjectId">) => string): { linked: NeighbourView[]; near: NeighbourView[] } {
	const view = (r: ResearchDetail["related"][number]): NeighbourView => ({ id: r.id, title: r.title, summary: r.summary, href: href(r) });
	return { linked: d.related.filter((r) => r.linked).map(view), near: d.related.filter((r) => !r.linked).map(view) };
}

export interface AsideContext {
	orgName: string;
	/** A person's or agent's name by id. */
	nameOf: (id: string | null) => string | null;
	/** Where an example opens. */
	exampleHref: (id: string) => string;
	/** Where an item or file it informed opens. */
	objectHref?: (objectId: string) => string | undefined;
	now?: number;
}

/** The Research tab of a research doc. */
export function asideView(d: ResearchDetail, c: AsideContext): ResearchAsideView {
	const pinned = d.shares.filter((s) => s.versionMode === "pinned");
	const usedIn = (u: ResearchDetail["recentUses"][number]) => (u.objectTitle ? ` for ${u.objectTitle}` : u.runId ? " in a run" : "");
	return {
		confidence: d.confidence ? CONFIDENCE_LABEL[d.confidence] : null,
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
			text: `${projectTag(u.project)} read v${u.version}${usedIn(u)}`,
			when: agoText(u.at, c.now).replace(/^./, (ch) => ch.toUpperCase()),
		})),
		informed: d.recentUses
			.filter((u) => u.objectId && u.objectTitle)
			.filter((u, i, all) => all.findIndex((x) => x.objectId === u.objectId) === i)
			.map((u) => ({ id: u.objectId!, label: u.objectTitle!, href: c.objectHref?.(u.objectId!) })),
	};
}

/** "Updated 4 days ago by Claude, reviewed by Mira Okafor". */
export function bylineOf(d: Pick<ResearchDetail, "updatedAt" | "madeBy" | "reviewerId">, nameOf: (id: string | null) => string | null, now = Date.now()): string {
	const by = nameOf(d.madeBy);
	const reviewer = nameOf(d.reviewerId);
	return `Updated ${agoText(d.updatedAt, now)}${by ? ` by ${by}` : ""}${reviewer ? `, reviewed by ${reviewer}` : ""}`;
}
