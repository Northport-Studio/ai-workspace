import { type AnyDocRef, parseAnyDocId } from "@yard/shared/doc";
import { BinaryKind, encodeBinaryFrame, type GitAuthor, LinkCloseCode } from "@yard/shared/protocol";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import type { LinkRegistry } from "../lib/link-registry.ts";

const EVICT_AFTER_MS = 60_000;
const APPLY_TIMEOUT_MS = 15_000;
/**
 * How often a write is sent to a runner that times out on it but still answers its pings, before it is dropped: four
 * times 15 s outlasts the 35 s a stalled runner would have been silent for, so what is left is a runner that is there
 * and does not apply documents, which only a reconnect (`resync`) puts right.
 */
const APPLY_ATTEMPTS = 4;

/** Origin of a change the API makes itself (placing a container block, say), carrying who it is attributed to. */
class ApiEdit {
	constructor(readonly author: GitAuthor | undefined) {}
}

/** A browser connection, as far as document rooms care. */
export interface DocPeer {
	sendBinary(frame: Uint8Array): void;
	/** This peer may no longer open the document (`recheck`): the connection forgets it and tells the browser. */
	revoked?(docId: string): void;
}

interface Member {
	canEdit: boolean;
	author: GitAuthor;
	/** Who this is, for `recheck`. Absent for peers that joined without saying. */
	userId?: string;
	/** Awareness client ids this peer announced, removed when it leaves. */
	clients: Set<number>;
}

interface Room {
	docId: string;
	/** What the runner is asked about: a canvas, or a live doc or canvas (`live`, with the sheet its doc is kept in). */
	ref: AnyDocRef;
	runnerId: string;
	doc: Y.Doc;
	awareness: Awareness;
	members: Map<DocPeer, Member>;
	/** Updates go to the runner one at a time, in order. */
	toRunner: Promise<void>;
	evictTimer: ReturnType<typeof setTimeout> | null;
	/** The runner rebuilt the document from its files (it had no saved state) when this room loaded it. */
	rebuilt: boolean;
}

/**
 * Live collaboration on canvas documents. For each open document the API
 * keeps an in-memory replica: it answers sync requests straight away, fans
 * updates out to the other browsers, and forwards every update to the
 * runner, which holds the authoritative copy and writes the files. Nothing
 * here is stored; a room is dropped a minute after the last person leaves.
 */
/** Where edits the runner could not take wait for it. Set by the workspace service, which owns the database. */
export interface PendingEdits {
	add(docId: string, workspaceId: string, update: string, author: GitAuthor | undefined): Promise<void>;
}

export class DocRooms {
	private readonly rooms = new Map<string, Room>();
	private readonly opening = new Map<string, Promise<Room>>();
	pending: PendingEdits | null = null;
	/** Called after any change to an open document, from anyone. */
	/** `userId`: the person whose edit it was, when a browser in the room made it. */
	readonly changed: ((docId: string, runnerId: string, userId?: string) => void)[] = [];
	/** Called for each open document once `resync` brought it and its runner back in step. */
	readonly resynced: ((docId: string, runnerId: string) => Promise<void>)[] = [];

	constructor(private readonly links: LinkRegistry) {}

	private async open(docId: string, runnerId: string, given?: AnyDocRef): Promise<Room> {
		const existing = this.rooms.get(docId);
		if (existing) return existing;
		let opening = this.opening.get(docId);
		if (!opening) {
			opening = this.create(docId, runnerId, given).finally(() => this.opening.delete(docId));
			this.opening.set(docId, opening);
		}
		return opening;
	}

