/**
 * A prototype's review (A46, A47), beside its player (`PlayerState`): present mode, the round's comments at moments
 * (`time`) and pins on screens (`frame` with x/y), Rounds and Changes, Refine and Implement (an agent's item each),
 * and pins → items. Comments are the prototype object's (`ObjectComments`); Refine, Implement and pins → items go
 * through `/v1/objects/{id}/prototype/*`. A prototype still kept as a canvas block has no object: it takes no
 * comments until its project moves to bundles.
 *
 * (The plan names `prototype-page.svelte.ts`; that file still holds the canvas-block review the old shell draws, so
 * the new page's state is here.)
 */
import type { CommentAnchor, CommentThread, PrototypeAgentBody, PrototypeAgentResult, PrototypePinItem } from "@yard/shared/contract";
import type { ProtoClip, ProtoRound, PrototypeManifestV2 } from "@yard/shared/objects";
import { api, unwrap } from "#lib/api.ts";
import { ObjectComments } from "#lib/comments/object-comments.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import { screensOf } from "./player.svelte.ts";

export interface ProtoReviewClient {
	refine(objectId: string, body: PrototypeAgentBody): Promise<PrototypeAgentResult>;
	implement(objectId: string, body: PrototypeAgentBody): Promise<PrototypeAgentResult>;
	pinsToItems(objectId: string, threadIds: string[]): Promise<PrototypePinItem[]>;
}

export const apiProtoReviewClient: ProtoReviewClient = {
	refine: async (id, body) => (await unwrap(api.POST("/v1/objects/{id}/prototype/refine", { params: { path: { id } }, body }))) as PrototypeAgentResult,
	implement: async (id, body) => (await unwrap(api.POST("/v1/objects/{id}/prototype/implement", { params: { path: { id } }, body }))) as PrototypeAgentResult,
	pinsToItems: async (id, threadIds) => ((await unwrap(api.POST("/v1/objects/{id}/prototype/items", { params: { path: { id } }, body: { threadIds } }))) as { items: PrototypePinItem[] }).items,
};

/** What the review reads of the player. */
export interface ReviewPlayer {
	readonly round: ProtoRound | null;
	readonly t: number;
	readonly duration: number;
	readonly screen: ProtoClip | null;
	seek(ms: number): void;
	pause(): void;
}

/** A comment of the round, as the list, the scrub and the stage draw it. */
export interface ProtoNote {
	thread: CommentThread;
	/** 1, 2… in time order: the number on its pin and its scrub marker. */
	n: number;
	kind: "time" | "pin";
	/** Seconds into the round. */
	at: number | null;
	/** The screen a pin is on, and where (fractions). */
	frameId: string | null;
	x: number | null;
	y: number | null;
	/** The first comment's words. */
	text: string;
	author: string;
}

/** A pin being placed, before its words are sent. */
export interface PendingPin {
	frameId: string;
	x: number;
	y: number;
	at: number;
}

/** One line of a round's Changes: added, changed or removed screens when the round does not say. */
export interface ScreenChange {
	st: "a" | "m" | "d";
	name: string;
	id: string;
}

export type ReviewTab = "comments" | "rounds" | "changes";

/** The round a prototype comment is of, if it says. */
export function roundOfAnchor(anchor: CommentAnchor): number | null {
	return (anchor.kind === "time" || anchor.kind === "frame") && typeof anchor.round === "number" ? anchor.round : null;
}

/** The round's comments (time and pins; a comment naming no round counts in every one), numbered in time order. */
export function notesOf(threads: readonly CommentThread[], round: number | null, showResolved = false): ProtoNote[] {
	const notes = threads
		.filter((t) => (t.anchor.kind === "time" || t.anchor.kind === "frame") && (showResolved || !t.resolved))
		.filter((t) => round === null || roundOfAnchor(t.anchor) === null || roundOfAnchor(t.anchor) === round)
		.map((thread) => {
			const a = thread.anchor;
			const first = thread.comments.find((c) => !c.deleted);
			return {
				thread,
				n: 0,
				kind: a.kind === "time" ? ("time" as const) : ("pin" as const),
				at: a.kind === "time" ? a.at : a.kind === "frame" ? (a.at ?? null) : null,
				frameId: a.kind === "frame" ? a.frameId : null,
				x: a.kind === "frame" ? (a.x ?? null) : null,
				y: a.kind === "frame" ? (a.y ?? null) : null,
				text: first?.body ?? "",
				author: first?.author?.name ?? "Someone",
			};
		})
		.toSorted((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity) || a.thread.createdAt.localeCompare(b.thread.createdAt));
	return notes.map((note, i) => ({ ...note, n: i + 1 }));
}

