/**
 * The comment threads on one object (F50, DM16): an item, a doc, a file, a prototype, a run. Read from
 * `/v1/objects/{id}/comments` (an item's `itm_…` id works too) and kept current from its project's channel
 * (`comment.thread`). New threads start on the whole object or at a place in it (`anchors.ts`: lines, a passage, a
 * point, a cell); answers, Resolve, Reopen and Delete go through the thread routes. Each draft keeps what it attaches
 * (`CommentAttachments`: uploads with progress, files from Files, docs). The right panel's Comments tab and the Files
 * inspector both draw one of these.
 */
import type { CommentAnchor, CommentAttachmentDto, CommentThread } from "@yard/shared/contract";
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
	subscribe: (projectId, on) =>
		hub.subscribe(`ws:${projectId}`, (event) => {
			if (event.name === "comment.thread") on(event.payload as CommentThread | { id: string; deleted: true });
		}),
};

/** The key of the draft of a thread being started on the object as a whole. */
export const NEW_THREAD = "new";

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
	readonly #files = new Map<string, CommentAttachments>();
	#off: (() => void) | null = null;

	constructor(client: ObjectCommentsClient = apiObjectCommentsClient, attach: Pick<CommentAttachmentsOptions, "toast"> = { toast: () => {} }) {
		this.#client = client;
		this.#attach = attach;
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
			else if (payload.objectId && payload.objectId === this.objectId) this.#put(payload);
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
