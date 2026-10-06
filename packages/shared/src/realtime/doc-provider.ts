import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import { BinaryKind } from "../protocol/ws.ts";
import type { DocTransport } from "./socket.ts";

export type DocSyncState = "connecting" | "synced" | "unavailable";

/**
 * Keeps a local Yjs document in step with its room on the API. Local edits
 * are sent as they happen; after a reconnect the two sides exchange what
 * each is missing, so offline edits are not lost.
 */
export class DocProvider {
	readonly awareness: Awareness;
	state: DocSyncState = "connecting";
	/** Why the document is unavailable (`forbidden`, `runner_offline`, …). */
	errorCode: string | null = null;
	private readonly stateListeners = new Set<(state: DocSyncState) => void>();
	private readonly release: () => void;
	private destroyed = false;

	constructor(
		private readonly socket: DocTransport,
		readonly docId: string,
		readonly doc: Y.Doc,
	) {
		this.awareness = new Awareness(doc);
		doc.on("update", this.onLocalUpdate);
		this.awareness.on("update", this.onAwareness);
		this.release = socket.subscribeDoc(docId, {
			onReady: () => this.startSync(),
			onBinary: (kind, payload) => this.receive(kind, payload),
			onError: (code) => {
				this.errorCode = code;
				this.setState("unavailable");
			},
		});
	}

	onState(listener: (state: DocSyncState) => void): () => void {
		this.stateListeners.add(listener);
		return () => this.stateListeners.delete(listener);
	}

	/** Resolves once the first sync has completed, or rejects when the document cannot be opened. */
	whenSynced(timeoutMs = 15_000): Promise<void> {
		return new Promise((resolve, reject) => {
			if (this.state === "synced") return resolve();
			if (this.state === "unavailable") return reject(new Error(this.errorCode ?? "unavailable"));
			const timer = setTimeout(() => {
				off();
				reject(new Error("timed out syncing the document"));
			}, timeoutMs);
			const off = this.onState((state) => {
				if (state === "connecting") return;
				clearTimeout(timer);
				off();
				if (state === "synced") resolve();
				else reject(new Error(this.errorCode ?? "unavailable"));
			});
		});
	}

	private setState(state: DocSyncState): void {
		if (this.state === state) return;
		this.state = state;
		for (const listener of this.stateListeners) listener(state);
	}

	private startSync(): void {
		this.errorCode = null;
		if (this.state === "unavailable") this.setState("connecting");
		const encoder = encoding.createEncoder();
		syncProtocol.writeSyncStep1(encoder, this.doc);
		this.socket.sendBinary(BinaryKind.sync, this.docId, encoding.toUint8Array(encoder));
		if (this.awareness.getLocalState() !== null) {
			this.socket.sendBinary(BinaryKind.awareness, this.docId, encodeAwarenessUpdate(this.awareness, [this.doc.clientID]));
		}
	}

	/**
	 * Brings the two sides in step again without waiting for a reconnect: asks
	 * the server for what this copy is missing, and offers it everything this
	 * copy has (the server keeps what is new to it and ignores the rest). Used
	 * when the server may have turned edits away, e.g. while its runner was
	 * offline. Does nothing before the first sync or after `destroy()`.
	 */
	resync(): void {
		if (this.destroyed || this.state !== "synced") return;
		const ask = encoding.createEncoder();
		syncProtocol.writeSyncStep1(ask, this.doc);
		this.socket.sendBinary(BinaryKind.sync, this.docId, encoding.toUint8Array(ask));
		const offer = encoding.createEncoder();
		syncProtocol.writeUpdate(offer, Y.encodeStateAsUpdate(this.doc));
		this.socket.sendBinary(BinaryKind.sync, this.docId, encoding.toUint8Array(offer));
	}

	private receive(kind: number, payload: Uint8Array): void {
		if (this.destroyed) return;
		if (kind === BinaryKind.awareness) {
			applyAwarenessUpdate(this.awareness, payload, this);
			return;
		}
		const decoder = decoding.createDecoder(payload);
		const encoder = encoding.createEncoder();
		const type = syncProtocol.readSyncMessage(decoder, encoder, this.doc, this);
		if (encoding.length(encoder) > 0) this.socket.sendBinary(BinaryKind.sync, this.docId, encoding.toUint8Array(encoder));
		if (type === syncProtocol.messageYjsSyncStep2) this.setState("synced");
	}

	private readonly onLocalUpdate = (update: Uint8Array, origin: unknown): void => {
		if (origin === this || this.destroyed) return;
		const encoder = encoding.createEncoder();
		syncProtocol.writeUpdate(encoder, update);
		this.socket.sendBinary(BinaryKind.sync, this.docId, encoding.toUint8Array(encoder));
	};

	private readonly onAwareness = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown): void => {
		if (origin === this || this.destroyed) return;
		this.socket.sendBinary(BinaryKind.awareness, this.docId, encodeAwarenessUpdate(this.awareness, [...added, ...updated, ...removed]));
	};

	destroy(): void {
		if (this.destroyed) return;
		removeAwarenessStates(this.awareness, [this.doc.clientID], "destroy");
		this.destroyed = true;
		this.doc.off("update", this.onLocalUpdate);
		this.awareness.off("update", this.onAwareness);
		this.awareness.destroy();
		this.release();
	}
}
