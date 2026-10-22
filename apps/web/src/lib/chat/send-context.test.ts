// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { sendContext } from "./send-context.ts";

const BLOCK = "blk_aaaaaaaaaaaaaaaaaaaaaaaaaa";
const SHEET = "sht_cccccccccccccccccccccccc";

describe("what a request gives as context", () => {
	test("chips become things, each with its tab; a workspace file goes by its path", () => {
		const sent = sendContext([{ kind: "block", id: BLOCK, label: "Copy", sheetId: SHEET }, { kind: "doc", id: "doc_abcdef", label: "Plan" }, { kind: "file", id: "uploads/a.png", path: "uploads/a.png" }], ["uploads/b.png"]);
		expect(sent.context).toEqual([{ kind: "block", id: BLOCK, label: "Copy", scope: { sheetId: SHEET } }, { kind: "doc", id: "doc_abcdef", label: "Plan" }]);
		expect(sent.contextPaths).toEqual(["uploads/b.png", "uploads/a.png"]);
	});

	test("a prototype is its block, and screens of it are one block narrowed to them", () => {
		expect(sendContext([{ kind: "prototype", id: BLOCK }]).context).toEqual([{ kind: "block", id: BLOCK, blockType: "prototype" }]);
		expect(sendContext([{ kind: "block", id: `${BLOCK}#form` }, { kind: "block", id: `${BLOCK}#list` }]).context).toEqual([{ kind: "block", id: BLOCK, parts: ["form", "list"] }]);
	});

	test("a whole block wins over a screen of it", () => {
		expect(sendContext([{ kind: "block", id: `${BLOCK}#form` }, { kind: "block", id: BLOCK }]).context).toEqual([{ kind: "block", id: BLOCK }]);
	});
});
