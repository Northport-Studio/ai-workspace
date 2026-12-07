import { z } from "zod";

/** An entity the entity search found (`GET /entities/search`): any entity with a `Title`, whatever its kind. */
export const SearchResult = z
	.object({
		/** The entity's key: `doc:doc_…`, `task:tsk_…`, `file:uploads/…`. */
		ref: z.string(),
		/** Its kind: a built-in one, a store kind or a mod's (`jira.issue`). */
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
