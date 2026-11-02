// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import { draftRows, omittedKeys } from "./draft-tree.ts";

const item = (key: string, via: string | null) => ({ key, ref: { kind: "doc" as const, id: key }, kind: "Doc", title: key, depth: 0, via, why: via ? "It links this doc" : "You dropped this", files: [] });

test("things sit under what brought them, depth first", () => {
	const rows = draftRows({ items: [item("a", null), item("b", null), item("a1", "a"), item("a2", "a"), item("a1x", "a1")] }, new Set());
	expect(rows.map((row) => [row.key, row.depth])).toEqual([["a", 0], ["a1", 1], ["a1x", 2], ["a2", 1], ["b", 0]]);
});

test("under an unticked item nothing can come, and only what was unticked is omitted", () => {
	const rows = draftRows({ items: [item("a", null), item("a1", "a"), item("a1x", "a1"), item("b", null)] }, new Set(["a1"]));
	expect(rows.find((row) => row.key === "a1")).toMatchObject({ ticked: false });
	expect(rows.find((row) => row.key === "a1x")).toMatchObject({ ticked: true, disabled: true });
	expect(rows.find((row) => row.key === "b")?.disabled).toBeUndefined();
	expect(omittedKeys(rows)).toEqual(["a1"]);
});

test("something brought by what is not in the plan stands on its own", () => {
	expect(draftRows({ items: [item("a", "gone")] }, new Set()).map((row) => row.depth)).toEqual([0]);
});
