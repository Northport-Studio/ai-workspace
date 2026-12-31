/**
 * The comment threads on one object (F50, DM16): an item, a doc, a file, a prototype, a run. Read from
 * `/v1/objects/{id}/comments` (an item's `itm_…` id works too) and kept current from its project's channel
 * (`comment.thread`). New threads start on the whole object or at a place in it (`anchors.ts`: lines, a passage, a
 * point, a cell); answers, Resolve, Reopen and Delete go through the thread routes. Each draft keeps what it attaches
 * (`CommentAttachments`: uploads with progress, files from Files, docs). The right panel's Comments tab and the Files
 * inspector both draw one of these.
 */
import { COMMENT_REACTIONS, type CommentAnchor, type CommentAttachmentDto, type CommentReactionId, type CommentThread } from "@yard/shared/contract";
import type { WorkRef } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { hub } from "#lib/realtime/hub.ts";
import { CommentAttachments, type CommentAttachmentsOptions } from "./comment-attachments.svelte.ts";

export interface ObjectCommentsList {
	threads: CommentThread[];
	/** The object's own id (asked by an item's id, it is the item's object). */
	objectId?: string;
	/** Its project: where the comments' uploads go. */
	projectId?: string | null;
}

export interface ObjectCommentsClient {
	list(objectId: string): Promise<ObjectCommentsList>;
	start(objectId: string, body: { anchor: CommentAnchor; body: string; attachments: CommentAttachmentDto[] }): Promise<CommentThread>;
	reply(threadId: string, body: { body: string; attachments: CommentAttachmentDto[] }): Promise<CommentThread>;
	resolve(threadId: string, resolved: boolean): Promise<CommentThread>;
	remove(commentId: string): Promise<void>;
	/** Gives the reader's reaction to a comment, or takes it back. */
	react?(commentId: string, reaction: CommentReactionId): Promise<CommentThread>;
	/** Mutes the thread for the reader, or unmutes it. */
	mute?(threadId: string, muted: boolean): Promise<CommentThread>;
	/** Makes an item in project `projectId`; answers with its key ("ENG-12"). */
	makeItem?(projectId: string, item: { title: string; body: string }): Promise<{ key: string }>;
	/** Live changes on a project's channel; returns how to stop. */
	subscribe?(projectId: string, on: (payload: CommentThread | { id: string; deleted: true }) => void): () => void;
}

export const apiObjectCommentsClient: ObjectCommentsClient = {
	list: async (id) => (await unwrap(api.GET("/v1/objects/{id}/comments", { params: { path: { id } } }))) as ObjectCommentsList,
	start: async (id, body) => (await unwrap(api.POST("/v1/objects/{id}/comments", { params: { path: { id } }, body }))) as CommentThread,
	reply: async (id, body) => (await unwrap(api.POST("/v1/comment-threads/{id}/comments", { params: { path: { id } }, body }))) as CommentThread,
	resolve: async (id, resolved) => {
		const path = { params: { path: { id } } };
		return (resolved ? await unwrap(api.POST("/v1/comment-threads/{id}/resolve", path)) : await unwrap(api.POST("/v1/comment-threads/{id}/reopen", path))) as CommentThread;
	},
	remove: async (id) => {
		await unwrap(api.DELETE("/v1/comments/{id}", { params: { path: { id } } }));
	},
	react: async (id, reaction) => (await unwrap(api.POST("/v1/comments/{id}/reactions", { params: { path: { id } }, body: { reaction } }))) as CommentThread,
	mute: async (id, muted) => (await unwrap(api.PUT("/v1/comment-threads/{id}/mute", { params: { path: { id } }, body: { muted } }))) as CommentThread,
	makeItem: async (project, { title, body }) => {
		const item = await unwrap(api.POST("/v1/projects/{project}/items", { params: { path: { project } }, body: { title, body } }));
		return { key: item.key };
	},
	subscribe: (projectId, on) =>
		hub.subscribe(`ws:${projectId}`, (event) => {
			if (event.name === "comment.thread") on(event.payload as CommentThread | { id: string; deleted: true });
		}),
};

