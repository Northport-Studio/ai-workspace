import { describe, expect, test } from "bun:test";
import { liveDocIds, ydocPage } from "@yard/shared/doc";
import { BinaryKind, decodeBinaryFrame } from "@yard/shared/protocol";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import type { LinkRegistry } from "../lib/link-registry.ts";
import { liveDocRow } from "../lib/live-doc-meta.ts";
import { type DocPeer, DocRooms } from "./doc-rooms.ts";

const DOC = "doc_abc123";
const ROOM = liveDocIds.doc("ws_a", DOC);

/** A runner that keeps one Yjs document per ref it is asked about, as the runner's live doc store does. */
function fakeRunner() {
	const docs = new Map<string, Y.Doc>();
	const refs: unknown[] = [];
	const keyOf = (p: { workspaceId: string; live?: { kind: string; id: string } }) => `${p.workspaceId}:${p.live?.kind ?? "canvas"}:${p.live?.id ?? ""}`;
	const docOf = (p: Parameters<typeof keyOf>[0]) => {
		let doc = docs.get(keyOf(p));
		if (!doc) docs.set(keyOf(p), (doc = new Y.Doc()));
		return doc;
	};
	const links = {
		isOnline: () => true,
		health: () => ({ rttMs: 5, quietMs: 0, host: null }),
		drop: () => {},
		call: async (_runnerId: string, method: string, params: { workspaceId: string; live?: { kind: string; id: string }; update?: string }) => {
			refs.push({ method, live: params.live, sheet: (params as { sheet?: unknown }).sheet });
			const doc = docOf(params);
			if (method === "doc.load") return { state: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64") };
			if (method === "doc.apply") {
				Y.applyUpdate(doc, Buffer.from(params.update!, "base64"));
				return { ok: true };
			}
			throw new Error(`unexpected ${method}`);
		},
	} as unknown as LinkRegistry;
	return { links, docs, refs, docOf };
}

/** A browser tab: its own Y.Doc, kept in step with the room by the sync frames it is sent. */
function client(rooms: DocRooms, roomId: string) {
	const doc = new Y.Doc();
	const peer: DocPeer = {
		sendBinary(frame) {
			const { kind, payload } = decodeBinaryFrame(frame);
			if (kind !== BinaryKind.sync) return;
			const reply = encoding.createEncoder();
			syncProtocol.readSyncMessage(decoding.createDecoder(payload), reply, doc, peer);
			if (encoding.length(reply) > 0) rooms.receive(peer, BinaryKind.sync, roomId, encoding.toUint8Array(reply));
		},
	};
	doc.on("update", (update: Uint8Array, origin: unknown) => {
		if (origin === peer) return;
		const encoder = encoding.createEncoder();
		syncProtocol.writeUpdate(encoder, update);
		rooms.receive(peer, BinaryKind.sync, roomId, encoding.toUint8Array(encoder));
	});
	const join = async () => {
		await rooms.join(peer, roomId, "run_1", { canEdit: true, author: { name: "A", email: "a@x.dev" } }, { workspaceId: "ws_a", container: null, sheet: "sht_1", live: { kind: "ydoc", id: DOC } });
		const step1 = encoding.createEncoder();
		syncProtocol.writeSyncStep1(step1, doc);
		rooms.receive(peer, BinaryKind.sync, roomId, encoding.toUint8Array(step1));
	};
	return { doc, peer, join, text: () => ydocPage(doc, DOC).toString() };
}

const write = (doc: Y.Doc, text: string) => {
	const page = ydocPage(doc, DOC);
	const p = new Y.XmlElement("paragraph");
	p.insert(0, [new Y.XmlText(text)]);
	page.insert(page.length, [p]);
};

describe("a live doc's room (doc:ydoc:<ws>:<doc>)", () => {
	test("two people writing at once end up with the same page, and the runner gets it under the doc's own ref", async () => {
		const runner = fakeRunner();
		const rooms = new DocRooms(runner.links);
		const a = client(rooms, ROOM);
		const b = client(rooms, ROOM);
		await a.join();
		await b.join();
		write(a.doc, "from a");
		write(b.doc, "from b");
		await rooms.settle(ROOM);
		expect(a.text()).toBe(b.text());
		expect(a.text()).toContain("from a");
		expect(a.text()).toContain("from b");
		// The runner was asked about the doc itself, with the sheet that keeps it, never about the workspace's canvas.
		expect(runner.refs.every((r) => (r as { live?: { id: string } }).live?.id === DOC)).toBe(true);
		expect(runner.refs[0]).toMatchObject({ method: "doc.load", sheet: "sht_1" });
		expect(ydocPage(runner.docOf({ workspaceId: "ws_a", live: { kind: "ydoc", id: DOC } }), DOC).toString()).toBe(a.text());
	});

	test("a reload (a new API process) loads what the runner kept", async () => {
		const runner = fakeRunner();
		const first = new DocRooms(runner.links);
		const a = client(first, ROOM);
		await a.join();
		write(a.doc, "kept");
		await first.settle(ROOM);

		const second = new DocRooms(runner.links);
		const b = client(second, ROOM);
		await b.join();
		expect(b.text()).toBe(a.text());
		expect(b.text()).toContain("kept");
	});

	test("the row copied to doc_meta has the doc's title and bundle from its meta map", () => {
		const doc = new Y.Doc();
		doc.getMap("meta").set("title", "Plan");
		doc.getMap("meta").set("bundle", ".yard/docs/plan.ydoc");
		const row = liveDocRow(doc);
		expect(row).toMatchObject({ title: "Plan", bundle: ".yard/docs/plan.ydoc" });
		expect(row.stateBytes).toBeGreaterThan(0);
	});
});
