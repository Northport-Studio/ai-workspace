/**
 * Undo after a delete of several things at once (the Files list's bar, the sidebar's selection, a sheet's "Remove
 * from sheet"): nothing asks first; a toast says "4 files deleted" with Undo for `UNDO_MS`, its time held while the
 * pointer or focus is on it, and ⌘Z / Ctrl+Z presses Undo while it shows.
 *
 * A delete is made of parts. A part is either done at once and taken back by a real restore (`undo`: a doc or a block
 * goes in its shared document, and Undo puts it back for everyone), or held back (`commit`: the delete runs only when
 * the window ends; until then `hides` keeps it out of the lists here). Held-back parts are committed when the toast
 * is dismissed or runs out, when the tab is closed (`flush`), and when the person leaves the place they deleted in
 * (`leave`). A delete offered while another still waits leaves that one's toast up: ⌘Z takes back the newest.
 *
 * Inline (`inline`): one item removed from a list shows no toast. The list draws a removed row in its place
 * (`RemovedRow`) from `inline`, whose Undo is `undo(id)`; its time runs here, held while the row is pointed at or
 * focused (`hold`), and when it runs out the delete is committed and the row leaves the list. ⌘Z, `flush` and `leave`
 * treat it as they treat a toast.
 */
import type { IconName } from "@yard/shared/ui";
import { formatKeys, KEYS, type Hotkey } from "#lib/hotkeys.svelte.ts";
import { undo } from "#lib/undo/undo.svelte.ts";
import { Countdown, realClock, type Clock } from "./countdown.ts";
import { toasts, type ToastAction, type ToastEnd } from "./toasts.svelte.ts";

/** How long Undo is offered. */
export const UNDO_MS = 10_000;

/** Something that could not be deleted, or brought back, and why. */
export interface DeleteFailure {
	title: string;
	reason: string;
}

export interface DeletePart {
	/** How many of the things deleted this part holds. */
	count: number;
	/** A real restore of what was deleted already: false when it no longer can be. */
	undo?: () => boolean | Promise<boolean>;
	/** Why `undo` could not bring it back, when it answers false. */
	lostWhy?: string;
	/**
	 * A held-back delete, run when the window ends: what could not be deleted. `keepalive` while the tab closes. With
	 * `undo` too, what is left to do once the restore is no longer offered (a stat's saved query goes with its block).
	 */
	commit?: (options: { keepalive: boolean }) => Promise<DeleteFailure[]>;
	/** What the lists here leave out until the commit has run ("sheet:<id>", "upload:<path>"). */
	hides?: string[];
}

export interface Deletion {
	/** What the toast says: "4 files deleted". */
	text: string;
	/** "4 files": what Undo's answer counts. */
	noun: (count: number) => string;
	parts: DeletePart[];
	/** The address it was deleted in (a workspace's `/org/w/slug`): going elsewhere commits it. */
	scope?: string;
	/** Offered in the list, in the removed item's place, instead of in a toast. */
	inline?: InlinePlace;
}

/** Where a list draws the removed row of an inline delete. */
export interface InlinePlace {
	/** Which list it was removed from (`feedback:<workspace>:inbox`): only that list draws it. */
	list: string;
	/** What was removed, in that list (the entry's id). */
	key: string;
	/** The key of the row it followed (an item or another removed row), null when it was first. */
	after: string | null;
	/** Its index in the list, when the row it followed is gone too. */
	index: number;
	/** Trash, archive or check. */
	icon?: IconName;
}

/** An inline delete waiting: what its removed row shows. */
export interface InlineUndo extends InlinePlace {
	id: string;
	text: string;
}

/** What shows a toast; the app's toasts, or a test's. */
export interface ToastHost {
	show(text: string, tone?: "default" | "error", action?: ToastAction, ms?: number, onend?: (how: ToastEnd) => void): string;
	act(id: string): void;
	dismiss(id: string): void;
}

/** What binds a key while a toast offers Undo. */
export interface KeyHost {
	register(rows: Hotkey[]): () => void;
}

