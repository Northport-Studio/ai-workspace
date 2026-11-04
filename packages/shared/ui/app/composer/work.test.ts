import { describe, expect, test } from "bun:test";
import { contextItem, refsOfContext, refsOfItem, type WorkRef } from "./work.ts";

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
