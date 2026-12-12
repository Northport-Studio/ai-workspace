// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { droppedRefs } from "./frame-drop.ts";

describe("droppedRefs", () => {
	test("the app's items become keys, once each; links are urls; bare text is nothing", () => {
		const items = JSON.stringify([
			{ type: "doc", id: "doc_spec", label: "Checkout spec", source: {} },
			{ type: "doc", id: "doc_spec", label: "Checkout spec", source: {} },
			{ type: "task", id: "t_1", label: "Slow checkout", source: {} },
			{ type: "text", id: "t", label: "Some words", source: {} },
		]);
		expect(droppedRefs({ items, uris: "", text: "Checkout spec" })).toEqual([
			{ ref: "doc:doc_spec", kind: "doc", label: "Checkout spec" },
			{ ref: "task:t_1", kind: "task", label: "Slow checkout" },
		]);
		expect(droppedRefs({ items: "", uris: "https://example.com/brief", text: "" })).toEqual([{ ref: "url:https://example.com/brief", kind: "url", label: expect.any(String) }]);
		expect(droppedRefs({ items: "", uris: "", text: "just words" })).toEqual([]);
		expect(droppedRefs({ items: "not json", uris: "", text: "" })).toEqual([]);
	});

	test("a canvas block, a repository's file and a feedback row from a peek are things a ticket takes", () => {
		const items = JSON.stringify([
			{ type: "block:note", id: "blk_1", label: "Launch notes", source: { sheetId: "sht_1" } },
			{ type: "file", id: "src/app.ts", label: "app.ts", source: { repoId: "rep_1", path: "src/app.ts" } },
			{ type: "entity", id: "feedback:fbe_1", label: "Dark mode", source: {} },
		]);
		const got = droppedRefs({ items, uris: "", text: "" });
		expect(got.map((p) => p.kind)).toEqual(["block", "file", "feedback"]);
		expect(got[0]!.ref).toStartWith("block:blk_1");
		expect(got[1]!.ref).toContain("src/app.ts");
		expect(got[1]!.ref).toContain("rep_1");
		expect(got[2]).toEqual({ ref: "feedback:fbe_1", kind: "feedback", label: "Dark mode" });
	});
});
