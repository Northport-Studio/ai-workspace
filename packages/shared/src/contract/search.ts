import { z } from "zod";

/** The kinds search knows, and the groups its filters show. */
export const SearchKind = z.enum(["doc", "task", "cycle", "cycle-goal", "conversation-message", "comment", "project", "file", "calendar-entry", "pr", "conversation", "monitor"]).meta({ id: "SearchKind" });
export type SearchKind = z.infer<typeof SearchKind>;

/** The filters of Search and Files, each a set of kinds. Files is Search with the "Files" kinds selected. */
export const SEARCH_FILTERS: { id: string; label: string; kinds: SearchKind[] }[] = [
	{ id: "docs", label: "Docs", kinds: ["doc"] },
	{ id: "plan", label: "Plan", kinds: ["task", "cycle", "cycle-goal"] },
	{ id: "messages", label: "Messages", kinds: ["conversation", "conversation-message", "comment"] },
	{ id: "projects", label: "Projects", kinds: ["project", "pr"] },
	{ id: "files", label: "Files", kinds: ["file"] },
	{ id: "calendar", label: "Calendar", kinds: ["calendar-entry"] },
	{ id: "monitors", label: "Monitors", kinds: ["monitor"] },
];

export const SearchResult = z
	.object({
		/** The thing's entity key: `doc:doc_…`, `task:tsk_…`, `file:uploads/…`. */
		ref: z.string(),
		kind: z.string(),
		title: z.string(),
		/** The words around the match, the match between `«` and `»`. */
		snippet: z.string().nullable(),
		updatedAt: z.string(),
		by: z.string().nullable(),
		/** How many links it has (Files rows show it). */
		links: z.number().int(),
	})
	.meta({ id: "SearchResult" });
export type SearchResult = z.infer<typeof SearchResult>;

export const SearchResults = z.object({ results: z.array(SearchResult), cursor: z.string().nullable() }).meta({ id: "SearchResults" });
export type SearchResults = z.infer<typeof SearchResults>;
