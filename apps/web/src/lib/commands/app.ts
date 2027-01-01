/**
 * The app's palette, wired to the API and the router: `palette` is the one `CommandsRoot.svelte` draws and every
 * part of the page adds to (`palette.addSource`).
 */
import { goto } from "$app/navigation";
import { api, unwrap } from "#lib/api.ts";
import { objects } from "#lib/shell/chip/resolve.svelte.ts";
import { GlobalPalette } from "./palette.svelte.ts";
import { commands } from "./registry.svelte.ts";

export const palette = new GlobalPalette({
	registry: commands,
	search: async (org, q, { kinds, project, limit }) => (await unwrap(api.GET("/v1/orgs/{org}/search", { params: { path: { org }, query: { q, kinds, project, limit } } }))).results,
	projects: async (org) => (await unwrap(api.GET("/v1/orgs/{org}/projects", { params: { path: { org } } }))).projects,
	goto: (href, { newTab }) => {
		if (newTab) window.open(href, "_blank", "noopener");
		else void goto(href);
	},
	storage: typeof localStorage === "undefined" ? null : localStorage,
	onHits: (org, hits) => objects.prime(org, hits),
});
