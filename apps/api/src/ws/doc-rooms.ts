import { type DocOpArgs, type DocOpName, type DocOpResult, docOps, type ParsedDocId, parseDocId, runDocOp } from "@yard/shared/canvas";
import { BinaryKind, encodeBinaryFrame, type GitAuthor } from "@yard/shared/protocol";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import { type LinkRegistry, RunnerCallError } from "../lib/link-registry.ts";

const EVICT_AFTER_MS = 60_000;
const APPLY_TIMEOUT_MS = 15_000;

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
	ref: ParsedDocId;
	runnerId: string;
	doc: Y.Doc;
	awareness: Awareness;
	members: Map<DocPeer, Member>;
	/** Updates go to the runner one at a time, in order. */
	toRunner: Promise<void>;
	evictTimer: ReturnType<typeof setTimeout> | null;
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
	readonly changed: ((docId: string, runnerId: string) => void)[] = [];

	constructor(private readonly links: LinkRegistry) {}

	private async open(docId: string, runnerId: string): Promise<Room> {
		const existing = this.rooms.get(docId);
		if (existing) return existing;
		let opening = this.opening.get(docId);
		if (!opening) {
			opening = this.create(docId, runnerId).finally(() => this.opening.delete(docId));
			this.opening.set(docId, opening);
		}
		return opening;
	}

	private async create(docId: string, runnerId: string): Promise<Room> {
		const ref = parseDocId(docId);
		if (!ref) throw new Error("invalid document id");
		// A private runner's documents live only there (docs/security.md → Private mode): no replica is made here.
		if (this.links.isPrivate(runnerId)) throw new RunnerCallError("private_runner", "This document stays on its runner.");
		const loaded = await this.links.call(runnerId, "doc.load", ref).catch((err) => {
			if ((err as { code?: string }).code === "private_runner") this.links.markPrivate(runnerId, true);
			throw err;
		});
		const doc = new Y.Doc();
		Y.applyUpdate(doc, Buffer.from(loaded.state, "base64"), "runner");
		const room: Room = { docId, ref, runnerId, doc, awareness: new Awareness(doc), members: new Map(), toRunner: Promise.resolve(), evictTimer: null };
		room.awareness.setLocalState(null);

		doc.on("update", (update: Uint8Array, origin: unknown) => {
			const encoder = encoding.createEncoder();
			syncProtocol.writeUpdate(encoder, update);
			const frame = encodeBinaryFrame(BinaryKind.sync, docId, encoding.toUint8Array(encoder));
			for (const peer of room.members.keys()) if (peer !== origin) peer.sendBinary(frame);
			for (const listener of this.changed) listener(docId, room.runnerId);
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
			room.toRunner = room.toRunner
				.then(() => this.links.call(room.runnerId, "doc.apply", { ...room.ref, update: payload, author }, { timeoutMs: APPLY_TIMEOUT_MS }))
				.then(
					() => {},
					(err) => {
						console.error(JSON.stringify({ tag: "doc_apply_failed", docId, error: String(err) }));
						void hold();
						// A runner that takes this long over a small write is not there any more, whatever its socket says.
						// Dropping it makes the workspace read-only for everyone at once; what was typed stays in this
						// replica and reaches the runner when it reconnects (`resync`).
						if ((err as { code?: string }).code === "timeout") this.links.drop(room.runnerId, "not answering");
					},
				);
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
	 * Runs a named operation (`docOps`) on a document: on the API's replica, or, for a private runner, on the runner's
	 * own copy (`doc.op`), which answers with the operation's result only. Callers use this rather than `read` / `edit`
	 * for anything a private workspace needs, so both kinds of workspace go through the same code.
	 */
	async run<N extends DocOpName>(docId: string, runnerId: string, name: N, args: DocOpArgs<N>, author?: GitAuthor): Promise<DocOpResult<N>> {
		const ref = parseDocId(docId);
		if (!ref) throw new Error("invalid document id");
		if (!this.links.isPrivate(runnerId)) {
			try {
				if (docOps[name].kind === "read") return await this.read(docId, runnerId, (doc) => runDocOp(doc, name, args));
				return await this.edit(docId, runnerId, (doc) => runDocOp(doc, name, args), author);
			} catch (err) {
				// It turned out to be private (it refused to load the document): asked there instead.
				if ((err as { code?: string }).code !== "private_runner") throw err;
			}
		}
		const { result } = await this.links.call(runnerId, "doc.op", { ...ref, op: name, args, ...(author ? { author } : {}) });
		return docOps[name].result.parse(result) as DocOpResult<N>;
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

	/** Reads a document as the API currently has it. */
	async read<T>(docId: string, runnerId: string, read: (doc: Y.Doc) => T): Promise<T> {
		const room = await this.open(docId, runnerId);
		if (room.members.size === 0) this.scheduleEviction(room);
		return read(room.doc);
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
	 * Access to a document changed (a sheet was restricted, someone left its list): everyone in its room is asked
	 * again. Those who may no longer open it leave the room and their connection is told (`revoked`); for the rest
	 * `canEdit` follows the answer at once, so a new viewer's next edit is already dropped.
	 */
	async recheck(docId: string, decide: (userId: string) => Promise<{ canEdit: boolean } | null>, runnerId?: string | null): Promise<void> {
		// A private runner holds the room itself: it asks again about everyone it has (`direct.docAccess`).
		const ref = parseDocId(docId);
		if (runnerId && ref && this.links.isPrivate(runnerId) && this.links.isOnline(runnerId)) {
			await this.links.call(runnerId, "doc.recheck", ref).catch((err) => console.error(JSON.stringify({ tag: "doc_recheck_failed", docId, error: String(err) })));
			return;
		}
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
	async join(peer: DocPeer, docId: string, runnerId: string, access: { canEdit: boolean; author: GitAuthor; userId?: string }): Promise<void> {
		const room = await this.open(docId, runnerId);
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
			}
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
