import type { Project } from "@yard/shared/contract";
import { foldOf } from "@yard/shared/mod";
import { type Redirect, type RedirectLookups, type RedirectRowId, resolveRedirect } from "@yard/shared/redirects";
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

/** Places outside `places.ts` whose new pages exist: Settings (O1, `/[org]/settings/<section>`). Project Mods are not built yet. */
const BUILT_EXTRA: ReadonlySet<string> = new Set<string>(["settings"]);

export const placeBuilt = (place: string): boolean => placeById(place)?.built ?? BUILT_EXTRA.has(place);

/**
 * Rows whose old page is gone once its mod folded (O59): they apply with the old shell too, since there is no old
 * page to open. Their places (Items, Files, …) are drawn in the new shell whichever shell is on. The rows of a mod's
 * own page share its id, so the fold table (`mod/fold.ts`) names them, not core.
 */
const foldedRow = (row: RedirectRowId): boolean => row === "folded-mod" || (!!foldOf(row) && !KEPT_PAGES.has(row));

/** Folded mods whose old workspace page is still a page of the old shell (it moves with the new shell's app). */
const KEPT_PAGES: ReadonlySet<string> = new Set(["docs", "prototypes", "running", "actions"]);

/** Whether an address is a folded mod's old page: `/[org]/w/<ws>/<mod>…`, `…/mods/<mod>…` or `/[org]/<KEY>/mods/<mod>`. */
export function maybeFolded(org: string, url: Pick<URL, "pathname">): boolean {
	const [first, second, third, fourth] = url.pathname.split("/").filter(Boolean).slice(1);
	if (first === "w" && second) return !!third && ((!!foldOf(third) && !KEPT_PAGES.has(third)) || (third === "mods" && !!fourth && !!foldOf(fourth)));
	return !!first && second === "mods" && !!third && !!foldOf(third);
}

export interface LegacyOptions {
	/** The new shell is on. */
	enabled: boolean;
	/** Which places' pages exist; `placeBuilt` by default. */
	built?: (place: string) => boolean;
}

/** Where an old address goes, when its row applies; else null and the old page opens. */
export async function legacyRedirect(org: string, url: Pick<URL, "pathname" | "search">, lookups: RedirectLookups, options: LegacyOptions): Promise<Redirect | null> {
	if (!options.enabled && !maybeFolded(org, url)) return null;
	const found = await resolveRedirect(org, url.pathname, url.search, lookups);
	if (!found) return null;
	if (!options.enabled && !foldedRow(found.row)) return null;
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
