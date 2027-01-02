/**
 * A prototype's review (A46, A47), beside its viewer (`ViewerState`): the round's comments on its items (a whole item,
 * a point on it or an area: a `frame` anchor with `round`), Comment mode, the rounds and what each changed, Refine and
 * Implement (an agent's item each), and an item made from a comment. Comments are the prototype object's
 * (`ObjectComments`); Refine, Implement and the items go through `/v1/objects/{id}/prototype/*`. A prototype made before
 * bundles has no object: it takes no comments.
 */
import type { CommentAnchor, CommentThread, PrototypeAgentBody, PrototypeAgentResult, PrototypePinItem } from "@yard/shared/contract";
import type { ProtoClip, ProtoRound, PrototypeManifestV2 } from "@yard/shared/objects";
import { api, unwrap } from "#lib/api.ts";
import { ObjectComments } from "#lib/comments/object-comments.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import type { StageArea } from "./stage-view.svelte.ts";
import { clipName, itemsOf, screensOf } from "./viewer.svelte.ts";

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

/** What the review reads and moves of the viewer. */
export interface ReviewViewer {
	readonly round: ProtoRound | null;
	readonly item: ProtoClip | null;
	setRound(n: number): void;
	select(id: string): void;
}

/** A comment of the round, as the list and the stage draw it. */
export interface ProtoNote {
	thread: CommentThread;
	/** 1, 2… as they were written: its number in the list and on the stage, which does not change when another goes. */
	n: number;
	/** The item it is on (null: the round as a whole), and what that is called. */
	itemId: string | null;
	itemName: string | null;
	/** Where on it; null: the whole item. */
	area: StageArea | null;
	/** The first comment's words. */
	text: string;
	author: string;
}

/** A comment being placed, before its words are sent. */
export interface PendingNote extends StageArea {
	itemId: string;
	round: number;
}

/** One line of a round's Changes: added, changed or removed screens when the round does not say. */
export interface ScreenChange {
	st: "a" | "m" | "d";
	name: string;
	id: string;
}

export interface RoundRow {
	round: number;
	screens: number;
	comments: number;
	createdAt: string | null;
	/** What it changed first, when it says. */
	summary: string | null;
}

export type ReviewTab = "comments" | "rounds" | "details";

/** The draft of a comment being placed, and the one on the whole item. */
export const PLACED = "new:placed";
export const WHOLE = "new:whole";

/** The round a prototype comment is of, if it says. */
export function roundOfAnchor(anchor: CommentAnchor): number | null {
	return (anchor.kind === "time" || anchor.kind === "frame") && typeof anchor.round === "number" ? anchor.round : null;
}

/** The item an anchor is on: its frame, or for an older comment on a moment of the round, the screen shown then. */
function itemOfAnchor(anchor: CommentAnchor, round: ProtoRound): string | null {
	if (anchor.kind === "frame") return anchor.frameId;
	if (anchor.kind !== "time") return null;
	const screens = screensOf(round);
	return (screens.findLast((c) => c.startMs <= anchor.at * 1000) ?? screens[0])?.id ?? null;
}

/** The round's comments (one that names no round counts in every one), numbered as they were written. */
export function notesOf(threads: readonly CommentThread[], round: ProtoRound | null, showResolved = false): ProtoNote[] {
	if (!round) return [];
	const names = new Map(itemsOf(round).map((c) => [c.id, clipName(c)]));
	return threads
		.filter((t) => t.anchor.kind === "time" || t.anchor.kind === "frame")
		.filter((t) => (roundOfAnchor(t.anchor) ?? round.round) === round.round)
		.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
		.map((thread, i) => {
			const a = thread.anchor;
			const first = thread.comments.find((c) => !c.deleted);
			const itemId = itemOfAnchor(a, round);
			return {
				thread,
				n: i + 1,
				itemId,
				itemName: itemId ? (names.get(itemId) ?? itemId) : null,
				area: a.kind === "frame" && a.x !== undefined && a.y !== undefined ? { x: a.x, y: a.y, ...(a.w && a.h ? { w: a.w, h: a.h } : {}) } : null,
				text: first?.body ?? "",
				author: first?.author?.name ?? "Someone",
			};
		})
		.filter((n) => showResolved || !n.thread.resolved);
}