	private async create(docId: string, runnerId: string, given?: AnyDocRef): Promise<Room> {
		// A live doc's ref may say more than its id (the sheet the doc is kept in); a canvas's id says it all.
		const ref = given ?? parseAnyDocId(docId);
		if (!ref) throw new Error("invalid document id");
		const loaded = await this.links.call(runnerId, "doc.load", ref);
		const doc = new Y.Doc();
		Y.applyUpdate(doc, Buffer.from(loaded.state, "base64"), "runner");
		const room: Room = { docId, ref, runnerId, doc, awareness: new Awareness(doc), members: new Map(), toRunner: Promise.resolve(), evictTimer: null, rebuilt: !!loaded.fresh };
		room.awareness.setLocalState(null);

		doc.on("update", (update: Uint8Array, origin: unknown) => {
			const encoder = encoding.createEncoder();
			syncProtocol.writeUpdate(encoder, update);
			const frame = encodeBinaryFrame(BinaryKind.sync, docId, encoding.toUint8Array(encoder));
			for (const peer of room.members.keys()) if (peer !== origin) peer.sendBinary(frame);
			const editor = origin === "runner" || origin instanceof ApiEdit ? undefined : room.members.get(origin as DocPeer)?.userId;
			for (const listener of this.changed) listener(docId, room.runnerId, editor);
			if (origin === "runner") return;
			const author = origin instanceof ApiEdit ? origin.author : room.members.get(origin as DocPeer)?.author;
			const payload = Buffer.from(update).toString("base64");
			// The runner is away: the edit is kept (in the database, so a restart of this process does not lose it)
			// and handed over when the runner is back.
			const hold = () => this.pending?.add(docId, room.ref.workspaceId, payload, author).catch((err) => console.error(JSON.stringify({ tag: "doc_hold_failed", docId, error: String(err) })));
			if (!this.links.isOnline(room.runnerId)) {
				void hold();
				return;
			}
			const send = (update: string, attempt: number): void => {
				room.toRunner = room.toRunner
					.then(() => this.links.call(room.runnerId, "doc.apply", { ...room.ref, update, author }, { timeoutMs: APPLY_TIMEOUT_MS }))
					.then(
						() => {},
						(err) => {
							console.error(JSON.stringify({ tag: "doc_apply_failed", docId, attempt, error: String(err) }));
							if ((err as { code?: string }).code !== "timeout") return void hold();
							// A runner that still answers its pings is busy, not gone: the whole replica goes again (applying
							// it twice changes nothing), and the link stays. One that has been silent as long, or keeps timing
							// out, is not there any more, whatever its socket says. Dropping it makes the workspace read-only
							// for everyone at once; what was typed stays in this replica and reaches the runner when it
							// reconnects (`resync`).
							const quietMs = this.links.health(room.runnerId)?.quietMs ?? Number.POSITIVE_INFINITY;
							if (quietMs < APPLY_TIMEOUT_MS && attempt < APPLY_ATTEMPTS) return send(Buffer.from(Y.encodeStateAsUpdate(room.doc)).toString("base64"), attempt + 1);
							void hold();
							this.links.drop(room.runnerId, "not answering", LinkCloseCode.notAnswering);
						},
					);
			};
			send(payload, 1);
		});

		room.awareness.on("update", ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
			const changed = [...added, ...updated, ...removed];
			const frame = encodeBinaryFrame(BinaryKind.awareness, docId, encodeAwarenessUpdate(room.awareness, changed));
			for (const peer of room.members.keys()) if (peer !== origin) peer.sendBinary(frame);
			const member = room.members.get(origin as DocPeer);
			if (member) {
				for (const id of [...added, ...updated]) member.clients.add(id);
				for (const id of removed) member.clients.delete(id);
			}
		});

