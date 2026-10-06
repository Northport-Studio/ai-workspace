/**
 * DocRooms keeps a live replica of a document only for runners that are not private. A private runner's documents
 * are never opened here: what the API needs from them is a named operation the runner runs (`doc.op`).
 */
import { describe, expect, test } from "bun:test";
import { addBlock, docIds, noteFragmentName, SPEC_FRAGMENT } from "@yard/shared/canvas";
import { applyMarkdownToFragment } from "@yard/shared/doc";
import * as Y from "yjs";
import type { LinkRegistry } from "../lib/link-registry.ts";
import { DocRooms } from "./doc-rooms.ts";

function fakeLinks(privateRunner: boolean, doc: Y.Doc) {
	const calls: { method: string; params: any }[] = [];
	const links = {
		isPrivate: () => privateRunner,
		isOnline: () => true,
		markPrivate: () => {},
		async call(_runnerId: string, method: string, params: any) {
			calls.push({ method, params });
			if (method === "doc.load") return { state: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64"), fresh: false };
			if (method === "doc.op") return { result: { empty: false, done: 1, total: 2 } };
			return { ok: true };
		},
	};
	return { links: links as unknown as LinkRegistry, calls };
}

function specDoc(): Y.Doc {
	const doc = new Y.Doc();
	applyMarkdownToFragment(doc.getXmlFragment(SPEC_FRAGMENT), "# Spec\n\nSECRET-SPEC-TEXT\n\n- [x] one\n- [ ] two\n", "test");
	const note = addBlock(doc, { type: "note", x: 0, y: 0, by: "Alex" });
	applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(note.id)), "SECRET-NOTE-TEXT", "test");
	return doc;
}

const docId = docIds.container("ws_1", "launch");

describe("DocRooms and private runners", () => {
	test("a private runner's document is not opened: no load, no replica", async () => {
		const { links, calls } = fakeLinks(true, specDoc());
		const rooms = new DocRooms(links);
		await expect(rooms.read(docId, "rnr_1", () => 1)).rejects.toMatchObject({ code: "private_runner" });
		await expect(rooms.join({ sendBinary: () => {} }, docId, "rnr_1", { canEdit: true, author: { name: "A", email: "a@x" } })).rejects.toMatchObject({ code: "private_runner" });
		expect(rooms.has(docId)).toBe(false);
		expect(calls.some((c) => c.method === "doc.load")).toBe(false);
	});

	test("an operation on a private document is run by the runner; only its result comes back", async () => {
		const { links, calls } = fakeLinks(true, specDoc());
		const rooms = new DocRooms(links);
		expect(await rooms.run(docId, "rnr_1", "spec.stats", {})).toEqual({ empty: false, done: 1, total: 2 });
		expect(calls).toEqual([{ method: "doc.op", params: { workspaceId: "ws_1", container: "launch", sheet: null, op: "spec.stats", args: {} } }]);
		expect(rooms.has(docId)).toBe(false);
	});

	test("the same operation on an ordinary runner's document runs on the replica and gives the same answer", async () => {
		const { links, calls } = fakeLinks(false, specDoc());
		const rooms = new DocRooms(links);
		const stats = await rooms.run(docId, "rnr_1", "spec.stats", {});
		expect(stats).toEqual({ empty: false, done: 1, total: 2 });
		expect(JSON.stringify(stats)).not.toContain("SECRET");
		expect(calls.map((c) => c.method)).toEqual(["doc.load"]);
	});
});
