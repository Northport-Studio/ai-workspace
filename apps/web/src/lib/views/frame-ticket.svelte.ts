/**
 * What a ticket frame asks of the app beyond data (frame SDK 5): the context picker (`yard.pick`), a file it was
 * given (`yard.attachFile`), the start box on a ticket (`yard.start`) and the task's description doc drawn in the
 * Docs editor over the frame (`yard.doc`). One per view; `FrameTicketLayer` draws the picker and the editors.
 */
import * as Y from "yjs";
import type { FrameDocAt, FrameDocPlaced, FrameOverlay, WorkRef } from "@yard/shared/ui";
import type { FramePick, FrameReply, FrameStart } from "@yard/shared/view";
import { addDoc, docIds, getDoc, pageFragment } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import { entityKey, entityOfFlat, refOfEntityKey } from "@yard/shared/entity";
import { DocProvider } from "@yard/shared/realtime";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { uploadFile } from "#lib/uploads.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { FrameReplyShown } from "./frame-reply.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

/** One thing picked, as a frame gets it (`yard.pick`). */
export type { Picked } from "./frame-drop.ts";
import type { Picked } from "./frame-drop.ts";

/** A task's description doc, drawn over the frame where its element is. */
export class FrameDocShown {
	at = $state.raw<FrameDocAt | null>(null);
	constructor(
		readonly task: string,
		readonly docId: string,
		readonly onheight: (height: number) => void,
	) {}
}

/** The workspace's document, where docs are kept: open while a doc is shown. */
interface Room {
	doc: Y.Doc;
	provider: DocProvider;
	users: number;
}

/** A picked chip as the key a frame keeps (`doc:<id>`, `task:<id>`, `file:<path>`). */
export function keyOfWorkRef(ref: WorkRef): string | null {
	if (ref.kind === "entity") return ref.id;
	const entity = entityOfFlat(ref);
	return entity ? entityKey(entity) : null;
}

/** A key a frame gave, as a chip of the start box. The key's id stands for its name until the chip is read. */
export function workRefOfKey(key: string): WorkRef | null {
	const ref = refOfEntityKey(key);
	if (!ref) return null;
	const label = ref.id.split("/").pop() || ref.id;
	if (ref.kind === "file") return { kind: "file", id: ref.id, path: ref.id, label };
	if (ref.kind === "doc" || ref.kind === "project" || ref.kind === "prototype" || ref.kind === "research" || ref.kind === "monitor") return { kind: ref.kind, id: ref.id, label };
	return { kind: "entity", id: key, label };
}

export class FrameTicket {
	/** The context picker open for a frame, and who waits for what was picked. */
	picking = $state.raw<{ opts: FramePick; done: (picked: Picked[]) => void } | null>(null);
	docs = $state.raw<FrameDocShown[]>([]);
	/** Reply boxes to projects' agents drawn over the frame (`yard.reply`). */
	replies = $state.raw<FrameReplyShown[]>([]);
	/** Each project's box, kept when the frame draws it again (a board re-renders often): what was written stays. */
	#kept = new Map<string, FrameReplyShown>();
	#room: Room | null = null;

	constructor(
		readonly workspaceId: string,
		readonly session: () => WorkspaceSession | null,
	) {}

	get room(): Room | null {
		return this.#room;
	}

	pick(opts: FramePick): Promise<Picked[]> {
		if (!this.session()) return Promise.reject(new Error("The picker opens only inside a workspace."));
		this.picking?.done([]);
		return new Promise((resolve) => (this.picking = { opts, done: resolve }));
	}

	picked(refs: WorkRef[]): void {
		const picking = this.picking;
		this.picking = null;
		const seen = new Set<string>();
		picking?.done(
			refs.flatMap((ref) => {
				const key = keyOfWorkRef(ref);
				if (!key || seen.has(key)) return [];
				seen.add(key);
				return [{ ref: key, kind: key.slice(0, key.indexOf(":")), label: ref.label }];
			}),
		);
	}

