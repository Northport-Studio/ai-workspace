/**
 * What the service worker (`src/service-worker/index.ts`, O54) does with a request: it keeps the static shell only,
 * so an installed Yard opens with no network and says it is offline, instead of the browser's error page.
 *
 * - Never data: nothing from the API (`/v1/…`, `/api/…`, another origin), no socket, nothing but GET.
 * - The build's hashed files (`/_app/immutable/…`) never change: from the cache first.
 * - The shell's own files (theme, config, the manifest, icons, fonts) and pages: from the network first, the cache
 *   when there is none; a page nobody kept falls back to the app's one page (`/200.html`, the SPA fallback).
 *
 * Plain functions with no DOM or worker types, so the worker and the unit test both import it.
 */

/** The request, as much of it as the choice needs. */
export interface OfflineRequest {
	url: string;
	method: string;
	/** `navigate` for a page load. */
	mode?: string;
	/** A `Range` header: media, which the cache does not answer in parts. */
	range?: boolean;
}

/** `immutable`: cache first. `asset`: network first, then the cache. `page`: network first, then the page or the shell. */
export type OfflineStrategy = "immutable" | "asset" | "page";

/** The page every app address is drawn from when there is no network: adapter-static's SPA fallback. */
export const SHELL_PAGE = "/200.html";

/** Paths that are data or live: never answered from the cache, never stored. */
const NEVER = [/^\/v1(\/|$)/, /\/v1\//, /^\/api(\/|$)/, /^\/ws(\/|$)/, /^\/_app\/version\.json$/, /^\/view-frame\.html$/];

/** The static files the shell needs to draw itself (the rest of `static/` is the site's: marketing shots, sitemap). */
const SHELL_FILE = /^\/(theme\.js|install\.js|config\.js|manifest\.webmanifest|favicon\.svg|favicon-32\.png|apple-touch-icon\.png|icon-(192|512)\.png|fonts\/[^/]+\.woff2)$/;

/** A path the worker must leave alone, whatever else holds. */
export function isData(pathname: string): boolean {
	return NEVER.some((re) => re.test(pathname));
}

/** What to do with `request` from a page at `origin`; null: let the browser fetch it as if there were no worker. */
export function strategyFor(request: OfflineRequest, origin: string, immutable: ReadonlySet<string>): OfflineStrategy | null {
	if (request.method !== "GET" || request.range) return null;
	let url: URL;
	try {
		url = new URL(request.url);
	} catch {
		return null;
	}
	if (url.origin !== origin || (url.protocol !== "https:" && url.protocol !== "http:")) return null;
	if (isData(url.pathname)) return null;
	if (immutable.has(url.pathname)) return "immutable";
	if (request.mode === "navigate") return "page";
	if (SHELL_FILE.test(url.pathname)) return "asset";
	return null;
}

/**
 * What the worker stores when it installs: the shell's static files and the shell page. The build's hashed files are
 * kept as the app loads them (all of them up front would be every editor and viewer the app may ever open).
 */
export function precacheList(assets: readonly string[]): string[] {
	const list = [...assets.filter((p) => SHELL_FILE.test(p)), SHELL_PAGE];
	return [...new Set(list)].filter((p) => !isData(p));
}

/** The cache this build keeps; another build's are deleted when its worker takes over. */
export function cacheName(version: string): string {
	return `yard-shell-${version}`;
}

/** Whether a response may be kept: a whole, plain answer from this origin. */
export function keepable(response: { ok: boolean; status: number; type: string }): boolean {
	return response.ok && response.status === 200 && (response.type === "basic" || response.type === "default");
}
