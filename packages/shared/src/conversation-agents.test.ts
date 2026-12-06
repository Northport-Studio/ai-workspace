import { describe, expect, test } from "bun:test";
import { agentHandlesIn, agentSignature, proposalAs, proposalDiff, readLine, readLines, ruleAllows } from "./conversation-agents.ts";

describe("proposalAs", () => {
	const card = { kind: "project", state: "proposed", askedBy: { id: "alex" }, owner: null, mayConfirm: false, mayDecide: false, mayUndo: false };
	test("only the asker starts a project", () => {
		expect(proposalAs(card, "alex").mayConfirm).toBe(true);
		expect(proposalAs(card, "sam").mayConfirm).toBe(false);
		expect(proposalAs({ ...card, state: "confirmed" }, "alex").mayConfirm).toBe(false);
	});
	test("only the owner decides and undoes a change", () => {
		const change = { ...card, kind: "change", owner: { id: "mia" } };
		expect(proposalAs(change, "mia")).toMatchObject({ mayConfirm: false, mayDecide: true, mayUndo: false });
		expect(proposalAs(change, "alex")).toMatchObject({ mayConfirm: false, mayDecide: false, mayUndo: false });
		expect(proposalAs({ ...change, state: "applied" }, "mia")).toMatchObject({ mayDecide: false, mayUndo: true });
	});
});

describe("agentHandlesIn", () => {
	test("finds each handle once, case-insensitive", () => {
		expect(agentHandlesIn("@Claude can you look? and @codex too, @claude again")).toEqual(["claude", "codex"]);
	});
	test("ignores code, emails, references and unknown handles", () => {
		expect(agentHandlesIn("mail alex@claude.ai, run `@claude` or\n```\n@codex\n```\n[[person:u1]](@claude) @mia")).toEqual([]);
	});
	test("a handle at the start of a line counts", () => {
		expect(agentHandlesIn("@claude start a project")).toEqual(["claude"]);
	});
});

test("agentSignature", () => {
	expect(agentSignature("claude", "Alex")).toBe("Claude · Alex's agent");
});

describe("readLines", () => {
	test("the default window, its references and its own reads", () => {
		const lines = readLines({ recent: 8, thread: false, refs: ["T-44", "doc Roadmap", "T-44"], reads: [{ conversation: "cnv_1", before: 12, count: 50 }], here: "cnv_1" });
		expect(lines).toEqual(["the last 8 messages here", "T-44", "doc Roadmap", "50 older messages here before #12 (yard conversation read)"]);
		expect(readLine(lines)).toStartWith("Read: the last 8 messages here, T-44");
	});
	test("a thread", () => {
		expect(readLines({ recent: 3, thread: true, refs: [], reads: [], here: "c" })).toEqual(["this thread"]);
	});
});

describe("proposalDiff", () => {
	test("only changed fields, before and after", () => {
		const before = { title: "History", repos: [{ repo: "web", branch: "history" }], reviewers: ["Sam"] };
		const after = { title: "History", repos: [{ repo: "web", branch: "history-page" }], reviewers: ["Sam", "Mia"] };
		expect(proposalDiff(before, after)).toEqual([
			{ field: "repos", before: "web history", after: "web history-page" },
			{ field: "reviewers", before: "Sam", after: "Sam, Mia" },
		]);
	});
	test("nothing before: no diff", () => {
		expect(proposalDiff(null, { title: "x" })).toEqual([]);
	});
});

describe("ruleAllows", () => {
	const rules = [
		{ forUserId: "u1", scope: "thread" as const, threadRootId: "m1" },
		{ forUserId: "u2", scope: "project" as const, threadRootId: null },
		{ forUserId: "u3", scope: "once_per_thread" as const, threadRootId: null },
	];
	test("thread rule only in its thread", () => {
		expect(ruleAllows(rules, { userId: "u1", threadRootId: "m1", askedBeforeInThread: false })).toBe(true);
		expect(ruleAllows(rules, { userId: "u1", threadRootId: "m2", askedBeforeInThread: false })).toBe(false);
	});
	test("project rule everywhere, only for its person", () => {
		expect(ruleAllows(rules, { userId: "u2", threadRootId: null, askedBeforeInThread: false })).toBe(true);
		expect(ruleAllows(rules, { userId: "u9", threadRootId: null, askedBeforeInThread: false })).toBe(false);
	});
	test("once per thread asks the first time", () => {
		expect(ruleAllows(rules, { userId: "u3", threadRootId: "m5", askedBeforeInThread: false })).toBe(false);
		expect(ruleAllows(rules, { userId: "u3", threadRootId: "m5", askedBeforeInThread: true })).toBe(true);
	});
});
