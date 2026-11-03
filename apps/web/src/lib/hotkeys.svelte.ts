/**
 * The app's keyboard shortcuts: one table of `{ keys, label, when, run }`.
 *
 * Whatever owns a key (the canvas, the workspace frame) registers its rows
 * while it is on the page; one window listener matches each key press
 * against them, newest first. A key press while the person is typing (an
 * input, a text area, a note or any other contenteditable, the Monaco
 * editor) belongs to what they are typing in, so it is skipped, as is one
 * while a modal dialog is open. Only rows marked `whileTyping` (Escape) get
 * those.
 *
 * `keys` is written `Mod+Shift+Z`, `Shift+A`, `N`, `?`, `1`, `Space`,
 * `ArrowLeft`, `Delete`: `Mod` is ⌘ on a Mac and Ctrl elsewhere. Shift only
 * matters for letters and named keys: `?` is whatever key types a `?`.
 * `formatKeys` writes them for people, as tooltips, menus and the shortcut
 * sheet show them. `G S` is a sequence: G, then S within `SEQUENCE_MS`.
 */
import { untrack } from "svelte";
import { formatKeys, isTyping, matches, sequenceOf } from "./hotkey-match.ts";

export { formatKeys, isTyping, KEYS, matches, withKeys } from "./hotkey-match.ts";

export interface Hotkey {
	/** One combination, or several that do the same (`["Delete", "Backspace"]`). The first is the one shown. */
	keys: string | string[];
	/** What it does, as the shortcut sheet lists it. */
	label: string;
	/** The heading it is listed under on the shortcut sheet. */
	group?: string;
	/** Left off the shortcut sheet (a second way to do what another row already shows). */
	hidden?: boolean;
	/** Whether the row applies right now; skipped when it answers false. */
	when?: (event: KeyboardEvent) => boolean;
	/** Applies while typing too (and after an editor has handled the key): Escape. */
	whileTyping?: boolean;
	/** The browser's own action for the key stays (Space on a focused button). Answer `false` to pass the key on. */
	run: (event: KeyboardEvent) => void | boolean;
}

/** A row of the shortcut sheet. */
export interface HotkeyListing {
	group: string;
	items: { label: string; keys: string }[];
}

/** How long the second key of a sequence is waited for. */
const SEQUENCE_MS = 1500;

const modalOpen = () => document.querySelector("[aria-modal='true']") !== null;

class Hotkeys {
	/** Every row on the page now, oldest first. */
	rows = $state.raw<Hotkey[]>([]);
	/** The shortcut sheet (`?`) is open. */
	sheetOpen = $state(false);

	#listening = false;
	/** The first key of a sequence was pressed: which rows wait for their second key, and until when. */
	#pending: { rows: { row: Hotkey; second: string }[]; until: number } | null = null;
	#views: ((index: number) => boolean | void) | null = null;

	/**
	 * The tab bar's hook for the 1–4 keys (Canvas, Spec, Files, Git): whoever draws the view tabs sets the
	 * function that switches to the tab at `index` (0-based); answer `false` when there is no such tab. The
	 * returned function takes it away again. Without one, the keys press the `index`th `[data-view-tab]` on
	 * the page (the `ViewTabs` bar's tabs).
	 */
	setViewSwitcher(switcher: (index: number) => boolean | void): () => void {
		this.#views = switcher;
		return () => {
			if (this.#views === switcher) this.#views = null;
		};
	}

	/** Switches to the view tab at `index` (0-based). False when there is none. */
	switchView(index: number): boolean {
		if (this.#views) return this.#views(index) !== false;
		if (typeof document === "undefined") return false;
		const tab = document.querySelectorAll<HTMLElement>("[data-view-tab]")[index];
		if (!tab || tab.getAttribute("aria-current") === "page") return !!tab;
		tab.click();
		return true;
	}

	/** Adds rows; the returned function takes them away again. Untracked, so an effect may call it without rerunning on the table it changes. */
	register(rows: Hotkey[]): () => void {
		this.rows = [...untrack(() => this.rows), ...rows];
		this.#listen();
		return () => {
			this.rows = untrack(() => this.rows).filter((row) => !rows.includes(row));
			if (this.rows.length === 0) this.#stop();
		};
	}

	/** What the shortcut sheet lists: each group in the order it first appears, each combination once. */
	get listing(): HotkeyListing[] {
		const groups = new Map<string, { label: string; keys: string }[]>();
		for (const row of this.rows) {
			if (row.hidden) continue;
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
		const typing = event.defaultPrevented || isTyping(event.target) || isTyping(document.activeElement);
		if (!typing && this.#second(event)) return true;
		for (let i = this.rows.length - 1; i >= 0; i--) {
			const row = this.rows[i]!;
			if (typing && !row.whileTyping) continue;
			const keys = (Array.isArray(row.keys) ? row.keys : [row.keys as string]).filter((combo) => !sequenceOf(combo));
			if (!keys.some((combo) => matches(combo, event))) continue;
			if (row.when && !row.when(event)) continue;
			if (row.run(event) === false) continue;
			event.preventDefault();
			return true;
		}
		return !typing && this.#first(event);
	}

	/** Ends a sequence that was waiting: true when this press was its second key and a row took it. */
	#second(event: KeyboardEvent): boolean {
		if (!this.#pending || ["Shift", "Control", "Alt", "Meta"].includes(event.key)) return false;
		const { rows, until } = this.#pending;
		this.#pending = null;
		if (event.timeStamp > until) return false;
		for (const { row, second } of rows.toReversed()) {
			if (!matches(second, event) || (row.when && !row.when(event)) || row.run(event) === false) continue;
			event.preventDefault();
			return true;
		}
		return false;
	}

	/** Starts a sequence when no row took this press and it is the first key of one. */
	#first(event: KeyboardEvent): boolean {
		const rows = this.rows.flatMap((row) =>
			(Array.isArray(row.keys) ? row.keys : [row.keys as string]).flatMap((combo) => {
				const sequence = sequenceOf(combo);
				return sequence && matches(sequence[0], event) && (!row.when || row.when(event)) ? [{ row, second: sequence[1] }] : [];
			}),
		);
		if (!rows.length) return false;
		this.#pending = { rows, until: event.timeStamp + SEQUENCE_MS };
		event.preventDefault();
		return true;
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
