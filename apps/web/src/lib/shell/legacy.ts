import type { Project } from "@yard/shared/contract";
import { type Redirect, type RedirectLookups, resolveRedirect } from "@yard/shared/redirects";
import { api, unwrap } from "#lib/api.ts";
import { placeById } from "./places.ts";

/**
 * Old addresses to new ones in the browser (plan DM40). The table is `@yard/shared/redirects`; this applies it.
 * The web app is a static SPA with no server hook, so the "308" is the org layout's `load` throwing
 * `redirect(308, …)` (`routes/(app)/[org]/+layout.ts`), which SvelteKit follows as a client-side `goto` with the
 * old entry replaced.
 *
 * A row applies only when
 *   - the new shell is on (`shell=pane`, `frame.svelte.ts`), and
 *   - the place it goes to is built (`places.ts`), so nobody lands on a page that is not there yet.
 * Rows whose place is not a shell place (settings, mods) wait for the app that owns them to list it in `BUILT_EXTRA`.
 */

/** Places outside `places.ts` whose new pages exist. Settings (O) and project Mods are not built yet. */
const BUILT_EXTRA: ReadonlySet<string> = new Set<string>();

export const placeBuilt = (place: string): boolean => placeById(place)?.built ?? BUILT_EXTRA.has(place);

export interface LegacyOptions {
	/** The new shell is on. */
	enabled: boolean;
	/** Which places' pages exist; `placeBuilt` by default. */
	built?: (place: string) => boolean;
}

/** Where an old address goes, when its row applies; else null and the old page opens. */
export async function legacyRedirect(org: string, url: Pick<URL, "pathname" | "search">, lookups: RedirectLookups, options: LegacyOptions): Promise<Redirect | null> {
	if (!options.enabled) return null;
	const found = await resolveRedirect(org, url.pathname, url.search, lookups);
	if (!found) return null;
	if (!(options.built ?? placeBuilt)(found.place)) return null;
	// A row that would send the address to itself (a table mistake) never loops.
	if (found.href === `${url.pathname}${url.search}`) return null;
	return found;
}

/** Whether an address can be an old one at all: the cheap check before any lookup. */
export function maybeLegacy(org: string, url: Pick<URL, "pathname" | "searchParams">): boolean {
	const base = `/${org}`;
	const p = url.pathname;
	if (p.startsWith(`${base}/w/`) || p.startsWith(`${base}/p/`) || p.startsWith(`${base}/i/`) || p === `${base}/runners` || p === `${base}/hosters`) return true;
	for (const key of ["ref", "org-settings", "settings", "connect-repos", "github", "connect", "runner", "runners", "account"]) if (url.searchParams.has(key)) return true;
	return false;
}

/** The lookups from the API: the org's projects (read once per org) and the alias resolver for items. */
export function apiLookups(org: string): RedirectLookups {
	let projects: Promise<Project[]> | null = null;
	const list = () => (projects ??= unwrap(api.GET("/v1/orgs/{org}/projects", { params: { path: { org } } })).then((r) => r.projects, () => []));
	const bySlug = async (slug: string) => (await list()).find((p) => p.slug === slug) ?? null;
	const resolve = async (kind: "container_slug" | "task_id", value: string, project?: string) => {
		try {
			const found = await unwrap(api.GET("/v1/orgs/{org}/resolve", { params: { path: { org }, query: { kind, value, ...(project ? { project } : {}) } } }));
			return found.ref ?? null;
		} catch {
			return null;
		}
	};
	return {
		projectKey: async (slug) => (await bySlug(slug))?.key ?? null,
		itemRef: async (workspace, of) => {
			if ("task" in of) return resolve("task_id", of.task);
			const project = workspace ? await bySlug(workspace) : null;
			return project ? resolve("container_slug", of.container, project.id) : null;
		},
	};
}
