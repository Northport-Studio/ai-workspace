/**
 * The comment threads of one canvas (the workspace's, or a project's canvas and spec). Loaded once and kept
 * current from the workspace channel (`comment.thread`), so a block's badge and an open thread change as
 * people write.
 *
 * A private workspace's comments say nothing to the API: their text (and a thread's quoted passage) goes to the
 * workspace's runner over its direct session (`comment.stash`), and is read back from there (`comment.read`).
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { directSession } from "#lib/realtime/direct-session.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/state/nav.ts";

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
	#off: (() => void) | null = null;
	/** Private workspace: comments' text and quoted passages as the runner keeps them, by comment id and version. */
	#kept = new Map<string, { body: string; quote: string | null }>();

	constructor(
		readonly workspaceId: string,
		/** A project's slug; null for the workspace canvas. */
		readonly container: string | null,
	) {}

	start(): () => void {
		this.#off ??= hub.subscribe(`ws:${this.workspaceId}`, (event) => {
			if (event.name !== "comment.thread") return;
			const payload = event.payload as CommentThread | { id: string; deleted: true };
			if ("deleted" in payload) this.threads = this.threads.filter((t) => t.id !== payload.id);
			else if (this.#mine(payload)) void this.#fill([payload]).then(([thread]) => this.#put(thread!), () => this.#put(payload));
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
			const { threads } = await unwrap(api.GET("/v1/workspaces/{ws}/comments", { params: { path: { ws: this.workspaceId }, query: this.container ? { container: this.container } : {} } }));
			this.threads = await this.#fill(threads as CommentThread[]);
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** Puts the runner's text into comments kept there (each version read once). */
	async #fill(threads: CommentThread[]): Promise<CommentThread[]> {
		const client = directSession(this.workspaceId);
		const key = (c: { id: string; editedAt: string | null }) => `${c.id}@${c.editedAt ?? ""}`;
		const kept = threads.flatMap((t) => t.comments.filter((c) => c.onRunner && !c.deleted));
		if (!client || !kept.length) return threads;
		const wanted = kept.filter((c) => !this.#kept.has(key(c)));
		if (wanted.length) {
			const { comments } = await client.call<{ comments: { id: string; body: string; quote: string | null }[] }>("comment.read", { workspaceId: this.workspaceId, ids: wanted.map((c) => c.id) });
			for (const c of comments) {
				const asked = wanted.find((w) => w.id === c.id);
				if (asked) this.#kept.set(key(asked), { body: c.body, quote: c.quote });
			}
		}
		return threads.map((t) => {
			const texts = t.comments.map((c) => (c.onRunner ? this.#kept.get(key(c)) : undefined));
			const quote = texts[0]?.quote;
			return {
				...t,
				anchor: t.anchor.kind === "text" && quote ? { ...t.anchor, quote } : t.anchor,
				comments: t.comments.map((c, i) => (texts[i] ? { ...c, body: texts[i]!.body } : c)),
			};
		});
	}

	/** In a private workspace the text goes to the runner, and the API is told where it is. */
	async #said(body: string, quote?: string): Promise<{ body: string } | { ref: string }> {
		const client = directSession(this.workspaceId);
		if (!client) return { body };
		const { ref } = await client.call<{ ref: string }>("comment.stash", { workspaceId: this.workspaceId, body, ...(quote ? { quote } : {}) });
		return { ref };
	}

	/** A thread belongs here when it is on this canvas: the workspace's (no project) or this project's. */
	#mine(thread: CommentThread): boolean {
		return thread.workspaceId === this.workspaceId && (this.container ? thread.containerId !== null : thread.containerId === null);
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
		if (!body) return false;
		return this.#run(`start:${key}`, async () => {
			const said = await this.#said(body, anchor.kind === "text" ? anchor.quote : undefined);
			const sent = "ref" in said && anchor.kind === "text" ? { ...anchor, quote: "" } : anchor;
			const thread = (await unwrap(api.POST("/v1/workspaces/{ws}/comments", { params: { path: { ws: this.workspaceId } }, body: { anchor: sent, ...said, ...(this.container ? { container: this.container } : {}) } }))) as CommentThread;
			this.#put((await this.#fill([thread]))[0]!);
			this.drafts = { ...this.drafts, [key]: "" };
		});
	}

	async reply(threadId: string): Promise<boolean> {
		const body = (this.drafts[threadId] ?? "").trim();
		if (!body) return false;
		return this.#run(`reply:${threadId}`, async () => {
			const thread = (await unwrap(api.POST("/v1/comment-threads/{id}/comments", { params: { path: { id: threadId } }, body: await this.#said(body) }))) as CommentThread;
			this.#put((await this.#fill([thread]))[0]!);
			this.drafts = { ...this.drafts, [threadId]: "" };
		});
	}

	setResolved(threadId: string, resolved: boolean): Promise<boolean> {
		return this.#run(`resolve:${threadId}`, async () => {
			const path = { params: { path: { id: threadId } } };
			const thread = (resolved ? await unwrap(api.POST("/v1/comment-threads/{id}/resolve", path)) : await unwrap(api.POST("/v1/comment-threads/{id}/reopen", path))) as CommentThread;
			this.#put((await this.#fill([thread]))[0]!);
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
