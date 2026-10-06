/**
 * Live documents of a private workspace (private content mode): browsers sync canvases, notes and specs with this
 * runner over their direct sessions, and the API never holds a copy. The runner's own document (`DocStore`) is the
 * room: a browser's edits are applied to it and fanned out to the other browsers with it open, and changes made here
 * (files edited on disk, an agent's canvas request, an operation the API asked for) reach every browser the same way.
 *
 * Frames are the API hub's (y-protocols sync and awareness), base64 in session events: the browser joins with
 * `doc.join`, sends with `doc.send`, and gets `doc.frame` events; `doc.revoked` when it may not have it any more.
 */
import { BinaryKind, type GitAuthor } from "@yard/shared/protocol";
import { parseDocId } from "@yard/shared/canvas";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import { z } from "zod";
import type { DirectSessions, Session } from "../direct/session.ts";
import { log } from "../log.ts";
import { RpcError } from "../rpc.ts";
import type { CanvasDoc, DocStore } from "./store.ts";

/** Asks the API whether a person may open a document, and edit it. */
export type DocAccess = (userId: string, docId: string) => Promise<{ canEdit: boolean } | null>;

interface Member {
	session: Session;
	canEdit: boolean;
	/** Awareness client ids this member announced, removed when it leaves. */
	clients: Set<number>;
	release: () => void;
}

interface Room {
	docId: string;
	awareness: Awareness;
	/** The document the awareness belongs to; a new one when the store replaced its copy. */
	doc: Y.Doc;
	members: Map<string, Member>;
}

const JoinParams = z.object({ workspaceId: z.string(), docId: z.string().max(200) });
const SendParams = JoinParams.extend({ kind: z.number().int(), payload: z.string().max(64 * 1024 * 1024) });

/** The origin of a change a member made, so it is not sent back to them. */
class MemberEdit {
	constructor(readonly sessionId: string) {}
}

export class SessionDocRooms {
	private readonly rooms = new Map<string, Room>();

	constructor(
		private readonly docs: DocStore,
		sessions: DirectSessions,
		private readonly access: DocAccess,
	) {
		sessions.method("doc.join", "view", (session, params) => this.join(session, params));
		sessions.method("doc.leave", "view", (session, params) => {
			const { docId } = JoinParams.parse(params);
			this.leave(session.id, docId);
			return { ok: true };
		});
		sessions.method("doc.send", "view", (session, params) => this.receive(session, params));
		docs.onUpdate((entry, update, origin) => this.changed(entry, update, origin));
	}

	/** How many browsers have a document open here (tests). */
	members(docId: string): number {
		return this.rooms.get(docId)?.members.size ?? 0;
	}

	private ref(session: Session, docId: string) {
		const ref = parseDocId(docId);
		if (!ref || ref.workspaceId !== session.workspaceId) throw new RpcError("forbidden", "This session is for another workspace.");
		return ref;
	}

	private async join(session: Session, params: unknown): Promise<{ canEdit: boolean }> {
		const { docId } = JoinParams.parse(params);
		const ref = this.ref(session, docId);
		const granted = await this.access(session.person.id, docId);
		if (!granted) throw new RpcError("forbidden", "You cannot open this document.");
		const canEdit = granted.canEdit && session.person.canEdit;
		const entry = await this.docs.open(ref);
		const room = this.room(docId, entry);
		const existing = room.members.get(session.id);
		existing?.release();
		const member: Member = { session, canEdit, clients: existing?.clients ?? new Set(), release: () => {} };
		member.release = (() => {
			let done = false;
			const listener = () => {
				if (!done) this.leave(session.id, docId);
			};
			session.onClose(listener);
			return () => {
				done = true;
			};
		})();
		room.members.set(session.id, member);

		const step1 = encoding.createEncoder();
		syncProtocol.writeSyncStep1(step1, entry.doc);
		this.send(session, docId, BinaryKind.sync, encoding.toUint8Array(step1));
		const states = [...room.awareness.getStates().keys()];
		if (states.length) this.send(session, docId, BinaryKind.awareness, encodeAwarenessUpdate(room.awareness, states));
		return { canEdit };
	}

	private room(docId: string, entry: CanvasDoc): Room {
		let room = this.rooms.get(docId);
		if (room && room.doc !== entry.doc) {
			// The store loaded a new copy (restored, reloaded from files): presence starts again on it.
			room.awareness.destroy();
			room.awareness = this.awarenessFor(docId, entry.doc);
			room.doc = entry.doc;
		}
		if (!room) {
			room = { docId, doc: entry.doc, awareness: this.awarenessFor(docId, entry.doc), members: new Map() };
			this.rooms.set(docId, room);
		}
		return room;
	}

