// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { replyContext, replyPlaceholder, replyText } from "./frame-reply.svelte.ts";

describe("a frame's reply box (yard.reply)", () => {
	test("what it attaches goes as the chat composer gives it: files by path, docs and blocks as things", () => {
		const sent = replyContext([
			{ kind: "file", path: "uploads/shot.png", name: "shot.png" },
			{ kind: "doc", id: "doc_1", name: "Brief" },
			{ kind: "block", id: "blk_1", sheetId: null, blockType: "prototype", name: "Checkout" },
		]);
		expect(sent.contextPaths).toEqual(["uploads/shot.png"]);
		expect(sent.context?.map((c) => [c.kind, c.id])).toEqual([
			["doc", "doc_1"],
			["block", "blk_1"],
		]);
		expect(replyContext([])).toEqual({});
	});

	test("only attachments is a message too; the box says who reads it", () => {
		expect(replyText("  Looks good  ", 0)).toBe("Looks good");
		expect(replyText("", 1)).toBe("See the attachment.");
		expect(replyText(" ", 2)).toBe("See the attachments.");
		expect(replyText("", 0)).toBe("");
		expect(replyPlaceholder({ to: "Claude Code · Opus 5.5", placeholder: null })).toContain("Reply to Claude Code · Opus 5.5");
		expect(replyPlaceholder({ to: null, placeholder: "Answer" })).toBe("Answer");
	});
});
