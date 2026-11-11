/**
 * Agents' edits to docs, per chat or per doc: read from the API and followed live. The only place that calls the
 * doc-edit routes. A card in a chat shows one request's edits (a batch) and accepts or undoes them.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/format/nav.ts";

export type DocEdit = components["schemas"]["DocEdit"];
/** One request's edits to one doc, in the order the agent made them. */
export interface DocEditBatch {
	id: string;
	docId: string;
	chatMessageId: string | null;
	edits: DocEdit[];
}

/** The edits as batches, oldest first; each batch in the order its edits were made. */
export function batchesOf(edits: readonly DocEdit[]): DocEditBatch[] {
	const byId = new Map<string, DocEditBatch>();
	for (const edit of [...edits].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.position - b.position)) {
		const batch = byId.get(edit.batchId) ?? { id: edit.batchId, docId: edit.docId, chatMessageId: null, edits: [] };
		batch.edits.push(edit);
		batch.chatMessageId ??= edit.chatMessageId;
		byId.set(edit.batchId, batch);
	}
	for (const batch of byId.values()) batch.edits.sort((a, b) => a.position - b.position);
	return [...byId.values()];
}

export class DocEdits {
	edits = $state.raw<DocEdit[]>([]);
	/** The edit being decided, or "all" for a batch. */
	busy = $state<string | null>(null);
	/** Read at least once since it started following. */
	loaded = $state(false);
	readonly batches = $derived(batchesOf(this.edits));
	#query: { chat?: string; doc?: string } | null = null;

	constructor(
		private readonly workspaceId: string,
		private readonly toast: (text: string, tone?: "default" | "error") => void,
	) {}

	async #read(): Promise<void> {
		const query = this.#query;
		if (!query) return void (this.edits = []);
		try {
			const { edits } = await unwrap(api.GET("/v1/workspaces/{ws}/doc-edits", { params: { path: { ws: this.workspaceId }, query } }));
			if (this.#query === query) this.edits = edits;
		} catch {
			// The cards come with the next change.
		} finally {
			if (this.#query === query) this.loaded = true;
		}
	}

	/** Reads them again: a turn's reply was saved, so its cards can go under it. */
	refresh(): void {
		void this.#read();
	}

	#follow(query: { chat?: string; doc?: string }): () => void {
		this.#query = query;
		this.edits = [];
		this.loaded = false;
		void this.#read();
		const off = hub.subscribe(`ws:${this.workspaceId}`, (event) => {
			if (event.name === "doc_edit.changed") void this.#read();
		});
		return () => {
			off();
			if (this.#query === query) this.#query = null;
		};
	}

	/** Follows one chat's edits; the returned function stops. */
	follow(chatId: string): () => void {
		return this.#follow({ chat: chatId });
	}

	/** Follows the edits made to one doc, from any chat. */
	followDoc(docId: string): () => void {
		return this.#follow({ doc: docId });
	}

	#merge(next: DocEdit[]): void {
		const byId = new Map(next.map((edit) => [edit.id, edit]));
		this.edits = this.edits.map((edit) => byId.get(edit.id) ?? edit);
	}

	async #decide(busy: string, run: () => Promise<DocEdit[]>): Promise<void> {
		this.busy = busy;
		try {
			this.#merge(await run());
		} catch (err) {
			this.toast(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	accept(id: string): Promise<void> {
		return this.#decide(id, async () => [await unwrap(api.POST("/v1/doc-edits/{id}/accept", { params: { path: { id } } }))]);
	}

	/** Every proposal of one request, in the order they were made: all of them or none. */
	acceptAll(batchId: string): Promise<void> {
		return this.#decide("all", async () => (await unwrap(api.POST("/v1/workspaces/{ws}/doc-edit-batches/{batch}/accept", { params: { path: { ws: this.workspaceId, batch: batchId } } }))).edits);
	}

	undo(id: string): Promise<void> {
		return this.#decide(id, async () => [await unwrap(api.POST("/v1/doc-edits/{id}/undo", { params: { path: { id } } }))]);
	}

	/** Several taken back one after another, in this order (newest first), so each finds the doc as the next left it. */
	undoMany(ids: readonly string[]): Promise<void> {
		return this.#decide("all", async () => {
			const out: DocEdit[] = [];
			for (const id of ids) out.push(await unwrap(api.POST("/v1/doc-edits/{id}/undo", { params: { path: { id } } })));
			return out;
		});
	}
}

/**
 * Where each batch's card goes: under the reply of the turn that made it, else under the first agent message written
 * after it (rows from before replies were known), else at the end of the chat while something there waits or the turn
 * still runs. Decided batches with nowhere to go are not drawn.
 */
export function placeBatches(batches: readonly DocEditBatch[], messages: readonly { id: string; role: string; createdAt: string }[], running: boolean): { under: Map<string, DocEditBatch[]>; end: DocEditBatch[] } {
	const under = new Map<string, DocEditBatch[]>();
	const end: DocEditBatch[] = [];
	const ids = new Set(messages.map((m) => m.id));
	const replies = messages.filter((m) => m.role === "agent");
	for (const batch of batches) {
		const first = batch.edits[0]?.createdAt ?? "";
		const anchor = batch.chatMessageId && ids.has(batch.chatMessageId) ? batch.chatMessageId : (replies.find((m) => m.createdAt >= first)?.id ?? null);
		if (anchor) under.set(anchor, [...(under.get(anchor) ?? []), batch]);
		else if (running || batch.edits.some((edit) => edit.state === "proposed")) end.push(batch);
	}
	return { under, end };
}