/** The Undo button as the toast draws it. */
export const UNDO_BUTTON: { label: string; icon: IconName } = { label: "Undo", icon: "undo-2" };

export class UndoDeletes {
	/** What the lists leave out while its delete waits. */
	hidden = $state.raw<ReadonlySet<string>>(new Set());
	/** The inline deletes waiting, oldest first: the removed rows the lists draw. */
	inline = $state.raw<InlineUndo[]>([]);
	/** The deletes whose toast or removed row is up, by its id, oldest first. */
	#open = new Map<string, Deletion>();
	/** The time left of each inline delete, and who holds it. */
	#timers = new Map<string, Countdown>();
	#holds = new Map<string, Set<"pointer" | "focus">>();
	#seq = 0;
	#unbind: (() => void) | null = null;
	#keepalive = false;
	#toasts: ToastHost;
	#keys: KeyHost;
	#mac: boolean;
	#clock: Clock;

	constructor(host: ToastHost = toasts, keys: KeyHost = undo, mac?: boolean, clock: Clock = realClock) {
		this.#toasts = host;
		this.#keys = keys;
		this.#mac = mac ?? (typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform));
		this.#clock = clock;
	}

	/** Undo's keys, as a removed row shows them ("⌘Z") and for assistive technology ("Meta+Z"). */
	get undoKeys(): { keys: string; ariaKeys: string } {
		return { keys: formatKeys(KEYS.undo, this.#mac), ariaKeys: this.#mac ? "Meta+Z" : "Control+Z" };
	}

	/** The removed rows one list draws. */
	inlineFor(list: string): InlineUndo[] {
		return this.inline.filter((item) => item.list === list);
	}

	isHidden(key: string): boolean {
		return this.hidden.has(key);
	}

	/** Whether a toast offers Undo now. */
	get waiting(): number {
		return this.#open.size;
	}

	/** Offers Undo for a delete; its held-back parts leave the lists at once. Null when nothing was deleted. */
	offer(deletion: Deletion): string | null {
		const parts = deletion.parts.filter((part) => part.count > 0);
		if (!parts.length) return null;
		const held = { ...deletion, parts };
		this.#hide(parts.flatMap((part) => part.hides ?? []), true);
		if (deletion.inline) {
			const id = `u${++this.#seq}`;
			this.#open.set(id, held);
			this.inline = [...this.inline, { ...deletion.inline, id, text: deletion.text }];
			this.#timers.set(id, new Countdown(UNDO_MS, () => this.end(id), this.#clock));
			this.#bind();
			return id;
		}
		let id = "";
		const action: ToastAction = { ...UNDO_BUTTON, keys: formatKeys(KEYS.undo, this.#mac), ariaKeys: this.#mac ? "Meta+Z" : "Control+Z", run: () => void this.#undo(held) };
		id = this.#toasts.show(deletion.text, "default", action, UNDO_MS, (how) => {
			this.#open.delete(id);
			this.#bind();
			if (how !== "action") void this.#commit(held);
		});
		this.#open.set(id, held);
		this.#bind();
		return id;
	}

	/** ⌘Z / Ctrl+Z while a toast or a removed row offers Undo: the newest delete is taken back. False when none waits. */
	undoLast(): boolean {
		const last = [...this.#open.keys()].at(-1);
		if (!last) return false;
		if (this.#timers.has(last)) this.undo(last);
		else this.#toasts.act(last);
		return true;
	}

	/** A removed row's Undo: its delete is taken back, and the row leaves the list. */
	undo(id: string): void {
		const deletion = this.#closeInline(id);
		if (deletion) void this.#undo(deletion, true);
	}

	/** A removed row's time is over (or it is let go): its delete is committed, and the row leaves the list. */
	end(id: string): void {
		const deletion = this.#closeInline(id);
		if (deletion) void this.#commit(deletion);
	}

	/** The pointer or focus came to a removed row (true) or left it (false): its time stands still while either is there. */
	hold(id: string, by: "pointer" | "focus", held: boolean): void {
		const timer = this.#timers.get(id);
		if (!timer) return;
		const holds = this.#holds.get(id) ?? new Set();
		if (held) holds.add(by);
		else holds.delete(by);
		this.#holds.set(id, holds);
		if (holds.size) timer.pause();
		else timer.resume();
	}

	#closeInline(id: string): Deletion | null {
		const deletion = this.#open.get(id);
		const timer = this.#timers.get(id);
		if (!deletion || !timer) return null;
		timer.cancel();
		this.#timers.delete(id);
		this.#holds.delete(id);
		this.#open.delete(id);
		this.inline = this.inline.filter((item) => item.id !== id);
		this.#bind();
		return deletion;
	}

	/** Ends a waiting delete without Undo: a removed row's commits now, a toast is dismissed (and commits). */
	#letGo(id: string): void {
		if (this.#timers.has(id)) this.end(id);
		else this.#toasts.dismiss(id);
	}

	/** Every waiting delete is committed now: the tab is closing (`keepalive` lets its requests outlive it). */
	flush(keepalive = false): void {
		this.#keepalive = keepalive;
		try {
			for (const id of [...this.#open.keys()]) this.#letGo(id);
		} finally {
			this.#keepalive = false;
		}
	}

	/** The person went to `path`: the deletes made in another place are committed. */
	leave(path: string): void {
		for (const [id, deletion] of [...this.#open]) {
			if (deletion.scope && path !== deletion.scope && !path.startsWith(`${deletion.scope}/`)) this.#letGo(id);
		}
	}

	/** ⌘Z is bound while a toast offers Undo, ahead of the page's own (a canvas's Undo): through the app's one Undo (`lib/undo`). */
	#bind(): void {
		if (this.#open.size && !this.#unbind) {
			this.#unbind = this.#keys.register([{ keys: KEYS.undo, label: "Undo the delete", group: "General", hidden: true, run: () => this.undoLast() }]);
		} else if (!this.#open.size && this.#unbind) {
			this.#unbind();
			this.#unbind = null;
		}
	}

	#hide(keys: string[], on: boolean): void {
		if (!keys.length) return;
		const next = new Set(this.hidden);
		for (const key of keys) {
			if (on) next.add(key);
			else next.delete(key);
		}
		this.hidden = next;
	}

	/** `quiet`: a removed row's Undo says nothing when all came back; the item back in its place says it. */
	async #undo(deletion: Deletion, quiet = false): Promise<void> {
		let back = 0;
		let lost = 0;
		let why: string | undefined;
		for (const part of deletion.parts) {
			this.#hide(part.hides ?? [], false);
			if (!part.undo) {
				// Held back: it was never deleted, it only comes back into the lists.
				back += part.count;
				continue;
			}
			let ok = false;
			try {
				ok = (await part.undo?.()) ?? false;
			} catch {
				ok = false;
			}
			if (ok) back += part.count;
			else {
				lost += part.count;
				why ??= part.lostWhy;
			}
		}
		if (!lost) return quiet ? undefined : void this.#toasts.show(`Restored ${deletion.noun(back)}`);
		const failed = `${deletion.noun(lost)} could not be restored${why ? `: ${why}` : ""}`;
		this.#toasts.show(back ? `Restored ${deletion.noun(back)}. ${failed}` : failed, "error");
	}

	async #commit(deletion: Deletion): Promise<void> {
		const keepalive = this.#keepalive;
		const failed: DeleteFailure[] = [];
		for (const part of deletion.parts) {
			if (!part.commit) continue;
			try {
				failed.push(...(await part.commit({ keepalive })));
			} catch (error) {
				failed.push({ title: deletion.noun(part.count), reason: error instanceof Error && error.message ? error.message : "it did not go through" });
			}
			this.#hide(part.hides ?? [], false);
		}
		if (!failed.length) return;
		const first = failed[0]!;
		this.#toasts.show(`${failed.length === 1 ? `"${first.title}"` : deletion.noun(failed.length)} could not be deleted: ${first.reason}`, "error");
	}
}

/** The app's one: the root layout commits what waits when the tab closes or the person leaves the workspace. */
export const undoDeletes = new UndoDeletes();