/** A round's screens against the round before it, by screen id (ids are kept from round to round). */
export function screenChanges(prev: ProtoRound | null, cur: ProtoRound): ScreenChange[] {
	const before = new Map((prev ? screensOf(prev) : []).map((c) => [c.id, c]));
	const now = screensOf(cur);
	const name = (c: ProtoClip) => c.name ?? c.src.split("/").at(-1) ?? c.id;
	const out: ScreenChange[] = [];
	for (const c of now) {
		const was = before.get(c.id);
		if (!was) out.push({ st: "a", name: name(c), id: c.id });
		else if (was.src !== c.src || was.image !== c.image || was.phone !== c.phone || was.durationMs !== c.durationMs) out.push({ st: "m", name: name(c), id: c.id });
	}
	const ids = new Set(now.map((c) => c.id));
	for (const c of before.values()) if (!ids.has(c.id)) out.push({ st: "d", name: name(c), id: c.id });
	return out;
}

/** The rounds, newest first, with their screens, length and open comments. */
export function roundRows(manifest: PrototypeManifestV2 | null, threads: readonly CommentThread[]): { round: number; screens: number; durationMs: number; comments: number; createdAt: string | null; summary: string | null }[] {
	if (!manifest) return [];
	return manifest.rounds
		.map((r) => ({
			round: r.round,
			screens: screensOf(r).length,
			durationMs: Math.max(0, ...r.tracks.flatMap((t) => t.clips.map((c) => c.startMs + c.durationMs))),
			comments: notesOf(threads, r.round).filter((n) => roundOfAnchor(n.thread.anchor) === r.round).length,
			createdAt: r.createdAt ?? null,
			summary: r.changes?.changed[0]?.what ?? null,
		}))
		.toSorted((a, b) => b.round - a.round);
}

export class ProtoReview {
	readonly comments: ObjectComments;
	/** Present mode: the stage full screen, the bar and the comments over it. */
	presenting = $state(false); // ui-state: whether the full-screen view is up (Esc leaves it)
	/** A click on the stage drops a pin. */
	pinning = $state(false);
	pending = $state<PendingPin | null>(null);
	tab = $state<ReviewTab>("comments"); // ui-state: the side panel's tab
	/** Pins chosen to become items. */
	picked = $state<string[]>([]);
	/** `refine`, `implement` or `items` while it is asked. */
	busy = $state<"refine" | "implement" | "items" | null>(null);
	error = $state<string | null>(null);
	prompt = $state(""); // ui-state: the words Refine and Implement add to the comments
	/** What Refine or Implement last made. */
	started = $state.raw<{ kind: "refine" | "implement"; result: PrototypeAgentResult } | null>(null);
	/** Items the last pins → items made, by thread. */
	made = $state.raw<PrototypePinItem[]>([]);

	/** The object the comments are of (null: a canvas block). State, so `enabled` follows it once the page knows it. */
	#objectId = $state<string | null>(null);

	constructor(
		private readonly player: ReviewPlayer,
		private readonly manifest: () => PrototypeManifestV2 | null,
		private readonly client: ProtoReviewClient = apiProtoReviewClient,
		comments: ObjectComments = new ObjectComments(),
	) {
		this.comments = comments;
	}

	/** Whether the prototype takes comments (a bundle's object; not a canvas block's). */
	get enabled(): boolean {
		return this.#objectId !== null;
	}

	get roundNo(): number | null {
		return this.player.round?.round ?? null;
	}

	get notes(): ProtoNote[] {
		return notesOf(this.comments.threads, this.roundNo, this.comments.showResolved);
	}

	/** The markers on the scrub, at their moment (percent of the round). */
	get markers(): { id: string; n: number; x: number; label: string }[] {
		const d = this.player.duration;
		return this.notes.filter((n) => n.at !== null && d > 0).map((n) => ({ id: n.thread.id, n: n.n, x: Math.min(100, ((n.at! * 1000) / d) * 100), label: `${n.n}. ${n.text}` }));
	}

	/** The pins on the screen at the playhead. */
	get pins(): ProtoNote[] {
		const id = this.player.screen?.id;
		return id ? this.notes.filter((n) => n.kind === "pin" && n.frameId === id && n.x !== null && n.y !== null) : [];
	}

	get rounds() {
		return roundRows(this.manifest(), this.comments.threads);
	}

