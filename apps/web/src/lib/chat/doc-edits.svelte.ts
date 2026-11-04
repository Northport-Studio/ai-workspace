/**
 * The edits agents propose to docs, per chat: read from the API and followed live. The only place that calls the
 * doc-edit routes. A card in a chat accepts or undoes one.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/format/nav.ts";

export type DocEdit = components["schemas"]["DocEdit"];

export class DocEdits {
	edits = $state.raw<DocEdit[]>([]);
	busy = $state<string | null>(null);
	#chatId: string | null = null;

	constructor(
		private readonly workspaceId: string,
		private readonly toast: (text: string, tone?: "default" | "error") => void,
	) {}

	async #read(): Promise<void> {
		const chat = this.#chatId;
		if (!chat) return void (this.edits = []);
		try {
			const { edits } = await unwrap(api.GET("/v1/workspaces/{ws}/doc-edits", { params: { path: { ws: this.workspaceId }, query: { chat } } }));
			if (this.#chatId === chat) this.edits = edits;
		} catch {
			// The cards come with the next change.
		}
	}

	/** Follows one chat's edits; the returned function stops. */
	follow(chatId: string): () => void {
		this.#chatId = chatId;
		this.edits = [];
		void this.#read();
		const off = hub.subscribe(`ws:${this.workspaceId}`, (event) => {
			if (event.name === "doc_edit.changed") void this.#read();
		});
		return () => {
			off();
			if (this.#chatId === chatId) this.#chatId = null;
		};
	}

	async #decide(id: string, run: () => Promise<DocEdit>): Promise<void> {
		this.busy = id;
		try {
			const next = await run();
			this.edits = this.edits.map((edit) => (edit.id === id ? next : edit));
		} catch (err) {
			this.toast(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	accept(id: string): Promise<void> {
		return this.#decide(id, () => unwrap(api.POST("/v1/doc-edits/{id}/accept", { params: { path: { id } } })));
	}

	undo(id: string): Promise<void> {
		return this.#decide(id, () => unwrap(api.POST("/v1/doc-edits/{id}/undo", { params: { path: { id } } })));
	}
}
