/**
 * What object chips point at, looked up in batches (F48): every chip on the page asks `objects.get(org, id)` while
 * it draws; the ids asked for in one tick go to `POST /v1/orgs/{org}/objects/resolve` together, at most 100 a call,
 * each id once. The answer is kept, so a hundred chips of one object cost one id in one call. A lookup that fails is
 * asked again after `RETRY_MS`, not on every draw.
 */
import { OBJECT_RESOLVE_MAX, type ObjectRefState, type ObjectResolved, type ObjectSearchHit } from "@yard/shared/contract";
import { getContext, setContext } from "svelte";
import { api, unwrap } from "#lib/api.ts";

export type Transport = (org: string, ids: string[]) => Promise<ObjectResolved[]>;

export interface ObjectEntry {
	state: ObjectRefState | "loading";
	object: ObjectSearchHit | null;
}

export const RETRY_MS = 30_000;
const LOADING: ObjectEntry = { state: "loading", object: null };

const viaApi: Transport = async (org, ids) => (await unwrap(api.POST("/v1/orgs/{org}/objects/resolve", { params: { path: { org } }, body: { ids } }))).objects;

const keyOf = (org: string, id: string) => `${org}\n${id}`;

export class ObjectCache {
	#entries = $state.raw<Map<string, ObjectEntry>>(new Map());
	/** Asked for and not answered yet, by key. */
	#pending = new Set<string>();
	/** Waiting for the next flush, by org. */
	#queue = new Map<string, Set<string>>();
	#failed = new Map<string, number>();
	#scheduled = false;
	readonly #transport: Transport;
	readonly #schedule: (fn: () => void) => void;
	readonly #now: () => number;

	constructor(opts: { transport?: Transport; schedule?: (fn: () => void) => void; now?: () => number } = {}) {
		this.#transport = opts.transport ?? viaApi;
		this.#schedule = opts.schedule ?? ((fn) => queueMicrotask(fn));
		this.#now = opts.now ?? Date.now;
	}

	/** What `id` is now: `loading` until the answer comes (and asks for it). Safe to call while drawing. */
	get(org: string, id: string): ObjectEntry {
		const key = keyOf(org, id);
		const found = this.#entries.get(key);
		if (found) return found;
		this.want(org, id);
		return LOADING;
	}

	/** Asks for `id` in the next batch, unless it is known, on its way, or failed a moment ago. */
	want(org: string, id: string): void {
		const key = keyOf(org, id);
		if (this.#entries.has(key) || this.#pending.has(key)) return;
		const failed = this.#failed.get(key);
		if (failed !== undefined && this.#now() - failed < RETRY_MS) return;
		this.#pending.add(key);
		const ids = this.#queue.get(org) ?? new Set();
		ids.add(id);
		this.#queue.set(org, ids);
		if (!this.#scheduled) {
			this.#scheduled = true;
			this.#schedule(() => void this.flush());
		}
	}

	/** Objects already in hand (a search's results): no call for them. */
	prime(org: string, hits: ObjectSearchHit[]): void {
		const next = new Map(this.#entries);
		for (const hit of hits) next.set(keyOf(org, hit.id), { state: "ok", object: hit });
		this.#entries = next;
	}

	/** Forgets `id` (it changed): the next `get` asks again. */
	invalidate(org: string, id: string): void {
		const key = keyOf(org, id);
		if (!this.#entries.has(key)) return;
		const next = new Map(this.#entries);
		next.delete(key);
		this.#entries = next;
	}

	/** Sends what is queued: one call per org per 100 ids. */
	async flush(): Promise<void> {
		this.#scheduled = false;
		const queue = [...this.#queue];
		this.#queue.clear();
		await Promise.all(
			queue.flatMap(([org, set]) => {
				const ids = [...set];
				const chunks: string[][] = [];
				for (let i = 0; i < ids.length; i += OBJECT_RESOLVE_MAX) chunks.push(ids.slice(i, i + OBJECT_RESOLVE_MAX));
				return chunks.map((chunk) => this.#send(org, chunk));
			}),
		);
	}

	async #send(org: string, ids: string[]): Promise<void> {
		try {
			const got = await this.#transport(org, ids);
			const byId = new Map(got.map((r) => [r.id, r]));
			const next = new Map(this.#entries);
			for (const id of ids) {
				const r = byId.get(id);
				next.set(keyOf(org, id), r ? { state: r.state, object: r.object } : { state: "missing", object: null });
				this.#failed.delete(keyOf(org, id));
			}
			this.#entries = next;
		} catch {
			for (const id of ids) this.#failed.set(keyOf(org, id), this.#now());
		} finally {
			for (const id of ids) this.#pending.delete(keyOf(org, id));
		}
	}
}

/** The app's cache. */
export const objects = new ObjectCache();

const CACHE_KEY = Symbol("object-cache");
/** The root layout hands the page's cache to every chip under it. */
export function setObjectCache(cache: ObjectCache): ObjectCache {
	return setContext(CACHE_KEY, cache);
}
/** The cache the layout set (a chip's default when it is not given one). */
export function objectCache(): ObjectCache {
	const cache = getContext<ObjectCache | undefined>(CACHE_KEY);
	if (!cache) throw new Error("No object cache: the root layout sets one with setObjectCache, or pass `cache`.");
	return cache;
}
