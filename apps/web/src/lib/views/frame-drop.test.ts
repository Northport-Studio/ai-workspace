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
});