/** The key of the draft of a thread being started on the object as a whole. */
export const NEW_THREAD = "new";

export interface ObjectCommentsOptions extends Pick<CommentAttachmentsOptions, "toast"> {
	/** Says what was done ("Made ENG-12", "Link copied"). */
	notify?: (text: string) => void;
	/** Puts text on the clipboard; the browser's by default. */
	copy?: (text: string) => Promise<void>;
	/** The link to a thread; by default this page with `?comment=<thread>`. */
	linkOf?: (threadId: string) => string | null;
}

/** An item's title from a comment: its first line that says something, at most 200 characters. */
export function itemTitle(body: string): string {
	const line = body.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
	return (line.length > 200 ? `${line.slice(0, 199)}…` : line) || "From a comment";
}

/** This page, with `?comment=<thread>` (the query a comment notification opens a thread with). */
function threadLink(threadId: string): string | null {
	if (typeof location === "undefined") return null;
	const url = new URL(location.href);
	url.searchParams.set("comment", threadId);
	return url.toString();
}

export class ObjectComments {
	/** The object asked for (an object id, or an item's id). */
	ref = $state<string | null>(null);
	/** The object's own id, once read. */
	objectId = $state<string | null>(null);
	projectId = $state<string | null>(null);
	threads = $state.raw<CommentThread[]>([]);
	loading = $state(false);
	error = $state<string | null>(null);
	/** What is being done: `start:<key>`, `reply:<thread>`, `resolve:<thread>`, `remove:<comment>`. */
	busy = $state<string | null>(null);
	/** What is being typed: `new` (the whole object), `new:<anchor key>` (a place), or a thread's id. */
	drafts = $state<Record<string, string>>({});
	/** Resolved threads are listed too. */
	showResolved = $state(false);
	/**
	 * The Open / Resolved filter (a doc's or a photo's comments, A29, A40): only the open threads or only the resolved
	 * ones. Null: open ones, with resolved ones after them while `showResolved`.
	 */
	only = $state<"open" | "resolved" | null>(null);
	/** A new thread waiting for its first words at a place (a passage picked, a pin put down): its draft is `new:<key>`. */
	pending = $state.raw<{ anchor: CommentAnchor; key: string; label: string } | null>(null);
	/** The thread open beside its marker (or first in the list). */
	focused = $state<string | null>(null);

	readonly #client: ObjectCommentsClient;
	readonly #attach: Pick<CommentAttachmentsOptions, "toast">;
	readonly #options: ObjectCommentsOptions;
	readonly #files = new Map<string, CommentAttachments>();
	#off: (() => void) | null = null;

	constructor(client: ObjectCommentsClient = apiObjectCommentsClient, options: ObjectCommentsOptions = { toast: () => {} }) {
		this.#client = client;
		this.#attach = { toast: options.toast };
		this.#options = options;
	}