	/** The round's Changes: what it says, or else its screens against the round before. */
	get changes(): { said: ProtoRound["changes"] | null; screens: ScreenChange[] } {
		const m = this.manifest();
		const cur = this.player.round;
		if (!m || !cur) return { said: null, screens: [] };
		const prev = m.rounds.filter((r) => r.round < cur.round).toSorted((a, b) => b.round - a.round)[0] ?? null;
		return { said: cur.changes ?? null, screens: screenChanges(prev, cur) };
	}

	/** Reads the comments of the prototype object; null (a canvas block) clears them. */
	async load(objectId: string | null): Promise<void> {
		this.#objectId = objectId;
		await this.comments.load(objectId);
	}

	dispose(): void {
		this.comments.dispose();
	}

	present(on: boolean): void {
		this.presenting = on;
		if (!on) this.cancelPin();
	}

	setTab(tab: ReviewTab): void {
		this.tab = tab;
	}

	/** Jumps the player to a comment's moment, and opens it. */
	go(threadId: string): void {
		const note = this.notes.find((n) => n.thread.id === threadId);
		if (!note) return;
		if (note.at !== null) this.player.seek(note.at * 1000);
		this.comments.focused = threadId;
	}

	/** Sends the composer's words as a comment at the playhead's moment. */
	commentNow(): Promise<boolean> {
		const at = Math.round(this.player.t / 100) / 10;
		const round = this.roundNo;
		const anchor: CommentAnchor = round ? { kind: "time", at, round } : { kind: "time", at };
		return this.comments.start(anchor, "new:time");
	}

	setPinning(on: boolean): void {
		this.pinning = on;
		if (!on) this.pending = null;
		else this.player.pause();
	}

	/** A click on the stage at (x, y), as fractions: where the pin goes. */
	dropPin(x: number, y: number): void {
		const screen = this.player.screen;
		if (!this.pinning || !screen) return;
		this.pending = { frameId: screen.id, x: clamp(x), y: clamp(y), at: Math.round(this.player.t / 100) / 10 };
	}

	cancelPin(): void {
		this.pending = null;
		this.pinning = false;
	}

	/** Sends the pin's words: a thread on the screen at the point. */
	async savePin(): Promise<boolean> {
		const p = this.pending;
		if (!p) return false;
		const round = this.roundNo;
		const anchor: CommentAnchor = { kind: "frame", frameId: p.frameId, x: p.x, y: p.y, at: p.at, ...(round ? { round } : {}) };
		const ok = await this.comments.start(anchor, "new:pin");
		if (ok) this.cancelPin();
		return ok;
	}

	togglePick(threadId: string): void {
		this.picked = this.picked.includes(threadId) ? this.picked.filter((id) => id !== threadId) : [...this.picked, threadId];
	}

	/** Every open comment of the round, picked or not. */
	pickAll(on: boolean): void {
		this.picked = on ? this.notes.filter((n) => !n.thread.resolved).map((n) => n.thread.id) : [];
	}

	/** Makes an item of each picked comment. */
	async makeItems(): Promise<boolean> {
		const id = this.#objectId;
		if (!id || !this.picked.length) return false;
		return this.#run("items", async () => {
			this.made = await this.client.pinsToItems(id, this.picked);
			this.picked = [];
		});
	}

	/** Asks an agent for the next round (refine) or to build this one (implement). */
	ask(kind: "refine" | "implement"): Promise<boolean> {
		const id = this.#objectId;
		if (!id) return Promise.resolve(false);
		const body: PrototypeAgentBody = { ...(this.roundNo ? { round: this.roundNo } : {}), ...(this.prompt.trim() ? { prompt: this.prompt.trim() } : {}) };
		return this.#run(kind, async () => {
			this.started = { kind, result: await this.client[kind](id, body) };
			this.prompt = "";
		});
	}

	/** Keys in present mode: Esc leaves (or drops a pin being placed), C comments here, P places a pin. */
	key(e: KeyboardEvent): boolean {
		if (!this.presenting) return false;
		if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable=true]")) {
			if (e.key === "Escape" && this.pending) {
				this.cancelPin();
				return true;
			}
			return false;
		}
		if (e.key === "Escape") {
			if (this.pinning) this.cancelPin();
			else this.present(false);
		} else if (e.key === "p") this.setPinning(!this.pinning);
		else return false;
		e.preventDefault();
		return true;
	}

	async #run(kind: "refine" | "implement" | "items", work: () => Promise<void>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = kind;
		this.error = null;
		try {
			await work();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
