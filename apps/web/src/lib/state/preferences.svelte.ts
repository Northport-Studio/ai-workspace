import type { Preferences } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";

const CACHE = "yard:preferences";
/** Changes are sent once they stop coming for this long (a dragged sidebar sends one request, not hundreds). */
const SEND_AFTER_MS = 600;

type Section = keyof Preferences;
const SECTIONS: Section[] = ["layout", "files", "canvas", "context", "composer", "pins", "previews", "sidebar", "modSuggest", "shell", "appearance"];
/** Lists replace what was there: the change carries the whole list. */
const LISTS: Section[] = ["recent"];

function merge(base: Preferences, change: Preferences): Preferences {
	const next: Preferences = { ...base };
	for (const key of SECTIONS) if (change[key]) next[key] = { ...base[key], ...change[key] } as never;
	for (const key of LISTS) if (change[key]) next[key] = change[key] as never;
	return next;
}

function readCache(): Preferences {
	try {
		const raw = localStorage.getItem(CACHE);
		return raw ? (JSON.parse(raw) as Preferences) : {};
	} catch {
		return {};
	}
}

function writeCache(value: Preferences): void {
	try {
		localStorage.setItem(CACHE, JSON.stringify(value));
	} catch {
		// Storage is full or blocked: the account copy still has it.
	}
}

/**
 * The account's settings (`GET/PATCH /v1/auth/me/preferences`): sidebar pins
 * and widths, the bottom panel, files view options, canvas settings and what
 * the agent reads when nothing is selected. They follow the person to every browser. `localStorage` keeps a
 * copy, so the frame looks right before the account answers and while the
 * API cannot be reached.
 */
export class AccountPreferences {
	value = $state.raw<Preferences>({});
	/** The account copy has been read (or could not be). */
	loaded = $state(false);

	#pending: Preferences = {};
	#timer: ReturnType<typeof setTimeout> | null = null;
	#loading: Promise<void> | null = null;
	#listeners = new Set<(value: Preferences) => void>();

	constructor() {
		if (typeof window === "undefined") return;
		this.value = readCache();
		// Leaving or reloading the page before the debounced send: send it now, in a request that outlives the page.
		window.addEventListener("pagehide", () => void this.flush({ keepalive: true }));
	}

	/** Reads the account copy once; later calls wait for the same read. Changes made meanwhile win over it. */
	load(): Promise<void> {
		this.#loading ??= (async () => {
			try {
				const { preferences } = await unwrap(api.GET("/v1/auth/me/preferences"));
				this.value = merge(preferences, this.#pending);
				writeCache(this.value);
				for (const listener of this.#listeners) listener(this.value);
			} catch {
				// Signed out or offline: the cached copy stays.
			} finally {
				this.loaded = true;
			}
		})();
		return this.#loading;
	}

	/** Calls `listener` with the account copy once it has been read. Answers with the unsubscribe. */
	onLoad(listener: (value: Preferences) => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/** Changes some settings here at once and saves them to the account shortly after. */
	update(change: Preferences): void {
		this.value = merge(this.value, change);
		writeCache(this.value);
		this.#pending = merge(this.#pending, change);
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.flush(), SEND_AFTER_MS);
	}

	/**
	 * Sends what has not been saved yet. `keepalive`: the request is finished even when the page goes away.
	 * False when it could not be sent: the change stays in this browser and goes with the next one.
	 */
	async flush({ keepalive = false }: { keepalive?: boolean } = {}): Promise<boolean> {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		const change = this.#pending;
		if (![...SECTIONS, ...LISTS].some((key) => change[key])) return true;
		this.#pending = {};
		try {
			await unwrap(api.PATCH("/v1/auth/me/preferences", { body: change, keepalive }));
			return true;
		} catch {
			// Offline or signed out: kept in this browser, and sent with the next change.
			this.#pending = merge(change, this.#pending);
			return false;
		}
	}
}

export const preferences = new AccountPreferences();
