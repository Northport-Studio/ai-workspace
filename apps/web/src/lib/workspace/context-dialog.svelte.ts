/**
 * What the context dialog holds and offers: every doc, prototype, project, piece of research, repository, file and
 * block of the workspace, and every canvas given whole, as one flat list of `WorkRef`s, grouped by category and filtered by a search text; what is
 * chosen so far; and, in the "Blocks" category, the library or canvas looked at and the box a drag draws around
 * several blocks. The lists are gathered from the session by the dialog; this sorts, filters and holds the choice.
 */
import { kindOf } from "@yard/shared/entity";
import type { IconName, WorkRef } from "@yard/shared/ui";
import type { Rect } from "#lib/canvas/geometry.ts";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";

/** The same key as `refKey` of the UI package, kept here so this module loads without the components. */
const refKey = (ref: Pick<WorkRef, "kind" | "id" | "ref">): string => `${ref.kind}:${ref.id}${ref.ref ? `@${ref.ref.type}:${ref.ref.number ?? ref.ref.name}` : ""}`;

/** One key per chosen thing: a block is its id whether it was picked as a block or as a prototype. */
export const choiceKey = (ref: Pick<WorkRef, "kind" | "id" | "ref">): string => (ref.kind === "block" || ref.kind === "prototype" ? ref.id : refKey(ref));

export type CatalogCategory = "docs" | "prototypes" | "projects" | "research" | "repositories" | "blocks" | "files" | "feedback" | "links";

/** Listed only where the dialog is asked for them (`more`): a ticket's context takes them, a project's does not. */
export const MORE_CATEGORIES: readonly CatalogCategory[] = ["feedback", "links"];

/** The kind each category lists: its label and icon are the kind's own, from the registry. */
const CATEGORY_KIND: Record<CatalogCategory, Parameters<typeof kindOf>[0]> = { docs: "doc", prototypes: "prototype", projects: "project", research: "research", repositories: "repo", blocks: "block", files: "file", feedback: "feedback", links: "url" };
const CATEGORY_TEXT: Record<CatalogCategory, { label?: string; icon?: IconName; empty: string }> = {
	docs: { label: "Docs", empty: "No docs yet." },
	prototypes: { label: "Prototypes", empty: "No prototypes yet." },
	projects: { label: "Projects", empty: "No projects yet." },
	research: { label: "Research projects", empty: "No research projects yet." },
	repositories: { label: "Repositories", empty: "No repositories on this workspace yet." },
	blocks: { label: "Blocks", icon: "layers", empty: "No blocks on a canvas yet." },
	files: { label: "Files", empty: "No files found." },
	feedback: { label: "Feedback", empty: "No open feedback." },
	links: { label: "Links", icon: "link", empty: "Paste a link in the search to add it." },
};

/** A pasted address, as the row that adds it: `https://…` only, trimmed. */
export function linkItem(query: string): CatalogItem | null {
	const text = query.trim();
	if (!/^https?:\/\/\S+$/i.test(text)) return null;
	try {
		const url = new URL(text);
		return { category: "links", ref: { kind: "entity", id: `url:${url.href}`, label: url.host + (url.pathname === "/" ? "" : url.pathname) } };
	} catch {
		return null;
	}
}

export const CATEGORIES: { id: CatalogCategory; label: string; icon: IconName; empty: string }[] = (Object.keys(CATEGORY_KIND) as CatalogCategory[]).map((id) => {
	const kind = kindOf(CATEGORY_KIND[id]);
	const text = CATEGORY_TEXT[id];
	return { id, label: text.label ?? kind?.label ?? id, icon: text.icon ?? ((kind?.icon as IconName | undefined) ?? "file"), empty: text.empty };
});

export interface CatalogItem {
	category: CatalogCategory;
	ref: WorkRef;
	/** A few words under the title: the board it is on, the repository it is in. */
	where?: string;
	/** What it is, when the category holds several kinds (a block's type). */
	kind?: string;
}

/** The category a ref of a chip belongs to, for chips that were added from elsewhere (a sidebar row, a drop). */
export function categoryOf(ref: WorkRef): CatalogCategory {
	switch (ref.kind) {
		case "doc":
			return "docs";
		case "prototype":
			return "prototypes";
		case "project":
			return "projects";
		// A sheet given whole is an investigation's.
		case "canvas":
		case "research":
			return "research";
		case "repo":
			return "repositories";
		case "file":
			return "files";
		// Feedback and links are picked as stored things, by key.
		case "entity":
			return ref.id.startsWith("feedback:") ? "feedback" : ref.id.startsWith("url:") ? "links" : "blocks";
		default:
			return "blocks";
	}
}

/** Items whose title, place or kind contains every word of `query`. */
export function filterItems(items: CatalogItem[], query: string): CatalogItem[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (words.length === 0) return items;
	return items.filter((item) => {
		const hay = `${item.ref.label} ${item.where ?? ""} ${item.kind ?? ""} ${item.ref.path ?? ""}`.toLowerCase();
		return words.every((word) => hay.includes(word));
	});
}

/** How many items each category has, after a filter. */
export function countsOf(items: CatalogItem[]): Record<CatalogCategory, number> {
	const counts = Object.fromEntries(CATEGORIES.map((category) => [category.id, 0])) as Record<CatalogCategory, number>;
	for (const item of items) counts[item.category]++;
	return counts;
}

