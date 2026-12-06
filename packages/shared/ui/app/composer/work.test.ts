import { describe, expect, test } from "bun:test";
import { contextItem, itemOfWorkRef, refKey, refsOfContext, refsOfItem, type WorkRef } from "./work.ts";

describe("context item", () => {
	const refs: WorkRef[] = [
		{ kind: "doc", id: "d1", label: "Release notes" },
		{ kind: "repo", id: "r1", repoId: "r1", label: "Right-click menu", ref: { type: "pr", name: "445", number: 445 } },
	];

	test("carries a snapshot of every ref, and expands back to them", () => {
		const item = contextItem(refs, "ws1");
		refs[0]!.label = "Renamed later";
		expect(item.label).toBe("Context · 2 references");
		expect(refsOfItem(item).map((ref) => ref.label)).toEqual(["Release notes", "Right-click menu"]);
	});

	test("drops what is not a ref, and is nothing for other items", () => {
		const item = { ...contextItem(refs, "ws1"), data: { refs: [{ kind: "nope", id: "x" }, refs[1], null] } };
		expect(refsOfContext(item).map((ref) => ref.id)).toEqual(["r1"]);
		expect(refsOfContext({ type: "doc", id: "d1", label: "Doc", source: {} })).toEqual([]);
		expect(refsOfItem({ type: "doc", id: "d1", label: "Doc", source: {} }).map((ref) => ref.id)).toEqual(["d1"]);
	});
});

describe("conversation refs", () => {
	const conversation = { type: "conversation", id: "cnv_1", label: "#design", source: {} };

	test("a conversation dragged in is a ref, its range kept from the item", () => {
		expect(refsOfItem(conversation)).toEqual([{ kind: "conversation", id: "cnv_1", label: "#design" }]);
		const part = { ...conversation, data: { range: { kind: "selected", seqs: [4, 2] } } };
		expect(refsOfItem(part)[0]?.range).toEqual({ kind: "selected", seqs: [4, 2] });
		expect(refsOfItem({ ...conversation, data: { range: { kind: "nope" } } })[0]?.range).toBeUndefined();
	});

	test("the key is stable for one conversation and range, and differs per range", () => {
		const a = refKey({ kind: "conversation", id: "cnv_1", range: { kind: "selected", seqs: [2, 4] } });
		expect(refKey({ kind: "conversation", id: "cnv_1", range: { kind: "selected", seqs: [4, 2] } })).toBe(a);
		expect(refKey({ kind: "conversation", id: "cnv_1", range: { kind: "recent", count: 50 } })).not.toBe(a);
		expect(refKey({ kind: "conversation", id: "cnv_1" })).toBe("conversation:cnv_1");
	});

	test("a ref with a range drags with it", () => {
		const ref: WorkRef = { kind: "conversation", id: "cnv_1", label: "#design", range: { kind: "today" } };
		expect(refsOfItem(itemOfWorkRef(ref))).toEqual([ref]);
	});
});
