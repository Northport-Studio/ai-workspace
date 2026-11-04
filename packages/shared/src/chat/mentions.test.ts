import { describe, expect, test } from "bun:test";
import { fileMentionKey, groupMentions, mentionFileName, mentionSegments, refOfContext } from "./mentions.ts";

const HOME = "/home/ws/workspace/proj";

describe("mentionSegments", () => {
	test("a known file becomes a chip, the words around it stay", () => {
		const segments = mentionSegments(`look at @apps/web/x.ts please`, { files: [`${HOME}/apps/web/x.ts`] });
		expect(segments).toEqual([
			{ kind: "text", text: "look at " },
			{ kind: "file", text: "@apps/web/x.ts", path: `${HOME}/apps/web/x.ts`, name: "x.ts" },
			{ kind: "text", text: " please" },
		]);
	});

	test("a path with spaces and dots matches as a whole", () => {
		const path = `${HOME}/docs/my notes.v2.md`;
		const segments = mentionSegments(`see @docs/my notes.v2.md.`, { files: [path] });
		expect(segments.map((s) => s.kind)).toEqual(["text", "file", "text"]);
		expect(segments[1]).toMatchObject({ text: "@docs/my notes.v2.md", path });
		expect(segments[2]).toEqual({ kind: "text", text: "." });
	});

	test("an email address and an unknown @word stay text", () => {
		const text = "mail me@x.ts or ask @foo";
		expect(mentionSegments(text, { files: [`${HOME}/x.ts`], people: [{ id: "u1", name: "Ann" }] })).toEqual([{ kind: "text", text }]);
	});

	test("an @ at the end stays text", () => {
		expect(mentionSegments("ends with @", { files: ["a.ts"] })).toEqual([{ kind: "text", text: "ends with @" }]);
	});

	test("two mentions back to back", () => {
		const segments = mentionSegments("@a.ts @b.ts", { files: [`${HOME}/a.ts`, `${HOME}/b.ts`] });
		expect(segments.map((s) => s.kind)).toEqual(["file", "text", "file"]);
	});

	test("the longest person name wins, case-insensitive", () => {
		const people = [
			{ id: "u1", name: "Ann" },
			{ id: "u2", name: "Ann Lee" },
		];
		expect(mentionSegments("thanks @ann lee!", { people })[1]).toEqual({ kind: "person", text: "@ann lee", id: "u2", name: "Ann Lee" });
		expect(mentionSegments("thanks @Ann, ok", { people })[1]).toMatchObject({ kind: "person", id: "u1" });
	});

	test("a name that only prefixes a longer word is not a mention", () => {
		expect(mentionSegments("@Annabel", { people: [{ id: "u1", name: "Ann" }] })).toEqual([{ kind: "text", text: "@Annabel" }]);
	});

	test("an upload is named by the name people see", () => {
		const path = `${HOME}/.yard/attachments/jknh2wdf-notes.txt`;
		expect(mentionSegments("read @notes.txt", { files: [path] })[1]).toEqual({ kind: "file", text: "@notes.txt", path, name: "notes.txt" });
	});

	test("no mentions known: the text as one piece", () => {
		expect(mentionSegments("hi @x", {})).toEqual([{ kind: "text", text: "hi @x" }]);
		expect(mentionSegments("", {})).toEqual([]);
	});
});

describe("groupMentions", () => {
	test("groups by kind in the fixed order, without empty groups", () => {
		const groups = groupMentions(
			[
				{ id: "flw_1", type: "flow", title: "Sign in" },
				{ id: "blk_1", type: "note", title: "Notes" },
				{ id: "doc_1", type: "doc", title: "Plan" },
				{ id: "repo_1", type: "repo", title: "ai-workspace" },
			],
			[`${HOME}/a.ts`],
		);
		expect(groups.map((g) => g.label)).toEqual(["Docs", "Blocks", "Repositories", "Monitors", "Files"]);
		expect(groups[3]!.items[0]!.ref).toMatchObject({ kind: "monitor", blockType: "flow" });
	});

	test("the same thing twice is listed once, and skipped keys are left out", () => {
		const groups = groupMentions([{ id: "blk_1", type: "note", title: "Notes" }, { id: "blk_1", type: "note", title: "Notes" }], [`${HOME}/a.ts`, `${HOME}/a.ts`, `${HOME}/b.ts`], { skip: [fileMentionKey(`${HOME}/b.ts`)] });
		expect(groups.map((g) => g.items.length)).toEqual([1, 1]);
		expect(groups[1]!.items[0]!.label).toBe("a.ts");
	});

	test("a block keeps its type and sheet", () => {
		expect(refOfContext({ id: "blk_9", type: "prototype", title: "Home", sheetId: "sht_1" })).toEqual({ kind: "block", id: "blk_9", label: "Home", blockType: "prototype", scope: { sheetId: "sht_1" } });
	});

	test("a file in the context is named by its file name", () => {
		expect(refOfContext({ id: ".yard/attachments/qv2wfy69-brief.txt", type: "file", title: ".yard/attachments/qv2wfy69-brief.txt" })).toMatchObject({ kind: "file", label: "brief.txt" });
	});

	test("an upload's random prefix is left out of its name", () => {
		expect(mentionFileName(".yard/attachments/jknh2wdf-notes.txt")).toBe("notes.txt");
		expect(mentionFileName("src/jknh2wdf-notes.txt")).toBe("jknh2wdf-notes.txt");
	});
});