/** The items plus the chips already in the context that the catalog does not list (so nothing chosen is hidden). */
function withChosenRows(items: CatalogItem[], chosen: WorkRef[]): CatalogItem[] {
	const keys = new Set(items.map((item) => choiceKey(item.ref)));
	const extra = chosen.filter((ref) => !keys.has(choiceKey(ref))).map((ref): CatalogItem => ({ category: categoryOf(ref), ref }));
	return [...items, ...extra];
}

/** A thing listed by two sources (a canvas that is also an item of Resources) is one row. */
export function withChosen(items: CatalogItem[], chosen: WorkRef[]): CatalogItem[] {
	const seen = new Set<string>();
	return withChosenRows(items, chosen).filter((item) => {
		const key = choiceKey(item.ref);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/** A "whole thing" of the workspace: all of one kind of block at once. */
export type WholeThing = "repositories" | "monitors" | "insights";

export const WHOLE_THINGS: { id: WholeThing; label: string; icon: "book-marked" | "activity" | "table"; types: readonly string[]; empty: string }[] = [
	{ id: "repositories", label: "Repositories", icon: "book-marked", types: ["repo"], empty: "No repository is on a canvas yet." },
	{ id: "monitors", label: "Monitors", icon: "activity", types: ["flow", "cron", "environment"], empty: "No monitor is on a canvas yet." },
	{ id: "insights", label: "Insights", icon: "table", types: ["stat", "insight"], empty: "No stat is on a canvas yet." },
];

/** Where the "Blocks" category looks: a library's items as a list, a canvas as itself, or a whole thing. */
export type BlocksView = { kind: "library"; sheetId: string | null } | { kind: "canvas"; sheetId: string } | { kind: "whole"; id: WholeThing };

/** Pointer travel before a press is a box rather than a click. */
const DRAG_THRESHOLD = 4;

/** What is chosen while the dialog is open, in the order it was chosen, and how the "Blocks" view is being used. */
export class ContextChoice {
	chosen = $state.raw<WorkRef[]>([]);
	view = $state.raw<BlocksView>({ kind: "whole", id: "repositories" });
	/** The box being dragged, in the board area's own coordinates. */
	box = $state.raw<Rect | null>(null);
	/** A drag just ended: the click that follows it picks nothing. */
	dragged = false;
	#press: { id: number; x: number; y: number } | null = null;

	/** The library or canvas looked at: its live document, read-only (`openCanvas`). */
	canvas = $state.raw<CanvasState | null>(null);

	constructor(initial: WorkRef[]) {
		this.chosen = initial;
	}

	/** Opens the document of the library or canvas looked at (`open`, e.g. `pickerCanvas`), until the returned function is called. */
	openCanvas(open: (sheetId: string | null) => CanvasState | null): (() => void) | undefined {
		const view = this.view;
		if (view.kind === "whole") return;
		const state = open(view.sheetId);
		if (!state) return;
		this.canvas = state;
		return () => {
			state.destroy();
			if (this.canvas === state) this.canvas = null;
		};
	}

	/** Chosen: a ref, or a block by its id. */
	has(ref: Pick<WorkRef, "kind" | "id" | "ref"> | string): boolean {
		const key = typeof ref === "string" ? ref : choiceKey(ref);
		return this.chosen.some((other) => choiceKey(other) === key);
	}

	toggle(ref: WorkRef): void {
		this.chosen = this.has(ref) ? this.chosen.filter((other) => choiceKey(other) !== choiceKey(ref)) : [...this.chosen, ref];
	}

	add(refs: WorkRef[]): void {
		const have = new Set(this.chosen.map(choiceKey));
		this.chosen = [...this.chosen, ...refs.filter((ref) => !have.has(choiceKey(ref)))];
	}

	/** Takes out what these keys name (`choiceKey`: a block's id, else `kind:id`). */
	remove(keys: string[]): void {
		const gone = new Set(keys);
		this.chosen = this.chosen.filter((ref) => !gone.has(choiceKey(ref)));
	}

	/** How many of the chosen blocks are on the tabs given. */
	countOn(sheetIds: (string | null)[]): number {
		const on = new Set(sheetIds);
		return this.chosen.filter((ref) => (ref.kind === "block" || ref.kind === "prototype") && on.has(ref.sheetId ?? null)).length;
	}

	down(event: PointerEvent): void {
		if (event.button !== 0) return;
		const area = (event.currentTarget as HTMLElement).getBoundingClientRect();
		this.#press = { id: event.pointerId, x: event.clientX - area.left, y: event.clientY - area.top };
		this.dragged = false;
	}

	move(event: PointerEvent): void {
		const press = this.#press;
		if (!press || press.id !== event.pointerId) return;
		const area = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const x = event.clientX - area.left;
		const y = event.clientY - area.top;
		if (!this.box && Math.hypot(x - press.x, y - press.y) < DRAG_THRESHOLD) return;
		this.dragged = true;
		this.box = { x: Math.min(x, press.x), y: Math.min(y, press.y), w: Math.abs(x - press.x), h: Math.abs(y - press.y) };
	}

	/** The drag ended: answers the box it drew (null for a plain click). */
	up(): Rect | null {
		const box = this.box;
		this.#press = null;
		this.box = null;
		return box;
	}
}

export const intersects = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
