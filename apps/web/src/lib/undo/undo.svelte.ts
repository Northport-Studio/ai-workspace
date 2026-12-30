/**
 * Undo (F49): one system for the whole app. Anything that changes something the person can take back pushes an
 * entry (`undo.push`): a link made by dragging, a rename, a move. ⌘Z / Ctrl+Z (`undo`) and ⌘⇧Z / Ctrl+Shift+Z
 * (`redo`) are commands of the registry (`lib/commands`), provided only while there is something to take back or do
 * again, so a page's own Undo (a canvas, a text field) keeps its keys the rest of the time.
 *
 * A delete waiting in its Undo window (`lib/state/undo-delete.svelte.ts`) binds ⌘Z through this system too (it is
 * a `KeyHost`): while one waits, ⌘Z takes back the newest delete first, then the stack.
 *
 * Entries made in one place (`scope`, a workspace's `/org/w/slug`) are dropped when the person leaves it.
 */
import { untrack } from "svelte";
import type { IconName } from "@yard/shared/ui";

export interface UndoEntry {
	/** What it did, as the toast and the menu say it: "Linked “Spec” to “Launch”". */
	label: string;
	/** Takes it back. False (or a throw) when it no longer can be. */
	undo: () => unknown | Promise<unknown>;
	/** Does it again after an undo; without it the entry is not redone. */
	redo?: () => unknown | Promise<unknown>;
	/** The address it was done in: leaving it drops the entry. */
	scope?: string;
}

/** How many entries are kept. */
export const UNDO_LIMIT = 50;

/** The stack itself: done entries, newest last, and the ones undone since, newest last. */
export class UndoStack {
	done = $state.raw<UndoEntry[]>([]);
	undone = $state.raw<UndoEntry[]>([]);
	readonly limit: number;

	constructor(limit = UNDO_LIMIT) {
		this.limit = limit;
	}

	get canUndo(): boolean {
		return this.done.length > 0;
	}

	get canRedo(): boolean {
		return this.undone.length > 0;
	}

	/** Something new was done: it goes on top, and what was undone before can no longer be redone. */
	push(entry: UndoEntry): void {
		this.done = [...untrack(() => this.done), entry].slice(-this.limit);
		this.undone = [];
	}

	/** Takes the newest entry off and runs its undo. Null when there was none; `ok` false when it could not. */
	async undo(): Promise<{ entry: UndoEntry; ok: boolean } | null> {
		const entry = untrack(() => this.done).at(-1);
		if (!entry) return null;
		this.done = untrack(() => this.done).slice(0, -1);
		const ok = await attempt(entry.undo);
		if (ok && entry.redo) this.undone = [...untrack(() => this.undone), entry];
		return { entry, ok };
	}

	/** Does the newest undone entry again; it goes back on the done side. */
	async redo(): Promise<{ entry: UndoEntry; ok: boolean } | null> {
		const entry = untrack(() => this.undone).at(-1);
		if (!entry?.redo) return null;
		this.undone = untrack(() => this.undone).slice(0, -1);
		const ok = await attempt(entry.redo);
		if (ok) this.done = [...untrack(() => this.done), entry].slice(-this.limit);
		return { entry, ok };
	}

	/** Drops the entries made in a place other than `path`. */
	leave(path: string): void {
		const keep = (e: UndoEntry) => !e.scope || path === e.scope || path.startsWith(`${e.scope}/`);
		this.done = untrack(() => this.done).filter(keep);
		this.undone = untrack(() => this.undone).filter(keep);
	}

	clear(): void {
		this.done = [];
		this.undone = [];
	}
}

async function attempt(run: () => unknown): Promise<boolean> {
	try {
		return (await run()) !== false;
	} catch {
		return false;
	}
}

/** What the system provides its commands to: the app's registry, or a test's. */
export interface CommandHost {
	provide(id: string, run: (args?: unknown) => void | boolean | Promise<void>): () => void;
}

/** What tells the person: the app's toasts, or a test's. */
export interface UndoToasts {
	show(text: string, tone?: "default" | "error", action?: { label: string; run: () => void; icon?: IconName }): string;
}

/** A row bound while a delete waits (the shape `hotkeys.register` takes). */
export interface WaitingRow {
	run(event?: KeyboardEvent): void | boolean;
}

export class UndoSystem {
	readonly stack: UndoStack;
	/** What waits in an Undo window of its own (a delete's toast), newest last: ⌘Z goes to it first. */
	#waiting: WaitingRow[] = [];
	#host: CommandHost | null = null;
	#toasts: UndoToasts | null = null;
	#provided = { undo: null as (() => void) | null, redo: null as (() => void) | null };

	constructor(stack = new UndoStack()) {
		this.stack = stack;
	}

	/** Hooks the system to the registry and the toasts (the root layout, once). The returned function lets go. */
	connect(host: CommandHost, toasts: UndoToasts | null = null): () => void {
		this.#host = host;
		this.#toasts = toasts;
		this.#sync();
		return () => {
			this.#provided.undo?.();
			this.#provided.redo?.();
			this.#provided = { undo: null, redo: null };
			if (this.#host === host) this.#host = null;
		};
	}

	get canUndo(): boolean {
		return this.#waiting.length > 0 || this.stack.canUndo;
	}

	get canRedo(): boolean {
		return this.stack.canRedo;
	}

	/** Something was done that can be taken back. `toast` says so with an Undo button. */
	push(entry: UndoEntry, opts: { toast?: boolean } = {}): void {
		this.stack.push(entry);
		this.#sync();
		if (opts.toast) this.#toasts?.show(entry.label, "default", { label: "Undo", icon: "undo-2", run: () => void this.undo() });
	}

	/** ⌘Z: the newest waiting delete, else the newest entry. True when something was taken back. */
	async undo(): Promise<boolean> {
		const waiting = this.#waiting.at(-1);
		if (waiting && waiting.run() !== false) return true;
		const done = await this.stack.undo();
		this.#sync();
		if (done && !done.ok) this.#toasts?.show(`Could not undo: ${done.entry.label}`, "error");
		return !!done?.ok;
	}

	async redo(): Promise<boolean> {
		const done = await this.stack.redo();
		this.#sync();
		if (done && !done.ok) this.#toasts?.show(`Could not redo: ${done.entry.label}`, "error");
		return !!done?.ok;
	}

	/** The person went to `path`: entries of other places are dropped. */
	leave(path: string): void {
		this.stack.leave(path);
		this.#sync();
	}

	/** `KeyHost` for a delete's Undo window: its row is run by ⌘Z while it is bound. */
	register(rows: WaitingRow[]): () => void {
		this.#waiting = [...this.#waiting, ...rows];
		this.#sync();
		return () => {
			this.#waiting = this.#waiting.filter((r) => !rows.includes(r));
			this.#sync();
		};
	}

	/** The commands are provided only while they can do something, so ⌘Z passes to the page the rest of the time. */
	#sync(): void {
		const host = this.#host;
		if (!host) return;
		const want = { undo: this.canUndo, redo: untrack(() => this.canRedo) };
		for (const id of ["undo", "redo"] as const) {
			if (want[id] && !this.#provided[id]) this.#provided[id] = host.provide(id, () => void (id === "undo" ? this.undo() : this.redo()));
			else if (!want[id] && this.#provided[id]) {
				this.#provided[id]!();
				this.#provided[id] = null;
			}
		}
	}
}

/** The app's one. */
export const undo = new UndoSystem();
