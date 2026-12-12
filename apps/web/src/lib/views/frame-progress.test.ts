// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { FRAME_CHAT_MAX, frameChanges, frameChat, frameProgress } from "./frame-progress.ts";

describe("frameProgress", () => {
	test("a project's progress file as a frame reads it: steps by phase, and how many are done", () => {
		expect(frameProgress(null)).toBeNull();
		const step = (text: string, status: "done" | "in_progress" | "pending") => ({ n: null, text, status, note: "a note", commit: null });
		const out = frameProgress({
			state: "working",
			currentPhase: 2,
			updated: "2026-12-11",
			lastAction: "Wrote the overview",
			phases: [
				{ title: null, steps: [] },
				{ title: "Phase 1", steps: [step("Read", "done"), step("Plan", "done")] },
				{ title: "Phase 2", steps: [step("Build", "in_progress"), step("Test", "pending")] },
			],
		});
		expect(out).toEqual({
			state: "working",
			lastAction: "Wrote the overview",
			updated: "2026-12-11",
			done: 2,
			total: 4,
			phases: [
				{ title: "Phase 1", steps: [{ text: "Read", status: "done" }, { text: "Plan", status: "done" }] },
				{ title: "Phase 2", steps: [{ text: "Build", status: "in_progress" }, { text: "Test", status: "pending" }] },
			],
		});
	});
});

describe("frameChat and frameChanges", () => {
	const msg = (role: "user" | "agent" | "system", text: string, extra: Record<string, unknown> = {}) => ({ role, author: role === "user" ? { name: "Henrik" } : null, text, createdAt: "2026-12-12T10:00:00Z", agent: role === "agent" ? { provider: "claude", model: "opus" } : null, questions: [], ...extra });

	test("the latest messages, oldest first: who wrote each, a question when the text is empty, no system notes", () => {
		const name = (p: string) => (p === "claude" ? "Claude Code" : p);
		const out = frameChat([msg("user", "Go"), msg("system", "Box ready"), msg("agent", "Done the plan"), msg("agent", "", { questions: [{ question: "Newest three?" }] }), msg("agent", "  ")], name);
		expect(out).toEqual([
			{ role: "user", who: "Henrik", text: "Go", at: "2026-12-12T10:00:00Z" },
			{ role: "agent", who: "Claude Code", text: "Done the plan", at: "2026-12-12T10:00:00Z" },
			{ role: "agent", who: "Claude Code", text: "Newest three?", at: "2026-12-12T10:00:00Z" },
		]);
		const many = Array.from({ length: 20 }, (_, i) => msg("user", `m${i}`));
		expect(frameChat(many, name).map((m) => m.text)).toEqual(many.slice(-FRAME_CHAT_MAX).map((m) => m.text));
	});

	test("changed files by repository", () => {
		expect(frameChanges([{ repo: "web", files: [{ path: "a.ts", status: "M", additions: 3, deletions: 1 }] }, { repo: "api", files: [] }])).toEqual([{ repo: "web", path: "a.ts", status: "M", additions: 3, deletions: 1 }]);
	});
});
