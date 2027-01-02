// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { runCard, runCardOfMeta, testsOf, toolName } from "./run-card.ts";

/** `chat_message.meta` as kept over time: each shape a runner version wrote. */
const FIXTURES = {
	// Today: activity with kinds, done/ok, JSON input; subagents with status; agent.
	current: {
		turnId: "trn_1",
		agent: { provider: "claude", model: "opus" },
		activity: [
			{ id: "t1", kind: "read", label: "Read login.ts", detail: "src/login.ts", done: true, ok: true, input: '{"file_path":"src/login.ts"}' },
			{ id: "t2", kind: "edit", label: "Edited login.ts", detail: "src/login.ts", done: true, ok: true, input: JSON.stringify({ file_path: "src/login.ts", old_string: "a\nb", new_string: "a\nb\nc\nd" }) },
			{ id: "t3", kind: "read", label: "Fetched https://example.com/spec", done: true, ok: true },
			{ id: "t4", kind: "run", label: "Ran bun test", detail: "bun test", done: true, ok: false, output: " 41 pass\n 2 fail\n 1 skip\nRan 44 tests" },
			{ id: "t5", kind: "other", label: "Delegated: check the docs", done: true },
			{ id: "t6", kind: "search", label: "Searched login", done: true, parent: "sub_1" },
		],
		subagents: [{ id: "sub_1", description: "Check the docs", status: "completed", toolUses: 3, durationMs: 41_000, startedAt: "2026-03-01T10:00:00Z", canStop: false }],
	},
	// Before `ok` and `input` (2025): only kind, label, done.
	noOk: { activity: [{ id: "x1", kind: "edit", label: "Wrote notes.md", done: true }] },
	// Before `done` was kept: a turn that ended read as done.
	noDone: { activity: [{ id: "y1", kind: "run", label: "Ran ls" }, { id: "y2", label: "Read a.ts" }] },
	// Rows of nothing (a demo, a runner that sent empty events) and an unknown kind.
	empty: { activity: [{}, {}, { label: "Thought", kind: "think" }] },
	// A failed turn: error with a message; a multi-edit.
	failed: { error: { message: "The machine went offline", auth: false, code: "runner_offline" }, activity: [{ id: "z", kind: "edit", label: "Edited 2 files", done: true, input: JSON.stringify({ edits: [{ old_string: "x", new_string: "y\nz" }, { old_string: "q", new_string: "" }] }) }] },
	// An apply_patch call (codex).
	patch: { activity: [{ id: "p", kind: "edit", label: "Edited a.ts", done: true, input: JSON.stringify({ patch: "*** Begin Patch\n*** Update File: a.ts\n-old\n+new\n+more\n*** End Patch" }) }] },
	// A plain reply.
	plain: { turnId: "trn_2" },
	// Versioned envelope.
	versioned: { v: 1, activity: [{ id: "v", kind: "read", label: "Read x", done: true }] },
	cancelled: { cancelled: true, activity: [{ id: "c", kind: "run", label: "Ran sleep 100", done: true }] },
} as const;

describe("run cards from turn activity (W11)", () => {
	test("edits that do not say their lines are counted as files, never as +0 −0", () => {
		const edit = (id: string, path: string, input?: string) => ({ id, kind: "edit", label: `Edited ${path}`, detail: path, done: true, ok: true, ...(input ? { input } : {}) });
		expect(runCard({ activity: [edit("a", "src/a.ts"), edit("b", "src/b.ts")] })!.sub).toBe("2 tool calls · 2 files edited");
		expect(runCard({ activity: [edit("a", "src/a.ts"), edit("b", "src/b.ts", JSON.stringify({ old_string: "x", new_string: "y" }))] })!.sub).not.toContain("+");
	});

	test("today's shape: tools, +x −y, fetch, tests bar, subagents, diff", () => {
		const card = runCardOfMeta(FIXTURES.current)!;
		expect(card.provider).toBe("claude");
		expect(card.tools.map((t) => toolName(t.kind))).toEqual(["read", "edit", "fetch", "bash", "agent"]);
		expect(card.edits).toEqual({ added: 4, removed: 2, files: 1 });
		expect(card.tests).toEqual({ passed: 41, failed: 2, skipped: 1, command: "bun test" });
		expect(card.status).toBe("failed");
		expect(card.subagents).toEqual([{ id: "sub_1", label: "Check the docs", status: "done", time: "3 tools · 41 s" }]);
		expect(card.diff).toBe(true);
		expect(card.sub).toBe("5 tool calls · +4 −2 · 1 subagent");
	});

	test("rows without ok or input still show; edit counts unknown are null", () => {
		const card = runCardOfMeta(FIXTURES.noOk)!;
		expect(card.tools[0]).toMatchObject({ kind: "edit", status: "done", added: null, removed: null });
		expect(card.status).toBe("done");
	});

	test("rows without done: done after the turn, running while it is live", () => {
		expect(runCardOfMeta(FIXTURES.noDone)!.tools.map((t) => t.status)).toEqual(["done", "done"]);
		const live = runCardOfMeta(FIXTURES.noDone, true)!;
		expect(live.status).toBe("running");
		expect(live.diff).toBe(false);
	});

	test("empty rows are skipped; an unknown kind is other", () => {
		const card = runCardOfMeta(FIXTURES.empty)!;
		expect(card.tools).toHaveLength(1);
		expect(card.tools[0]!.kind).toBe("other");
	});

	test("a failed turn shows its error; multi-edit counts", () => {
		const card = runCardOfMeta(FIXTURES.failed)!;
		expect(card.status).toBe("failed");
		expect(card.error).toBe("The machine went offline");
		expect(card.edits).toMatchObject({ added: 2, removed: 2 });
	});

	test("apply_patch counts", () => {
		expect(runCardOfMeta(FIXTURES.patch)!.edits).toMatchObject({ added: 2, removed: 1 });
	});

	test("a plain reply has no card", () => {
		expect(runCardOfMeta(FIXTURES.plain)).toBeNull();
	});

	test("the versioned envelope reads the same", () => {
		expect(runCardOfMeta(FIXTURES.versioned)!.tools).toHaveLength(1);
	});

	test("stopped turns read as failed and say so", () => {
		const card = runCardOfMeta(FIXTURES.cancelled)!;
		expect(card.status).toBe("failed");
		expect(card.sub).toContain("stopped");
	});

	test("an unreadable meta has no card, and does not throw", () => {
		expect(runCardOfMeta({ activity: "nope" })).toBeNull();
		expect(runCardOfMeta({ error: { nope: 1 } })).toBeNull();
		expect(runCard({ activity: "nope" as unknown })).toBeNull();
	});

	test("tests: the last test command's counts; non-test commands ignored", () => {
		expect(testsOf([{ id: "a", kind: "run", label: "Ran ls", detail: "ls", done: true, output: "3 pass" }])).toBeNull();
		expect(testsOf([{ id: "a", kind: "run", label: "Ran pytest", detail: "pytest -q", done: true, output: "5 passed, 1 failed in 2.1s" }])).toEqual({ passed: 5, failed: 1, skipped: 0, command: "pytest -q" });
	});
});