	async attachFile(file: Blob, name: string): Promise<string> {
		const sent = await uploadFile(this.workspaceId, file instanceof File ? file : new File([file], name, { type: file.type }), { purpose: "uploads" });
		return `file:${sent.path}`;
	}

	start(draft: FrameStart): Promise<{ id: string; slug: string } | null> {
		const session = this.session();
		if (!session?.work) return Promise.reject(new Error("Work starts only inside a workspace."));
		const refs = draft.refs.flatMap((key) => workRefOfKey(key) ?? []);
		const agent = draft.agent?.provider ? { provider: draft.agent.provider, model: draft.agent.model } : null;
		return session.work.startTask(draft.task, { text: draft.text, refs, specFirst: draft.flow === "spec", agent, runnerId: draft.agent?.runnerId ?? null });
	}

	/**
	 * The task's doc, made (owned by the task, written from its description) and linked when it has none and
	 * `mayMake`. Shown once placed.
	 */
	async doc(task: string, at: FrameDocAt, onheight: (height: number) => void, mayMake: boolean): Promise<FrameDocPlaced> {
		const read = await unwrap(api.GET("/v1/tasks/{id}", { params: { path: { id: task } } }));
		if (!read.docId && !mayMake) throw new Error("A ticket's doc is made only from a click in the frame.");
		const room = this.#open();
		try {
			await room.provider.whenSynced();
			let docId = read.docId;
			if (docId && !getDoc(room.doc, docId)) throw new Error("The ticket's doc is not there anymore.");
			if (!docId) {
				const me = this.session()?.user;
				const meta = addDoc(room.doc, { title: read.title, owner: `task:${read.id}`, by: me?.name, byId: me?.id }, "frame");
				if (read.body?.trim()) applyMarkdownToFragment(pageFragment(room.doc, meta.id), read.body, "frame");
				await unwrap(api.PATCH("/v1/tasks/{id}", { params: { path: { id: read.id } }, body: { docId: meta.id } }));
				docId = meta.id;
			}
			const shown = new FrameDocShown(read.id, docId, onheight);
			shown.at = at;
			this.docs = [...this.docs, shown];
			let closed = false;
			return {
				docId,
				place: (next) => (shown.at = next),
				close: () => {
					if (closed) return;
					closed = true;
					this.docs = this.docs.filter((d) => d !== shown);
					this.#release();
				},
			};
		} catch (err) {
			this.#release();
			throw err;
		}
	}

	/** A reply box to the project's agent, shown once placed. */
	async reply(project: string, opts: FrameReply, at: FrameDocAt, onheight: (height: number) => void): Promise<FrameOverlay> {
		if (!this.session()) throw new Error("The reply box opens only inside a workspace.");
		const kept = this.#kept.get(project);
		const shown = new FrameReplyShown(this.workspaceId, project, opts, onheight, (text) => toasts.show(text), kept);
		this.#kept.set(project, shown);
		shown.at = at;
		this.replies = [...this.replies.filter((r) => r.project !== project), shown];
		return {
			place: (next) => (shown.at = next),
			close: () => (this.replies = this.replies.filter((r) => r !== shown)),
		};
	}

	#open(): Room {
		if (!this.#room) {
			const doc = new Y.Doc();
			this.#room = { doc, provider: new DocProvider(hub, docIds.workspace(this.workspaceId), doc), users: 0 };
		}
		this.#room.users += 1;
		return this.#room;
	}

	#release(): void {
		const room = this.#room;
		if (!room || --room.users > 0) return;
		room.provider.destroy();
		room.doc.destroy();
		this.#room = null;
	}

	destroy(): void {
		this.picking?.done([]);
		this.picking = null;
		this.docs = [];
		for (const r of this.#kept.values()) r.files.clear();
		this.#kept.clear();
		this.replies = [];
		if (this.#room) {
			this.#room.users = 1;
			this.#release();
		}
	}
}