/** A round's screens against the round before it, by screen id (ids are kept from round to round). */
export function screenChanges(prev: ProtoRound | null, cur: ProtoRound): ScreenChange[] {
	const before = new Map((prev ? screensOf(prev) : []).map((c) => [c.id, c]));
	const now = screensOf(cur);
	const out: ScreenChange[] = [];
	for (const c of now) {
		const was = before.get(c.id);
		if (!was) out.push({ st: "a", name: clipName(c), id: c.id });
		else if (was.src !== c.src || was.image !== c.image || was.phone !== c.phone) out.push({ st: "m", name: clipName(c), id: c.id });
	}
	const ids = new Set(now.map((c) => c.id));
	for (const c of before.values()) if (!ids.has(c.id)) out.push({ st: "d", name: clipName(c), id: c.id });
	return out;
}

/** The rounds, newest first, with their screens and open comments. */
export function roundRows(manifest: PrototypeManifestV2 | null, threads: readonly CommentThread[]): RoundRow[] {
	if (!manifest) return [];
	return manifest.rounds
		.map((r) => ({
			round: r.round,
			screens: screensOf(r).length,
			comments: threads.filter((t) => !t.resolved && roundOfAnchor(t.anchor) === r.round).length,
			createdAt: r.createdAt ?? null,
			summary: r.changes?.changed[0]?.what ?? null,
		}))
		.toSorted((a, b) => b.round - a.round);
}