	/** What the threads offer besides answering: reactions, Mute, Make item (the client can), Copy link (always). */
	get offers(): { react: boolean; mute: boolean; makeItem: boolean } {
		return { react: !!this.#client.react, mute: !!this.#client.mute, makeItem: !!this.#client.makeItem && !!this.projectId };
	}

	/** Gives the reader's `reaction` to comment `commentId` in thread `threadId`, or takes it back. */
	react(threadId: string, commentId: string, reaction: string): Promise<boolean> {
		const client = this.#client;
		if (!client.react || !(COMMENT_REACTIONS as readonly string[]).includes(reaction)) return Promise.resolve(false);
		return this.#run(`react:${threadId}`, async () => this.#put(await client.react!(commentId, reaction as CommentReactionId)));
	}

	/** Mutes thread `threadId` for the reader (its replies and mentions stop notifying them), or unmutes it. */
	setMuted(threadId: string, muted: boolean): Promise<boolean> {
		const client = this.#client;
		if (!client.mute) return Promise.resolve(false);
		return this.#run(`mute:${threadId}`, async () => {
			this.#put(await client.mute!(threadId, muted));
			this.#options.notify?.(muted ? "Thread muted" : "Thread unmuted");
		});
	}

	/**
	 * Makes an item in the object's project from a comment (`commentId`) or the thread's first one (null): its first
	 * line is the title, its words and a link back to the thread the description. Tells the new key.
	 */
	makeItem(threadId: string, commentId: string | null): Promise<boolean> {
		const client = this.#client;
		const thread = this.threads.find((t) => t.id === threadId);
		const from = thread?.comments.find((c) => !c.deleted && (commentId ? c.id === commentId : true));
		const project = this.projectId ?? thread?.workspaceId ?? null;
		if (!client.makeItem || !from || !project) return Promise.resolve(false);
		return this.#run(`item:${threadId}`, async () => {
			const link = this.#options.linkOf?.(threadId) ?? threadLink(threadId);
			const body = [from.body.trim(), link ? `From [a comment by ${from.author?.name ?? "someone"}](${link})` : ""].filter(Boolean).join("\n\n");
			const { key } = await client.makeItem!(project, { title: itemTitle(from.body), body });
			this.#options.notify?.(`Made ${key}`);
		});
	}

	/** Copies the link to thread `threadId`: the page it is on, with `?comment=` to open it. */
	async copyLink(threadId: string): Promise<boolean> {
		const link = this.#options.linkOf?.(threadId) ?? threadLink(threadId);
		if (!link) return false;
		try {
			await (this.#options.copy ?? ((text: string) => navigator.clipboard.writeText(text)))(link);
			this.#options.notify?.("Link copied");
			return true;
		} catch {
			this.#options.toast("Could not copy the link.");
			return false;
		}
	}

	readonly open = $derived(this.threads.filter((t) => !t.resolved));
	readonly resolvedCount = $derived(this.threads.length - this.open.length);
	/** What the list shows: open threads first, oldest first within each. */
	readonly shown = $derived(
		(this.only === "resolved" ? this.threads.filter((t) => t.resolved) : this.only === "open" || !this.showResolved ? this.open : this.threads).toSorted(
			(a, b) => Number(a.resolved) - Number(b.resolved) || a.createdAt.localeCompare(b.createdAt),
		),
	);

	/** Starts a comment at `anchor`: the box for it opens, with `label` ("“the passage”", "Pin 3") above it. */
	place(anchor: CommentAnchor, key: string, label: string): void {
		this.pending = { anchor, key, label };
		this.only = this.only === "resolved" ? "open" : this.only;
	}

	/** Sends the pending place's draft as a new thread there. */
	async startPending(): Promise<boolean> {
		const at = this.pending;
		if (!at) return false;
		const ok = await this.start(at.anchor, `new:${at.key}`);
		if (ok && this.pending === at) this.pending = null;
		return ok;
	}

	/** The attachments of the draft under `key`, made the first time it is asked. */
	filesOf(key: string): CommentAttachments {
		let files = this.#files.get(key);
		if (!files) this.#files.set(key, (files = new CommentAttachments({ ...this.#attach, workspaceId: () => this.projectId })));
		return files;
	}

	/** Files picked in the Files picker: attached as they are (they are already in the project). */
	attachPaths(key: string, paths: { path: string; name?: string }[]): void {
		const refs: WorkRef[] = paths.map((p) => ({ kind: "file", id: p.path, path: p.path, label: p.name || p.path.split("/").pop() || p.path }) as WorkRef);
		this.filesOf(key).addRefs(refs);
	}

	/** Reads the object's threads; `null` clears. A change of object drops the old one's live updates. */
	async load(ref: string | null): Promise<void> {
		if (ref !== this.ref) {
			this.#stop();
			this.objectId = null;
			this.projectId = null;
			this.threads = [];
			this.focused = null;
			this.pending = null;
		}
		this.ref = ref;
		this.error = null;
		if (!ref) return;
		this.loading = true;
		try {
			const list = await this.#client.list(ref);
			if (this.ref !== ref) return;
			this.threads = list.threads;
			this.objectId = list.objectId ?? (ref.startsWith("itm_") ? null : ref);
			this.projectId = list.projectId ?? this.projectId;
			this.#listen();
		} catch (err) {
			if (this.ref === ref) this.error = errorText(err);
		} finally {
			if (this.ref === ref) this.loading = false;
		}
	}

	#listen(): void {
		if (this.#off || !this.projectId || !this.#client.subscribe) return;
		this.#off = this.#client.subscribe(this.projectId, (payload) => {
			if ("deleted" in payload) this.threads = this.threads.filter((t) => t.id !== payload.id);
			else if (payload.objectId && payload.objectId === this.objectId) this.#put(this.#asMine(payload));
		});
	}

	#stop(): void {
		this.#off?.();
		this.#off = null;
	}

	dispose(): void {
		this.#stop();
		for (const files of this.#files.values()) files.clear();
		this.#files.clear();
	}

	/**
	 * A live update goes to everyone, so it says nothing of the reader (`mine`, `muted` are false): keep what the
	 * reader's own answers said.
	 */
	#asMine(live: CommentThread): CommentThread {
		const had = this.threads.find((t) => t.id === live.id);
		if (!had) return live;
		const mineOf = new Map(had.comments.map((c) => [c.id, new Set((c.reactions ?? []).filter((r) => r.mine).map((r) => r.id))]));
		return {
			...live,
			muted: had.muted ?? false,
			comments: live.comments.map((c) => ({ ...c, reactions: (c.reactions ?? []).map((r) => ({ ...r, mine: !!mineOf.get(c.id)?.has(r.id) })) })),
		};
	}

	#put(thread: CommentThread): void {
		this.threads = this.threads.some((t) => t.id === thread.id) ? this.threads.map((t) => (t.id === thread.id ? thread : t)) : [thread, ...this.threads];
	}

	setDraft(key: string, text: string): void {
		this.drafts = { ...this.drafts, [key]: text };
	}

	/** Whether the draft under `key` may be sent: words or attachments, every upload in. */
	canSend(key: string): boolean {
		const files = this.#files.get(key);
		const attachments = files ? files.ready() : [];
		return attachments !== null && (!!(this.drafts[key] ?? "").trim() || attachments.length > 0);
	}

	/** Starts a thread at `anchor` (the whole object by default) from the draft under `key`. */
	start(anchor: CommentAnchor = { kind: "object" }, key = NEW_THREAD): Promise<boolean> {
		const id = this.objectId ?? this.ref;
		const body = (this.drafts[key] ?? "").trim();
		const files = this.filesOf(key);
		const attachments = files.ready();
		if (!id || !attachments || (!body && !attachments.length)) return Promise.resolve(false);
		return this.#run(`start:${key}`, async () => {
			const thread = await this.#client.start(id, { anchor, body, attachments: attachments as CommentAttachmentDto[] });
			this.#put(thread);
			this.objectId ??= thread.objectId ?? null;
			this.focused = thread.id;
			this.drafts = { ...this.drafts, [key]: "" };
			files.clear();
		});
	}

	reply(threadId: string): Promise<boolean> {
		const body = (this.drafts[threadId] ?? "").trim();
		const files = this.filesOf(threadId);
		const attachments = files.ready();
		if (!attachments || (!body && !attachments.length)) return Promise.resolve(false);
		return this.#run(`reply:${threadId}`, async () => {
			this.#put(await this.#client.reply(threadId, { body, attachments: attachments as CommentAttachmentDto[] }));
			this.drafts = { ...this.drafts, [threadId]: "" };
			files.clear();
		});
	}

	setResolved(threadId: string, resolved: boolean): Promise<boolean> {
		return this.#run(`resolve:${threadId}`, async () => this.#put(await this.#client.resolve(threadId, resolved)));
	}

	remove(commentId: string): Promise<boolean> {
		return this.#run(`remove:${commentId}`, async () => {
			await this.#client.remove(commentId);
			// A thread whose last comment went is gone; read again rather than guess.
			if (this.ref) {
				const list = await this.#client.list(this.ref);
				this.threads = list.threads;
			}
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
