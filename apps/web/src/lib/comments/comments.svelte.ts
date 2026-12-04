/**
 * The comment threads of one canvas (the workspace's, or a project's canvas and spec), or of one thing (`ref`: a
 * task, cycle or calendar entry, which has no canvas). Loaded once and kept current from the workspace channel
 * (`comment.thread`), so a block's badge and an open thread change as people write.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { CommentAttachments, type CommentAttachmentsOptions } from "./comment-attachments.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/format/nav.ts";

export type CommentThread = components["schemas"]["CommentThread"];
export type CommentAnchor = CommentThread["anchor"];

export class CommentsState {
	threads = $state.raw<CommentThread[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	busy = $state<string | null>(null);
	/** The block whose threads are open beside it, and where to hang them. */
	open = $state.raw<{ blockId: string; anchor: HTMLElement } | null>(null);
	/** What is being typed: a new thread on the open block, or an answer in a thread (by its id). */
	drafts = $state<Record<string, string>>({});
	/** What each draft attaches, by the same key; made when a field first shows. */
	readonly #files = new Map<string, CommentAttachments>();
	#off: (() => void) | null = null;

	constructor(
		readonly workspaceId: string,
		/** A project's slug; null for the workspace canvas. */
		readonly container: string | null,
		private readonly attach: Pick<CommentAttachmentsOptions, "toast" | "sheetId"> = { toast: () => {} },
		/** Only the threads on this thing (`task:<id>`), read with `?ref=` whatever canvas they were started from. */
		readonly ref: string | null = null,
	) {}

	/** The attachments of the draft kept under `key` (a thread's id, or the key of a thread being started). */
	filesOf(key: string, self?: string): CommentAttachments {
		let files = this.#files.get(key);
		if (!files) this.#files.set(key, (files = new CommentAttachments({ ...this.attach, workspaceId: () => this.workspaceId, self: () => self })));
		return files;
	}

	start(): () => void {
		this.#off ??= hub.subscribe(`ws:${this.workspaceId}`, (event) => {
			if (event.name !== "comment.thread") return;
			const payload = event.payload as CommentThread | { id: string; deleted: true };
			if ("deleted" in payload) this.threads = this.threads.filter((t) => t.id !== payload.id);
			else if (this.#mine(payload)) this.#put(payload);
		});
		void this.load();
		return () => this.dispose();
	}

	dispose(): void {
		this.#off?.();
		this.#off = null;
	}

	async load(): Promise<void> {
		try {
			this.threads = (await unwrap(api.GET("/v1/workspaces/{ws}/comments", { params: { path: { ws: this.workspaceId }, query: this.ref ? { ref: this.ref } : this.container ? { container: this.container } : {} } }))).threads as CommentThread[];
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** A thread belongs here when it is on this canvas: the workspace's (no project) or this project's. */
	#mine(thread: CommentThread): boolean {
		if (this.ref) return thread.workspaceId === this.workspaceId && this.#onRef(thread);
		return thread.workspaceId === this.workspaceId && (this.container ? thread.containerId !== null : thread.containerId === null);
	}

	/** A thread on `ref`: on the thing itself, or on a passage of it when it is a doc. */
	#onRef(thread: CommentThread): boolean {
		const docId = this.ref?.startsWith("doc:") ? this.ref.slice(4) : null;
		return (thread.anchor.kind === "entity" && thread.anchor.ref === this.ref) || (docId !== null && thread.anchor.kind === "text" && thread.anchor.doc === "doc" && thread.anchor.docId === docId);
	}

	#put(thread: CommentThread): void {
		this.threads = this.threads.some((t) => t.id === thread.id) ? this.threads.map((t) => (t.id === thread.id ? thread : t)) : [thread, ...this.threads];
	}

	/** Open threads by block, for the badges. */
	readonly openByBlock = $derived(
		this.threads.reduce((map, t) => {
			if (!t.resolved && t.anchor.kind === "block") map.set(t.anchor.blockId, (map.get(t.anchor.blockId) ?? 0) + 1);
			return map;
		}, new Map<string, number>()),
	);

	/** Threads on passages of the spec (`doc: "spec"`), open ones first. */
	readonly specThreads = $derived(this.threads.filter((t) => t.anchor.kind === "text" && t.anchor.doc === "spec").sort((a, b) => Number(a.resolved) - Number(b.resolved) || a.createdAt.localeCompare(b.createdAt)));

	/** The threads on one thing (`doc:<id>`, `task:<id>`): on the thing itself, and on passages of a doc. */
	threadsOn(key: string): CommentThread[] {
		const docId = key.startsWith("doc:") ? key.slice(4) : null;
		return this.threads
			.filter((t) => (t.anchor.kind === "entity" && t.anchor.ref === key) || (docId !== null && t.anchor.kind === "text" && t.anchor.doc === "doc" && t.anchor.docId === docId))
			.sort((a, b) => Number(a.resolved) - Number(b.resolved) || a.createdAt.localeCompare(b.createdAt));
	}

	/** The passage a new spec comment is about: the text selected in the spec when "Comment" was pressed. */
	specQuote = $state<string | null>(null);

	/** Takes the text selected inside `root` as the passage to comment on. False when nothing there is selected. */
	quoteSelection(root: HTMLElement | null): boolean {
		const selection = typeof window === "undefined" ? null : window.getSelection();
		const text = selection && !selection.isCollapsed && root && selection.anchorNode && root.contains(selection.anchorNode) ? selection.toString().trim() : "";
		if (!text) return false;
		this.specQuote = text.slice(0, 300);
		return true;
	}

	threadsOfBlock(blockId: string): CommentThread[] {
		return this.threads.filter((t) => t.anchor.kind === "block" && t.anchor.blockId === blockId).sort((a, b) => Number(a.resolved) - Number(b.resolved) || a.createdAt.localeCompare(b.createdAt));
	}

	show(blockId: string, anchor: HTMLElement): void {
		this.open = this.open?.blockId === blockId ? null : { blockId, anchor };
	}

	async startThread(anchor: CommentAnchor, key: string): Promise<boolean> {
		const body = (this.drafts[key] ?? "").trim();
		const files = this.filesOf(key);
		const attachments = files.ready();
		if (!attachments || (!body && !attachments.length)) return false;
		return this.#run(`start:${key}`, async () => {
			const thread = (await unwrap(api.POST("/v1/workspaces/{ws}/comments", { params: { path: { ws: this.workspaceId } }, body: { anchor, body, attachments, ...(this.container ? { container: this.container } : {}) } }))) as CommentThread;
			this.#put(thread);
			this.drafts = { ...this.drafts, [key]: "" };
			files.clear();
		});
	}

	async reply(threadId: string): Promise<boolean> {
		const body = (this.drafts[threadId] ?? "").trim();
		const files = this.filesOf(threadId);
		const attachments = files.ready();
		if (!attachments || (!body && !attachments.length)) return false;
		return this.#run(`reply:${threadId}`, async () => {
			this.#put((await unwrap(api.POST("/v1/comment-threads/{id}/comments", { params: { path: { id: threadId } }, body: { body, attachments } }))) as CommentThread);
			this.drafts = { ...this.drafts, [threadId]: "" };
			files.clear();
		});
	}

	setResolved(threadId: string, resolved: boolean): Promise<boolean> {
		return this.#run(`resolve:${threadId}`, async () => {
			const path = { params: { path: { id: threadId } } };
			this.#put((resolved ? await unwrap(api.POST("/v1/comment-threads/{id}/resolve", path)) : await unwrap(api.POST("/v1/comment-threads/{id}/reopen", path))) as CommentThread);
		});
	}

	remove(commentId: string): Promise<boolean> {
		return this.#run(`remove:${commentId}`, async () => {
			await unwrap(api.DELETE("/v1/comments/{id}", { params: { path: { id: commentId } } }));
			await this.load();
		});
	}

	async #run(action: string, work: () => Promise<void>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = action;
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