export class ProtoReview {
	readonly comments: ObjectComments;
	/** Comment mode: a press on the screen places a comment, a drag marks an area. */
	commenting = $state(false);
	pending = $state.raw<PendingNote | null>(null);
	tab = $state<ReviewTab>("comments"); // ui-state: the side column's tab
	/** What is asked for just now: `refine`, `implement`, or `item:<thread>`. */
	busy = $state<string | null>(null);
	error = $state<string | null>(null);
	prompt = $state(""); // ui-state: the words Refine and Implement add to the comments
	/** What Refine or Implement last made. */
	started = $state.raw<{ kind: "refine" | "implement"; result: PrototypeAgentResult } | null>(null);
	#made = $state.raw<Record<string, string>>({});
	/** The items made from comments, by thread: made here, or said in the thread by the API ("Made AL-2: …"). */
	get made(): Record<string, string> {
		const said = this.comments.threads.flatMap((t) => {
			const key = t.comments.slice(1).map((c) => /^Made ([A-Z][A-Z0-9]*-\d+): /.exec(c.body)?.[1]).findLast(Boolean);
			return key ? [[t.id, key] as const] : [];
		});
		return { ...Object.fromEntries(said), ...this.#made };
	}

	/** The object the comments are of. State, so `enabled` follows it once the page knows it. */
	#objectId = $state<string | null>(null);

	constructor(
		private readonly viewer: ReviewViewer,
		private readonly manifest: () => PrototypeManifestV2 | null,
		private readonly client: ProtoReviewClient = apiProtoReviewClient,
		comments: ObjectComments = new ObjectComments(),
	) {
		this.comments = comments;
	}

	/** Whether the prototype takes comments (it is a bundle). */
	get enabled(): boolean {
		return this.#objectId !== null;
	}

	readonly notes = $derived.by(() => notesOf(this.comments.threads, this.viewer.round, this.comments.showResolved));
	readonly rounds = $derived.by(() => roundRows(this.manifest(), this.comments.threads));
	/** Open comments of the round looked at: what Refine works from. */
	readonly open = $derived(this.notes.filter((n) => !n.thread.resolved).length);
	readonly resolvedCount = $derived.by(() => notesOf(this.comments.threads, this.viewer.round, true).filter((n) => n.thread.resolved).length);

	/** The comments with a place on an item of the round. */
	pinsOn(itemId: string): ProtoNote[] {
		return this.notes.filter((n) => n.itemId === itemId && n.area !== null);
	}

	/** Open comments per item, for the strip. */
	readonly countOf = $derived.by(() => {
		const out: Record<string, number> = {};
		for (const n of this.notes) if (n.itemId && !n.thread.resolved) out[n.itemId] = (out[n.itemId] ?? 0) + 1;
		return out;
	});

	/** The round's Changes: what it says, and its screens against the round before. */
	get changes(): { said: ProtoRound["changes"] | null; screens: ScreenChange[] } {
		const m = this.manifest();
		const cur = this.viewer.round;
		if (!m || !cur) return { said: null, screens: [] };
		const prev = m.rounds.filter((r) => r.round < cur.round).toSorted((a, b) => b.round - a.round)[0] ?? null;
		return { said: cur.changes ?? null, screens: prev ? screenChanges(prev, cur) : [] };
	}

	/** Reads the comments of the prototype object; null clears them. */
	async load(objectId: string | null): Promise<void> {
		this.#objectId = objectId;
		this.commenting = false;
		this.pending = null;
		this.started = null;
		await this.comments.load(objectId);
	}

	dispose(): void {
		this.comments.dispose();
	}

	/** Shows a comment: its round, its item, and it open in the list. Null when it is not here. */
	go(threadId: string): ProtoNote | null {
		const thread = this.comments.threads.find((t) => t.id === threadId);
		if (!thread) return null;
		if (thread.resolved) this.comments.showResolved = true;
		const round = roundOfAnchor(thread.anchor);
		if (round !== null && round !== this.viewer.round?.round) this.viewer.setRound(round);
		const note = this.notes.find((n) => n.thread.id === threadId) ?? null;
		if (!note) return null;
		if (note.itemId && note.itemId !== this.viewer.item?.id) this.viewer.select(note.itemId);
		this.tab = "comments";
		this.comments.focused = threadId;
		return note;
	}

	setCommenting(on: boolean): void {
		this.commenting = on && this.enabled;
		if (!this.commenting) this.pending = null;
	}

	/** A point or an area of the item looked at was marked: its words are asked for. */
	place(area: StageArea): void {
		const item = this.viewer.item;
		const round = this.viewer.round;
		if (!this.commenting || !item || !round) return;
		this.comments.focused = null;
		this.pending = { ...area, itemId: item.id, round: round.round };
	}

	/** Esc: first the comment being placed, then Comment mode. False when there was neither. */
	escape(): boolean {
		if (this.pending) this.pending = null;
		else if (this.commenting) this.setCommenting(false);
		else return false;
		return true;
	}

	/** Sends the placed comment; Comment mode stays on for the next one. */
	async savePlaced(): Promise<boolean> {
		const p = this.pending;
		if (!p) return false;
		const area = p.w && p.h ? { w: p.w, h: p.h } : {};
		const ok = await this.comments.start({ kind: "frame", frameId: p.itemId, x: p.x, y: p.y, ...area, round: p.round }, PLACED);
		if (ok && this.pending === p) this.pending = null;
		return ok;
	}

	/** Sends the list's words as a comment on the whole item looked at. */
	saveWhole(): Promise<boolean> {
		const item = this.viewer.item;
		const round = this.viewer.round;
		if (!item || !round) return Promise.resolve(false);
		return this.comments.start({ kind: "frame", frameId: item.id, round: round.round }, WHOLE);
	}

	/** Makes an item of a comment (the same one again when it has one). */
	makeItem(threadId: string): Promise<boolean> {
		const id = this.#objectId;
		if (!id) return Promise.resolve(false);
		return this.#run(`item:${threadId}`, async () => {
			const items = await this.client.pinsToItems(id, [threadId]);
			this.#made = { ...this.#made, ...Object.fromEntries(items.map((i) => [i.threadId, i.key])) };
		});
	}

	/** Asks an agent for the next round (refine) or to build this one (implement). */
	ask(kind: "refine" | "implement"): Promise<boolean> {
		const id = this.#objectId;
		if (!id) return Promise.resolve(false);
		const round = this.viewer.round?.round;
		const body: PrototypeAgentBody = { ...(round ? { round } : {}), ...(this.prompt.trim() ? { prompt: this.prompt.trim() } : {}) };
		return this.#run(kind, async () => {
			this.started = { kind, result: await this.client[kind](id, body) };
			this.prompt = "";
		});
	}

	async #run(what: string, work: () => Promise<void>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = what;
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
