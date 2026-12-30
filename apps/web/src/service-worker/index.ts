/**
 * The service worker (O54): the static shell only, so Yard installed on a phone opens without a network and says it
 * is offline. It never stores or answers data: what it may touch is `lib/shell/phone/offline.ts` (unit-tested: no
 * `/v1/` URL is ever cached). In development it does nothing (Vite serves every file fresh).
 */
import { dev, version } from "$app/env";
import { assets, immutable } from "$app/manifest";
import { self } from "$app/service-worker";
import { cacheName, keepable, precacheList, SHELL_PAGE, strategyFor } from "../lib/shell/phone/offline.ts";

const CACHE = cacheName(version);
/** The manifest's paths are relative to the base path (here the root); requests are matched by their pathname. */
const rooted = (path: string) => `/${path.replace(/^\/+/, "")}`;
const IMMUTABLE = new Set(immutable.map((f) => rooted(f.path)));

self.addEventListener("install", (event) => {
	if (dev) return;
	event.waitUntil(
		(async () => {
			const cache = await caches.open(CACHE);
			// One file that cannot be fetched (a host without fonts) must not stop the worker from installing.
			await Promise.all(precacheList(assets.map((f) => rooted(f.path))).map((path) => cache.add(path).catch(() => undefined)));
			await self.skipWaiting();
		})(),
	);
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		(async () => {
			for (const key of await caches.keys()) if (key !== CACHE && key.startsWith("yard-shell-")) await caches.delete(key);
			await self.clients.claim();
		})(),
	);
});

/** From the network; kept for later when it is whole. With no network: the kept copy, for a page the shell. */
async function networkFirst(request: Request, page: boolean): Promise<Response> {
	const cache = await caches.open(CACHE);
	try {
		const response = await fetch(request);
		if (!page && keepable(response)) await cache.put(request, response.clone());
		return response;
	} catch (error) {
		const kept = (await cache.match(request)) ?? (page ? await cache.match(SHELL_PAGE) : undefined);
		if (kept) return kept;
		throw error;
	}
}

async function cacheFirst(request: Request): Promise<Response> {
	const cache = await caches.open(CACHE);
	const kept = await cache.match(request);
	if (kept) return kept;
	const response = await fetch(request);
	if (keepable(response)) await cache.put(request, response.clone());
	return response;
}

self.addEventListener("fetch", (event) => {
	if (dev) return;
	const { request } = event;
	const strategy = strategyFor({ url: request.url, method: request.method, mode: request.mode, range: request.headers.has("range") }, self.location.origin, IMMUTABLE);
	if (!strategy) return;
	event.respondWith(strategy === "immutable" ? cacheFirst(request) : networkFirst(request, strategy === "page"));
});
