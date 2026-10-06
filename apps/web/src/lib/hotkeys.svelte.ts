/**
 * The app's keyboard shortcuts: one table of `{ keys, label, when, run }`.
 *
 * Whatever owns a key (the workspace frame) registers its rows while it is
 * on the page; one window listener, attached while there is a row, matches
 * each key press against them, newest first. A key press while the person is
 * typing (an input, a text area, a note or any other contenteditable) is
 * skipped unless the row is marked `whileTyping`, and every key press is
 * skipped while a modal dialog is open.
 *
 * `keys` is written `Mod+K`, `Shift+A`, `?`, `Space`: `Mod` is ⌘ on a Mac and
 * Ctrl elsewhere. `formatKeys` writes them for people. The canvas, the
 * terminal and the code editor still listen for their own keys.
 */
import { untrack } from "svelte";
import { formatKeys, isTyping, matches } from "./hotkey-match.ts";

export { formatKeys, isTyping, KEYS, matches } from "./hotkey-match.ts";

export interface Hotkey {
	/** One combination, or several that do the same. The first is the one shown. */
	keys: string | string[];
	/** What it does, as a shortcut sheet lists it. */
	label: string;
	/** The heading it is listed under. */
	group?: string;
	/** Whether the row applies right now; skipped when it answers false. */
	when?: (event: KeyboardEvent) => boolean;
	/** Applies while typing too. */
	whileTyping?: boolean;
	/** Answer `false` to pass the key on. */
	run: (event: KeyboardEvent) => void | boolean;
}

/** A group of rows, as a shortcut sheet would list them. */
export interface HotkeyListing {
	group: string;
	items: { label: string; keys: string }[];
}

const modalOpen = () => document.querySelector("[aria-modal='true']") !== null;

class Hotkeys {
	/** Every row on the page now, oldest first. */
	rows = $state.raw<Hotkey[]>([]);

	#listening = false;

	/** Adds rows; the returned function takes them away again. Untracked, so an effect may call it without rerunning on the table it changes. */
	register(rows: Hotkey[]): () => void {
		this.rows = [...untrack(() => this.rows), ...rows];
		this.#listen();
		return () => {
			this.rows = untrack(() => this.rows).filter((row) => !rows.includes(row));
			if (this.rows.length === 0) this.#stop();
		};
	}

	/** The rows by group, each group in the order it first appears, each combination once. */
	get listing(): HotkeyListing[] {
		const groups = new Map<string, { label: string; keys: string }[]>();
		for (const row of this.rows) {
			const group = row.group ?? "General";
			const list = groups.get(group) ?? [];
			const keys = formatKeys(Array.isArray(row.keys) ? row.keys[0]! : (row.keys as string));
			if (!list.some((item) => item.keys === keys && item.label === row.label)) list.push({ label: row.label, keys });
			groups.set(group, list);
		}
		return [...groups].map(([group, items]) => ({ group, items }));
	}

	/** Whether a window listener is attached (for tests and checks). */
	get listening(): boolean {
		return this.#listening;
	}

	/** Runs the newest row the key press matches. True when one took it. */
	handle(event: KeyboardEvent): boolean {
		if (event.isComposing || modalOpen()) return false;
		const typing = isTyping(event.target) || isTyping(document.activeElement);
		for (let i = this.rows.length - 1; i >= 0; i--) {
			const row = this.rows[i]!;
			if (typing && !row.whileTyping) continue;
			const keys = Array.isArray(row.keys) ? row.keys : [row.keys as string];
			if (!keys.some((combo) => matches(combo, event))) continue;
			if (row.when && !row.when(event)) continue;
			if (row.run(event) === false) continue;
			event.preventDefault();
			return true;
		}
		return false;
	}

	readonly #onKeyDown = (event: KeyboardEvent) => void this.handle(event);

	#listen() {
		if (this.#listening || typeof window === "undefined") return;
		this.#listening = true;
		window.addEventListener("keydown", this.#onKeyDown);
	}

	#stop() {
		if (!this.#listening) return;
		this.#listening = false;
		window.removeEventListener("keydown", this.#onKeyDown);
	}
}

export const hotkeys = new Hotkeys();
