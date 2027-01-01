// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CommentThread } from "@yard/shared/contract";
import { changeRuns, changesChip, editsForThread, firstLine, type DocEdit } from "./agent-changes.svelte.ts";
import { discussedOf } from "./doc-comments.svelte.ts";

const edit = (over: Partial<DocEdit>): DocEdit =>
	({
		id: "de_1",
		docId: "doc_1",
		chatId: "chat_1",
		chatMessageId: null,
		batchId: "b1",
		position: 0,
		mode: "direct",
		agent: "claude",
		userId: "u1",
		userName: "Sam",
		before: "Old words",
		after: "New words",
		state: "applied",
		createdAt: "2026-12-01T10:00:00Z",
		...over,
	}) as DocEdit;

const thread = (over: Partial<CommentThread>): CommentThread =>
	({ id: "th_1", workspaceId: "ws", containerId: null, anchor: { kind: "text", doc: "doc", docId: "doc_1", quote: "the launch date" }, resolved: false, resolvedBy: null, createdAt: "2026-12-01T09:00:00Z", comments: [], sent: null, ...over }) as CommentThread;

describe("agent changes", () => {
	test("runs group a request's edits, newest run first, counting what waits and what is in the doc", () => {
		const runs = changeRuns([
			edit({ id: "a", batchId: "b1", position: 1, createdAt: "2026-12-01T10:00:00Z" }),
			edit({ id: "b", batchId: "b1", position: 0, state: "proposed", createdAt: "2026-12-01T10:00:00Z" }),
			edit({ id: "c", batchId: "b2", chatId: "chat_2", createdAt: "2026-12-02T10:00:00Z", state: "undone" }),
		]);
		expect(runs.map((r) => r.id)).toEqual(["b2", "b1"]);
		expect(runs[1]!.edits.map((e) => e.id)).toEqual(["b", "a"]);
		expect(runs[1]).toMatchObject({ agent: "Claude", proposed: 1, kept: 1, chatId: "chat_1" });
	});

	test("the save-state chip says how much an agent changed", () => {
		expect(changesChip([])).toBeNull();
		expect(changesChip([edit({ state: "undone" })])).toBeNull();
		expect(changesChip([edit({ id: "1" }), edit({ id: "2", state: "accepted" }), edit({ id: "3" })])).toBe("Claude changed 3 sections");
		expect(changesChip([edit({ id: "1" }), edit({ id: "2", state: "proposed" })])).toBe("Claude changed 1 section · 1 to review");
		expect(changesChip([edit({ state: "proposed" })])).toBe("Claude suggests 1 change");
		expect(changesChip([edit({ id: "1", agent: "codex" }), edit({ id: "2" })])).toBe("Agents changed 2 sections");
	});

	test("a comment's proposals: those of the chat it was sent to, else those replacing its passage", () => {
		const edits = [
			edit({ id: "p1", state: "proposed", before: "We ship **the launch date** in May.", chatId: "chat_9" }),
			edit({ id: "p2", state: "proposed", before: "Something else", chatId: "chat_3" }),
			edit({ id: "done", state: "applied", before: "the launch date" }),
		];
		expect(editsForThread(thread({}), edits).map((e) => e.id)).toEqual(["p1"]);
		expect(editsForThread(thread({ sent: { at: "", by: null, agent: "Claude", chatId: "chat_3", messageId: null } }), edits).map((e) => e.id)).toEqual(["p2"]);
		expect(editsForThread(thread({ anchor: { kind: "object" } }), edits)).toEqual([]);
	});

	test("first line, and passages marked once per quote with their open threads", () => {
		expect(firstLine("\n  \n First \nsecond")).toBe("First");
		const opened: string[] = [];
		const marks = discussedOf([thread({ id: "a" }), thread({ id: "b" }), thread({ id: "c", resolved: true }), thread({ id: "d", anchor: { kind: "object" } })], (t) => opened.push(t.id));
		expect(marks.map((m) => m.label)).toEqual(["2 comments"]);
		marks[0]!.onopen();
		expect(opened).toEqual(["a"]);
	});
});
