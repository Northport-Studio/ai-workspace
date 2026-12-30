// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CodeSuggestion } from "@yard/shared/contract";
import { CodeSuggestions, suggestionLines, suggestionQuestion, suggestionTitle, type SuggestionsIO } from "./suggestions.svelte.ts";

const ROOT = { scope: "worktree" as const, container: "shed-41", repo: "shed-tool" };
const sug = (id: string, startLine: number, over: Partial<CodeSuggestion> = {}): CodeSuggestion => ({
	id,
	path: "src/buffer.ts",
	startLine,
	endLine: startLine,
	before: "old\n",
	after: "new\n",
	note: "",
	author: { kind: "agent", name: "Claude" },
	runId: null,
	status: "open",
	createdAt: "2026-12-30T10:00:00Z",
	...over,
});

function fake(list: CodeSuggestion[], fail?: { code: string }) {
	const calls: string[] = [];
	const io: SuggestionsIO = {
		list: async () => list.map((s) => ({ ...s })),
		decide: async (_ws, _root, id, verdict) => {
			calls.push(`${verdict}:${id}`);
			if (fail) throw Object.assign(new Error(fail.code), fail);
			const found = list.find((s) => s.id === id)!;
			found.status = verdict === "accept" ? "accepted" : "rejected";
			return { ...found };
		},
	};
	return { io, calls };
}

describe("code suggestions", () => {
	test("lines and title", () => {
		expect(suggestionLines({ startLine: 4, before: "a\nb\n", after: "c\n" })).toEqual([
			{ kind: "del", line: 4, text: "a" },
			{ kind: "del", line: 5, text: "b" },
			{ kind: "add", line: 4, text: "c" },
		]);
		expect(suggestionTitle(sug("sug_1", 3, { endLine: 5 }))).toBe("Claude suggests a change on lines 3–5");
		expect(suggestionTitle(sug("sug_1", 3, { note: "Flush on reload" }))).toBe("Claude suggests: Flush on reload");
	});

	test("follows the open file and walks its open suggestions round", async () => {
		const { io } = fake([sug("sug_b", 20), sug("sug_a", 4), sug("sug_x", 1, { path: "other.ts" }), sug("sug_done", 9, { status: "rejected" })]);
		const s = new CodeSuggestions("ws_1", ROOT, { notify: () => {} }, io);
		s.use("src/buffer.ts");
		await s.load();
		expect(s.open.map((x) => x.id)).toEqual(["sug_a", "sug_b"]);
		expect(s.openCount).toBe(3);
		expect(s.current?.id).toBe("sug_a");
		s.step(1);
		expect(s.current?.id).toBe("sug_b");
		s.step(1);
		expect(s.current?.id).toBe("sug_a");
		s.step(-1);
		expect(s.current?.id).toBe("sug_b");
	});

	test("accept applies, tells the editor and moves on; reject leaves the file", async () => {
		const { io, calls } = fake([sug("sug_a", 4), sug("sug_b", 20)]);
		const accepted: string[] = [];
		const notes: string[] = [];
		const s = new CodeSuggestions("ws_1", ROOT, { notify: (t) => void notes.push(t), accepted: (x) => void accepted.push(x.id) }, io);
		s.use("src/buffer.ts");
		await s.load();
		expect(await s.accept()).toBe(true);
		expect(accepted).toEqual(["sug_a"]);
		expect(s.current?.id).toBe("sug_b");
		expect(await s.reject()).toBe(true);
		expect(accepted).toEqual(["sug_a"]);
		expect(calls).toEqual(["accept:sug_a", "reject:sug_b"]);
		expect(s.current).toBeNull();
		expect(notes).toEqual(["Suggestion applied", "Suggestion rejected"]);
	});

	test("a stale accept marks it stale and says why", async () => {
		const { io } = fake([sug("sug_a", 4)], { code: "suggestion_stale" });
		const notes: string[] = [];
		const s = new CodeSuggestions("ws_1", ROOT, { notify: (t) => void notes.push(t) }, io);
		s.use("src/buffer.ts");
		await s.load();
		expect(await s.accept()).toBe(false);
		expect(s.all[0]!.status).toBe("stale");
		expect(s.current).toBeNull();
		expect(notes[0]).toContain("can no longer be applied");
	});

	test("a root that is not a worktree asks for nothing", async () => {
		let asked = 0;
		const s = new CodeSuggestions("ws_1", { scope: "workspace" }, { notify: () => {} }, { list: async () => (asked++, []), decide: async () => Promise.reject(new Error("no")) });
		s.use("a.ts");
		await s.load();
		expect(asked).toBe(0);
		expect(s.enabled).toBe(false);
	});

	test("Ask about this quotes the place and the change as a diff", () => {
		const q = suggestionQuestion(sug("s1", 3, { endLine: 4, before: "a\nb\n", after: "c\n", note: "tidy" }));
		expect(q).toBe(["About the suggested change in src/buffer.ts:3-4 (tidy):", "```diff", "- a", "- b", "+ c", "```", ""].join("\n"));
		expect(suggestionQuestion(sug("s2", 7)).split("\n")[0]).toBe("About the suggested change in src/buffer.ts:7:");
	});
});
