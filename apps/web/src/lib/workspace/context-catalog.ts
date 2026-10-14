/**
 * What the "Context for this work" selector offers: every doc, prototype, project, piece of research,
 * repository, file and pinned block of the workspace as one flat list of `WorkRef`s, grouped by category and
 * filtered by a search text. Pure: the selector gathers the rows from the session, this sorts and filters them.
 */
import type { IconName, WorkRef } from "@yard/shared/ui";

/** The same key as `refKey` of the UI package, kept here so this module loads without Svelte. */
const refKey = (ref: Pick<WorkRef, "kind" | "id">): string => `${ref.kind}:${ref.id}`;

export type CatalogCategory = "docs" | "prototypes" | "projects" | "research" | "repositories" | "blocks" | "files";

export const CATEGORIES: { id: CatalogCategory; label: string; icon: IconName; empty: string }[] = [
	{ id: "docs", label: "Docs", icon: "file-text", empty: "No docs yet." },
	{ id: "prototypes", label: "Prototypes", icon: "square-dashed", empty: "No prototypes yet." },
	{ id: "projects", label: "Projects", icon: "folder", empty: "No projects yet." },
	{ id: "research", label: "Research", icon: "search", empty: "No research yet." },
	{ id: "repositories", label: "Repositories", icon: "branch", empty: "No repositories on this workspace yet." },
	{ id: "blocks", label: "Pinned blocks", icon: "pin", empty: "Nothing is pinned." },
	{ id: "files", label: "Files", icon: "file", empty: "No files found." },
];

export interface CatalogItem {
	category: CatalogCategory;
	ref: WorkRef;
	/** A few words under the title: the board it is on, the repository it is in. */
	where?: string;
	/** What it is, when the category holds several kinds (a pinned block's type). */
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
		case "research":
			return "research";
		case "repo":
			return "repositories";
		case "file":
			return "files";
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
export function withChosen(items: CatalogItem[], chosen: WorkRef[]): CatalogItem[] {
	const keys = new Set(items.map((item) => refKey(item.ref)));
	const extra = chosen.filter((ref) => !keys.has(refKey(ref))).map((ref): CatalogItem => ({ category: categoryOf(ref), ref }));
	return [...items, ...extra];
}
