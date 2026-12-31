/**
 * The cross-project views' systems on the API (W21, W23, W24). The Items app's pages hand these to `AllItemsState`,
 * `CyclesState`, `ImportState` and `ItemsNavCardState`; components never import them.
 */
import { PROJECT_COLOURS, type CycleList, type ItemList, type ItemQuery, type ItemsImport, type ItemsImportResult } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { AllItemsDeps, AllItemsDirectory } from "./all-items.svelte.ts";
import type { CyclesDeps } from "./cycles.svelte.ts";
import type { ImportDeps } from "./import.svelte.ts";
import type { NavCardDeps } from "./nav-card.svelte.ts";

const storage = () => (typeof localStorage === "undefined" ? null : localStorage);
type Query = Record<string, string | number | undefined>;

const orgItems = async (org: string, query: ItemQuery): Promise<ItemList> => (await unwrap(api.GET("/v1/orgs/{org}/items", { params: { path: { org }, query: query as Query } }))) as ItemList;
const projectItems = async (project: string, query: ItemQuery): Promise<ItemList> => (await unwrap(api.GET("/v1/projects/{project}/items", { params: { path: { project }, query: query as Query } }))) as ItemList;

const hue = (colour: string | null | undefined): number | null => {
	const at = (PROJECT_COLOURS as readonly string[]).indexOf(colour ?? "");
	// Pane has 8 project hues; grey (the 9th colour) draws none.
	return at < 0 || at > 7 ? null : at + 1;
};

const directory = async (org: string): Promise<AllItemsDirectory> => {
	const path = { org };
	const or = <T>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
	const [projects, members, agents] = await Promise.all([
		or(unwrap(api.GET("/v1/orgs/{org}/projects", { params: { path } })).then((r) => r.projects.map((p) => ({ id: p.id, key: p.key, name: p.name, hue: hue(p.colour) }))), []),
		or(unwrap(api.GET("/v1/orgs/{org}/members", { params: { path } })).then((r) => r.members.map((m) => ({ id: m.userId, name: m.name }))), []),
		or(unwrap(api.GET("/v1/orgs/{org}/home", { params: { path } })).then((r) => r.agents.map((a) => ({ id: a.id, name: a.name, provider: a.provider }))), []),
	]);
	return { projects, members, agents };
};

export const httpAllItems = (): AllItemsDeps => ({ list: orgItems, storage: storage(), directory });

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