	private awarenessFor(docId: string, doc: Y.Doc): Awareness {
		const awareness = new Awareness(doc);
		awareness.setLocalState(null);
		awareness.on("update", ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
			const room = this.rooms.get(docId);
			if (!room) return;
			const frame = encodeAwarenessUpdate(awareness, [...added, ...updated, ...removed]);
			const from = origin instanceof MemberEdit ? origin.sessionId : null;
			for (const [id, member] of room.members) if (id !== from) this.send(member.session, docId, BinaryKind.awareness, frame);
			const member = from ? room.members.get(from) : undefined;
			if (member) {
				for (const id of [...added, ...updated]) member.clients.add(id);
				for (const id of removed) member.clients.delete(id);
			}
		});
		return awareness;
	}

	private leave(sessionId: string, docId: string): void {
		const room = this.rooms.get(docId);
		const member = room?.members.get(sessionId);
		if (!room || !member) return;
		member.release();
		removeAwarenessStates(room.awareness, [...member.clients], new MemberEdit(sessionId));
		room.members.delete(sessionId);
		if (room.members.size === 0) {
			room.awareness.destroy();
			this.rooms.delete(docId);
		}
	}

	private async receive(session: Session, params: unknown): Promise<{ ok: true }> {
		const { docId, kind, payload } = SendParams.parse(params);
		const room = this.rooms.get(docId);
		const member = room?.members.get(session.id);
		if (!room || !member) throw new RpcError("not_joined", "Join the document first.");
		const bytes = new Uint8Array(Buffer.from(payload, "base64"));
		const origin = new MemberEdit(session.id);
		if (kind === BinaryKind.awareness) {
			applyAwarenessUpdate(room.awareness, bytes, origin);
			return { ok: true };
		}
		if (kind !== BinaryKind.sync) return { ok: true };
		// Step 1 is a read (answered with what the browser is missing). Step 2 and plain updates are writes.
		const type = decoding.readVarUint(decoding.createDecoder(bytes));
		if (type !== syncProtocol.messageYjsSyncStep1 && !member.canEdit) return { ok: true };
		const entry = await this.docs.open(this.ref(session, docId));
		const author: GitAuthor = session.person.author;
		const decoder = decoding.createDecoder(bytes);
		const reply = encoding.createEncoder();
		// The store applies the edit in the person's name; y-protocols reads the message (and answers step 1).
		const messageType = decoding.readVarUint(decoder);
		if (messageType === syncProtocol.messageYjsSyncStep1) {
			syncProtocol.readSyncStep1(decoder, reply, entry.doc);
		} else {
			const update = decoding.readVarUint8Array(decoder);
			await this.docs.applyFrom(this.ref(session, docId), update, author, origin);
		}
		if (encoding.length(reply) > 0) this.send(session, docId, BinaryKind.sync, encoding.toUint8Array(reply));
		return { ok: true };
	}

	/** A change to a document, from anyone: every member but the one who made it gets it. */
	private changed(entry: CanvasDoc, update: Uint8Array, origin: unknown): void {
		const room = this.rooms.get(entry.id);
		if (!room) return;
		const from = origin instanceof MemberEdit ? origin.sessionId : null;
		const encoder = encoding.createEncoder();
		syncProtocol.writeUpdate(encoder, update);
		const frame = encoding.toUint8Array(encoder);
		for (const [id, member] of room.members) if (id !== from) this.send(member.session, entry.id, BinaryKind.sync, frame);
	}

	/** Access to a document changed: everyone who has it open is asked about again. */
	async recheck(docId: string): Promise<void> {
		const room = this.rooms.get(docId);
		if (!room) return;
		for (const [id, member] of [...room.members]) {
			const granted = await this.access(member.session.person.id, docId).catch((err) => {
				log.warn("doc_recheck_failed", { docId, error: String(err) });
				return null;
			});
			if (granted) {
				member.canEdit = granted.canEdit && member.session.person.canEdit;
				continue;
			}
			this.leave(id, docId);
			member.session.emit("doc.revoked", { docId });
		}
	}

	private send(session: Session, docId: string, kind: number, frame: Uint8Array): void {
		session.emit("doc.frame", { docId, kind, payload: Buffer.from(frame).toString("base64") });
	}
}
