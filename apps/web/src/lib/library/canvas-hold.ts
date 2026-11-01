/**
 * The canvas state of an open library, shared by the library's pages (its doc page, its Uploads, a prototype). Going from
 * one of them to another takes over the document already open instead of joining it again, so the page does not load
 * the library anew. A state nobody holds is destroyed a moment later, once the next page has had its chance to take it.
 * Since it outlives the page that made it, `make` builds it detached from that page (`detachedCanvas`).
 */
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { CanvasHost } from "#lib/canvas/host.ts";

/** How long a state nobody holds is kept for the next page. */
export const KEEP_MS = 2000;

interface Held {
	state: CanvasState;
	users: number;
	timer: ReturnType<typeof setTimeout> | null;
}

const held = new WeakMap<CanvasHost, Map<string, Held>>();

/**
 * The canvas state of `host`'s document, for a viewer or an editor: the one a page of the library holds or just let go,
 * else a new one (`make`). Call `release` when the page goes away.
 */
export function holdCanvas(host: CanvasHost, viewer: boolean, make: () => CanvasState): { state: CanvasState; release: () => void } {
	const key = `${host.docId}|${viewer ? "view" : "edit"}`;
	let byKey = held.get(host);
	if (!byKey) held.set(host, (byKey = new Map()));
	let entry = byKey.get(key);
	if (entry?.timer) {
		clearTimeout(entry.timer);
		entry.timer = null;
	}
	if (!entry) byKey.set(key, (entry = { state: make(), users: 0, timer: null }));
	entry.users++;
	const own = entry;
	let released = false;
	return {
		state: own.state,
		release: () => {
			if (released) return;
			released = true;
			if (--own.users > 0) return;
			own.timer = setTimeout(() => {
				if (own.users > 0) return;
				if (byKey.get(key) === own) byKey.delete(key);
				own.state.destroy();
			}, KEEP_MS);
		},
	};
}
