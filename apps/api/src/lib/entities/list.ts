import type { Db } from "../../db/client.ts";
import { entityAdapter, entityAdapters, type EntityAdapter } from "./adapters.ts";
import { listStoreEntities, type ListInput } from "./store.ts";

type Viewer = Parameters<typeof listStoreEntities>[2];

/**
 * Entities of a workspace as everyone reads them, newest first: the store's, and the rows of the kinds an adapter
 * shows (tasks, projects, agents…) with any the store holds of those kinds too. The entities route and a mod's
 * `query` step both list this way, so a step sees what a view of the same mod sees. Up to `input.limit` of each source.
 */
export async function listEntities(db: Db, input: ListInput, viewer: Viewer) {
	const fits = (a: EntityAdapter) => (input.has ?? []).every((type) => a.provides.includes(type)) && (input.where ?? []).every((w) => a.provides.includes(w.type)) && (!input.place || a.provides.includes("UsedIn"));
	const own = input.kind ? entityAdapter(input.kind) : undefined;
	const sources = input.kind ? [...(own && fits(own) ? [own] : []), undefined] : [undefined, ...entityAdapters().filter(fits)];
	const pages = await Promise.all(sources.map((adapter) => (adapter ? adapter.list(db, input, viewer) : listStoreEntities(db, input, viewer))));
	return pages.flat().sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}