		this.rooms.set(docId, room);
		return room;
	}

	private scheduleEviction(room: Room): void {
		if (room.evictTimer) clearTimeout(room.evictTimer);
		room.evictTimer = setTimeout(() => {
			if (room.members.size > 0) return;
			// Let anything still on its way to the runner finish first.
			void room.toRunner.then(() => {
				if (room.members.size > 0) return;
				room.doc.destroy();
				this.rooms.delete(room.docId);
			});
		}, EVICT_AFTER_MS);
	}

	/**
	 * Changes a document from the API. Everyone watching sees it at once; the
	 * promise resolves when the runner has it too.
	 */
	async edit<T>(docId: string, runnerId: string, change: (doc: Y.Doc) => T, author?: GitAuthor): Promise<T> {
		const room = await this.open(docId, runnerId);
		let result!: T;
		room.doc.transact(() => {
			result = change(room.doc);
		}, new ApiEdit(author));
		if (room.members.size === 0) this.scheduleEviction(room);
		await room.toRunner;
		return result;
	}

	/** The ref an open document was loaded with (a live doc's says which sheet keeps it); undefined when it is not open. */
	refOf(docId: string): AnyDocRef | undefined {
		return this.rooms.get(docId)?.ref;
	}

	/** Reads a document as the API currently has it. */
	async read<T>(docId: string, runnerId: string, read: (doc: Y.Doc) => T): Promise<T> {
		const room = await this.open(docId, runnerId);
		if (room.members.size === 0) this.scheduleEviction(room);
		return read(room.doc);
	}

	/**
	 * Whether the runner rebuilt this document from its files (an older spec.md, say) when it was last loaded, and
	 * nobody took that in yet. Asking takes it in: the next call says false.
	 */
	takeRebuilt(docId: string): boolean {
		const room = this.rooms.get(docId);
		if (!room?.rebuilt) return false;
		room.rebuilt = false;
		return true;
	}

	/** Waits until every edit of an open document has reached the runner (before the document is archived). */
	async settle(docId: string): Promise<void> {
		await this.rooms.get(docId)?.toRunner;
	}

	/** Forgets a document (its container was deleted). */
	drop(docId: string): void {
		const room = this.rooms.get(docId);
		if (!room) return;
		if (room.evictTimer) clearTimeout(room.evictTimer);
		room.doc.destroy();
		this.rooms.delete(docId);
	}

	/**
	 * Access to a document changed (someone lost the workspace, or a role changed): everyone in its room is asked
	 * again. Those who may no longer open it leave the room and their connection is told (`revoked`); for the rest
	 * `canEdit` follows the answer at once, so a new viewer's next edit is already dropped.
	 */
	async recheck(docId: string, decide: (userId: string) => Promise<{ canEdit: boolean } | null>): Promise<void> {
		const room = this.rooms.get(docId);
		if (!room) return;
		const answers = new Map<string, { canEdit: boolean } | null>();
		for (const [peer, member] of [...room.members]) {
			const userId = member.userId;
			let answer: { canEdit: boolean } | null = null;
			if (userId) {
				if (!answers.has(userId)) answers.set(userId, await decide(userId));
				answer = answers.get(userId) ?? null;
			}
			if (answer) {
				member.canEdit = answer.canEdit;
				continue;
			}
			this.leave(peer, docId);
			peer.revoked?.(docId);
		}
	}

	/** Adds a peer to a document and starts syncing it. */
	async join(peer: DocPeer, docId: string, runnerId: string, access: { canEdit: boolean; author: GitAuthor; userId?: string }, ref?: AnyDocRef): Promise<void> {
		const room = await this.open(docId, runnerId, ref);
		if (room.evictTimer) clearTimeout(room.evictTimer);
		room.evictTimer = null;
		room.members.set(peer, { ...access, clients: new Set() });

		const encoder = encoding.createEncoder();
		syncProtocol.writeSyncStep1(encoder, room.doc);
		peer.sendBinary(encodeBinaryFrame(BinaryKind.sync, docId, encoding.toUint8Array(encoder)));
		const states = [...room.awareness.getStates().keys()];
		if (states.length) peer.sendBinary(encodeBinaryFrame(BinaryKind.awareness, docId, encodeAwarenessUpdate(room.awareness, states)));
	}

	leave(peer: DocPeer, docId: string): void {
		const room = this.rooms.get(docId);
		const member = room?.members.get(peer);
		if (!room || !member) return;
		removeAwarenessStates(room.awareness, [...member.clients], peer);
		room.members.delete(peer);
		if (room.members.size === 0) this.scheduleEviction(room);
	}

	/** A binary frame from a peer that has joined `docId`. */
	receive(peer: DocPeer, kind: number, docId: string, payload: Uint8Array): void {
		const room = this.rooms.get(docId);
		const member = room?.members.get(peer);
		if (!room || !member) return;

		if (kind === BinaryKind.awareness) {
			applyAwarenessUpdate(room.awareness, payload, peer);
			return;
		}
		if (kind !== BinaryKind.sync) return;

		// Step 1 is a read (answered with what the peer is missing). Step 2 and plain updates are writes.
		const type = decoding.readVarUint(decoding.createDecoder(payload));
		const isWrite = type !== syncProtocol.messageYjsSyncStep1;
		// Edits from an editor are taken even while the runner is away: they wait for it (see `pending`). This is
		// what keeps the changes a tab made in the moments before anyone noticed the runner had gone.
		if (isWrite && !member.canEdit) return;

		const decoder = decoding.createDecoder(payload);
		const encoder = encoding.createEncoder();
		syncProtocol.readSyncMessage(decoder, encoder, room.doc, peer);
		if (encoding.length(encoder) > 0) peer.sendBinary(encodeBinaryFrame(BinaryKind.sync, docId, encoding.toUint8Array(encoder)));
	}

	/** An update the runner made on its own (a file edited on disk). */
	applyFromRunner(docId: string, update: string): void {
		const room = this.rooms.get(docId);
		if (room) Y.applyUpdate(room.doc, Buffer.from(update, "base64"), "runner");
	}

	/**
	 * A runner (re)connected. Bring each of its open rooms and the runner back
	 * in step. If the runner had to rebuild a document from files, the live
	 * replica replaces it outright: merging the two would duplicate content.
	 */
	async resync(runnerId: string): Promise<void> {
		for (const room of this.rooms.values()) {
			if (room.runnerId !== runnerId) continue;
			try {
				const loaded = await this.links.call(runnerId, "doc.load", room.ref);
				const mine = Buffer.from(Y.encodeStateAsUpdate(room.doc)).toString("base64");
				if (loaded.fresh) {
					await this.links.call(runnerId, "doc.adopt", { ...room.ref, state: mine });
				} else {
					Y.applyUpdate(room.doc, Buffer.from(loaded.state, "base64"), "runner");
					await this.links.call(runnerId, "doc.apply", { ...room.ref, update: mine });
				}
			} catch (err) {
				console.error(JSON.stringify({ tag: "doc_resync_failed", docId: room.docId, error: String(err) }));
				continue;
			}
			for (const listener of this.resynced) await listener(room.docId, runnerId).catch((err) => console.error(JSON.stringify({ tag: "doc_resync_listener_failed", docId: room.docId, error: String(err) })));
		}
	}

	/** Drops every room of a workspace (it moved to another runner, or was archived). */
	closeWorkspace(workspaceId: string): void {
		for (const [docId, room] of this.rooms) {
			if (room.ref.workspaceId !== workspaceId) continue;
			room.doc.destroy();
			this.rooms.delete(docId);
		}
	}

	has(docId: string): boolean {
		return this.rooms.has(docId);
	}
}
