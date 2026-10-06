import { parseDocId } from "@yard/shared/canvas";
import type { BinaryHandler, DocTransport, HubSocket } from "@yard/shared/realtime";
import { type DirectClient, directSession } from "./direct-session.svelte.ts";

interface Joined {
	handlers: Set<{ onBinary: BinaryHandler; onReady: () => void; onError?: (code: string) => void }>;
	/** The runner has this browser in the document's room. */
	joined: boolean;
	/** A `doc.join` is on its way. */
	joining: boolean;
}

/**
 * Documents of a private workspace (canvas, notes, spec) over its direct session: the runner is the room
 * (`apps/runner/src/doc/session-rooms.ts`), and nothing goes to the API. Frames are the hub's, base64 in session
 * calls (`doc.send`) and events (`doc.frame`). A document is joined each time the session (re)opens; while the runner
 * can't be reached it is unavailable, with no copy kept elsewhere to edit.
 */
class DirectDocs implements DocTransport {
	readonly #docs = new Map<string, Joined>();

	constructor(private readonly client: DirectClient) {
		client.on("doc.frame", (raw) => {
			const frame = raw as { docId: string; kind: number; payload: string };
			const doc = this.#docs.get(frame.docId);
			if (!doc) return;
			const bytes = Uint8Array.from(atob(frame.payload), (c) => c.charCodeAt(0));
			for (const h of doc.handlers) h.onBinary(frame.kind, bytes);
		});
		client.on("doc.revoked", (raw) => {
			const doc = this.#docs.get((raw as { docId: string }).docId);
			if (!doc) return;
			doc.joined = false;
			for (const h of doc.handlers) h.onError?.("forbidden");
		});
		client.onOpen(() => {
			// Opened again after the connection dropped: the runner forgot this browser's rooms.
			for (const [docId, doc] of this.#docs) if (!doc.joining) void this.#join(docId);
		});
	}

	subscribeDoc(docId: string, handlers: { onBinary: BinaryHandler; onReady: () => void; onError?: (code: string) => void }): () => void {
		let doc = this.#docs.get(docId);
		const first = !doc;
		if (!doc) this.#docs.set(docId, (doc = { handlers: new Set(), joined: false, joining: false }));
		doc.handlers.add(handlers);
		if (first) void this.#join(docId);
		else if (doc.joined) handlers.onReady();
		return () => {
			doc.handlers.delete(handlers);
			if (doc.handlers.size || this.#docs.get(docId) !== doc) return;
			this.#docs.delete(docId);
			if (doc.joined) void this.client.call("doc.leave", { workspaceId: this.client.workspaceId, docId }).catch(() => {});
		};
	}

	sendBinary(kind: number, docId: string, payload: Uint8Array): void {
		const doc = this.#docs.get(docId);
		// While joining too: the runner sends its first sync before it answers the join, and the reply must reach it.
		if (!doc?.joined && !doc?.joining) return;
		let text = "";
		for (let i = 0; i < payload.length; i += 0x8000) text += String.fromCharCode(...payload.subarray(i, i + 0x8000));
		void this.client.call("doc.send", { workspaceId: this.client.workspaceId, docId, kind, payload: btoa(text) }).catch(() => {});
	}

	async #join(docId: string): Promise<void> {
		const doc = this.#docs.get(docId);
		if (!doc) return;
		doc.joined = false;
		doc.joining = true;
		try {
			await this.client.call("doc.join", { workspaceId: this.client.workspaceId, docId });
		} catch (err) {
			doc.joining = false;
			if (this.#docs.get(docId) !== doc) return;
			const code = (err as { code?: string }).code ?? "unavailable";
			// Not reachable: joined again when the session opens.
			for (const h of doc.handlers) h.onError?.(code === "forbidden" ? "forbidden" : code === "runner_unreachable" || code === "direct_unavailable" ? "runner_unreachable" : "unavailable");
			return;
		}
		doc.joining = false;
		if (this.#docs.get(docId) !== doc) {
			void this.client.call("doc.leave", { workspaceId: this.client.workspaceId, docId }).catch(() => {});
			return;
		}
		doc.joined = true;
		for (const h of doc.handlers) h.onReady();
	}
}

const transports = new WeakMap<DirectClient, DirectDocs>();

/** Sends the documents of every private workspace this tab has open over that workspace's direct session. */
export function routePrivateDocs(hub: HubSocket): void {
	hub.docRouter = (docId) => {
		const ref = parseDocId(docId);
		const client = ref ? directSession(ref.workspaceId) : null;
		if (!client) return null;
		let transport = transports.get(client);
		if (!transport) transports.set(client, (transport = new DirectDocs(client)));
		return transport;
	};
}
