/**
 * The cross-project views' systems on the API (W21, W23, W24). The Items app's pages hand these to `AllItemsState`,
 * `CyclesState`, `ImportState` and `ItemsNavCardState`; components never import them.
 */
import type { CycleList, ItemList, ItemQuery, ItemsImport, ItemsImportResult } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { AllItemsDeps } from "./all-items.svelte.ts";
import type { CyclesDeps } from "./cycles.svelte.ts";
import type { ImportDeps } from "./import.svelte.ts";
import type { NavCardDeps } from "./nav-card.svelte.ts";

const storage = () => (typeof localStorage === "undefined" ? null : localStorage);
type Query = Record<string, string | number | undefined>;

const orgItems = async (org: string, query: ItemQuery): Promise<ItemList> => (await unwrap(api.GET("/v1/orgs/{org}/items", { params: { path: { org }, query: query as Query } }))) as ItemList;
const projectItems = async (project: string, query: ItemQuery): Promise<ItemList> => (await unwrap(api.GET("/v1/projects/{project}/items", { params: { path: { project }, query: query as Query } }))) as ItemList;

export const httpAllItems = (): AllItemsDeps => ({ list: orgItems, storage: storage() });

export const httpCycles = (): CyclesDeps => ({
	cycles: async (project) => (await unwrap(api.GET("/v1/workspaces/{ws}/cycles", { params: { path: { ws: project } } }))) as CycleList,
	items: projectItems,
});

export const httpImport = (notify?: ImportDeps["notify"]): ImportDeps => ({
	importItems: async (project, body: ItemsImport) => (await unwrap(api.POST("/v1/projects/{project}/items/import", { params: { path: { project } }, body }))) as ItemsImportResult,
	notify,
});

/** The card reads the open project's items, or the org's for the `all` scope. */
export const httpNavCard = (scope: () => { org: string; project: string | null }): NavCardDeps => ({
	list: (query) => {
		const { org, project } = scope();
		return project ? projectItems(project, query) : orgItems(org, query);
	},
});
