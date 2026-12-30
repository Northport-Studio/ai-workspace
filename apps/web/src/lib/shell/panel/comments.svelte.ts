/**
 * The right panel's Comments tab (plan F39): the comment threads on the page's object (`/v1/objects/{id}/comments`),
 * read when the object changes, and a new thread on the whole object.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type CommentThread = components["schemas"]["CommentThread"];

export interface CommentsClient {
	list(objectId: string): Promise<CommentThread[]>;
	start(objectId: string, body: string): Promise<unknown>;
}

export const apiCommentsClient: CommentsClient = {
	list: async (id) => (await unwrap(api.GET("/v1/objects/{id}/comments", { params: { path: { id } } }))).threads,
	start: async (id, body) => unwrap(api.POST("/v1/objects/{id}/comments", { params: { path: { id } }, body: { anchor: { kind: "object" }, body, attachments: [] } })),
};

export class PanelComments {
	objectId = $state<string | null>(null);
	threads = $state.raw<CommentThread[]>([]);
	draft = $state("");
	loading = $state(false);
	sending = $state(false);
	error = $state<string | null>(null);
	readonly #client: CommentsClient;

	constructor(client: CommentsClient = apiCommentsClient) {
		this.#client = client;
	}

	async load(objectId: string | null): Promise<void> {
		this.objectId = objectId;
		this.threads = [];
		this.error = null;
		if (!objectId) return;
		this.loading = true;
		try {
			const threads = await this.#client.list(objectId);
			if (this.objectId === objectId) this.threads = threads;
		} catch (err) {
			if (this.objectId === objectId) this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	async send(): Promise<boolean> {
		const id = this.objectId;
		const body = this.draft.trim();
		if (!id || !body || this.sending) return false;
		this.sending = true;
		try {
			await this.#client.start(id, body);
			this.draft = "";
			await this.load(id);
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.sending = false;
		}
	}
}
