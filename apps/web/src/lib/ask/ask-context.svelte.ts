/**
 * "Looking at" (plan W, W39): what the page shows, as chips the Ask panel sends with a question. Each page (or part
 * of one: a selection, an open thread) registers what it shows under its own source name and unregisters when it
 * goes; the panel shows every source's chips, the newest source first, and the person can drop any of them for the
 * next question. How a page registers: docs/architecture.md, "Ask context".
 *
 *   $effect(() => askContext.set("inbox.thread", thread ? [{ ref: `inbox:${thread.id}`, label: thread.subject }] : []));
 */
import type { IconName } from "@yard/shared/ui";

export interface AskChip {
	/** The entity key (`item:ENG-12`, `file:fil_1`, `inbox:ibt_1`): what the question links to. */
	ref: string;
	label: string;
	/** Shown before the label (`ENG-12`). */
	id?: string;
	icon?: IconName;
}

interface Entry {
	source: string;
	chips: AskChip[];
	at: number;
}

export class AskContextRegistry {
	#entries = $state.raw<Entry[]>([]);
	/** Chips the person dropped for the next question, by ref; cleared when it is sent. */
	#dropped = $state.raw<Set<string>>(new Set());
	#tick = 0;

	/** Replaces `source`'s chips (an empty list removes it); returns the unregister. */
	set(source: string, chips: readonly AskChip[]): () => void {
		const rest = this.#entries.filter((e) => e.source !== source);
		this.#entries = chips.length ? [{ source, chips: [...chips], at: ++this.#tick }, ...rest] : rest;
		return () => this.clear(source);
	}

	clear(source: string): void {
		if (this.#entries.some((e) => e.source === source)) this.#entries = this.#entries.filter((e) => e.source !== source);
	}

	/** Every source's chips, newest source first, each ref once; `extra` (the panel's own object) leads. */
	chips(extra: readonly AskChip[] = []): AskChip[] {
		const seen = new Set<string>();
		const out: AskChip[] = [];
		for (const c of [...extra, ...[...this.#entries].sort((a, b) => b.at - a.at).flatMap((e) => e.chips)]) {
			if (seen.has(c.ref)) continue;
			seen.add(c.ref);
			out.push(c);
		}
		return out;
	}

	/** What the next question will send: the chips not dropped. */
	lookingAt(extra: readonly AskChip[] = []): AskChip[] {
		return this.chips(extra).filter((c) => !this.#dropped.has(c.ref));
	}

	dropped(ref: string): boolean {
		return this.#dropped.has(ref);
	}

	drop(ref: string): void {
		this.#dropped = new Set([...this.#dropped, ref]);
	}

	restore(ref: string): void {
		const next = new Set(this.#dropped);
		next.delete(ref);
		this.#dropped = next;
	}

	/** After a question: every chip counts again. */
	reset(): void {
		if (this.#dropped.size) this.#dropped = new Set();
	}

	get sources(): string[] {
		return this.#entries.map((e) => e.source);
	}
}

/** The app's one registry: pages write to it, the Ask panel reads it. */
export const askContext = new AskContextRegistry();
