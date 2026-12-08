/**
 * Which keys of a cache to drop: the least recently used ones, once there are more than `entries` of them or their
 * sizes add up to more than `bytes`. It only keeps the order and the sizes; the cache keeps the values.
 */
export class Lru {
	/** Key → size in bytes, least recently used first (a Map keeps insertion order). */
	readonly #sizes = new Map<string, number>();
	#bytes = 0;

	constructor(readonly limits: { entries: number; bytes: number }) {}

	get size(): number {
		return this.#sizes.size;
	}

	get bytes(): number {
		return this.#bytes;
	}

	/** The key was read: it is now the most recently used. */
	touch(key: string): void {
		const size = this.#sizes.get(key);
		if (size === undefined) return;
		this.#sizes.delete(key);
		this.#sizes.set(key, size);
	}

	/**
	 * The key was stored with this size (again): it is the most recently used. Returns the keys to drop, oldest first,
	 * never `key` itself nor one `keep` holds on to (a request still on its way).
	 */
	set(key: string, size: number, keep: (key: string) => boolean = () => false): string[] {
		this.delete(key);
		this.#sizes.set(key, size);
		this.#bytes += size;
		const evicted: string[] = [];
		for (const [old, oldSize] of this.#sizes) {
			if (this.#sizes.size <= this.limits.entries && this.#bytes <= this.limits.bytes) break;
			if (old === key || keep(old)) continue;
			this.#sizes.delete(old);
			this.#bytes -= oldSize;
			evicted.push(old);
		}
		return evicted;
	}

	delete(key: string): void {
		const size = this.#sizes.get(key);
		if (size === undefined) return;
		this.#sizes.delete(key);
		this.#bytes -= size;
	}
}
