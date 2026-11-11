// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test`
import { describe, expect, test } from "bun:test";
import { dropAction, otherCard, projectCard, reviewNote, waitingCards, type GoalProjectCardDto } from "./board-cards.ts";
import { alsoRunning, budgetError, budgetText, goalControl, goalFacts, goalHref, goalNotice, goalProgress, metText, parseBudget, span, stallText, suggestedBudget, type GoalDto } from "./goal-page.ts";
import { contextKind, withContext } from "./goal-context.ts";

const project = (over: Partial<GoalProjectCardDto> = {}): GoalProjectCardDto => ({
	kind: "project",
	id: "ctr_1",
	slug: "uploads",
	title: "Resumable uploads",
	status: "draft",
	agentState: "idle",
	position: 0,
	research: false,
	reason: null,
	blocked: null,
	blockedReason: null,
	deferred: false,
	approvedBy: null,
	latestScreenshot: null,
	criteria: { done: 0, total: 3 },
	...over,
});
const ids = (card: { actions: { id: string }[] }) => card.actions.map((action) => action.id);

describe("a project's card", () => {
	test("a plan to approve has Approve plan, Edit and Later", () => {
		const card = projectCard(project({ reason: "plan" }), "forYou", { plan: ["Signed links"] });
		expect(card.label).toBe("Plan");
		expect(card.list?.lines).toEqual(["Signed links"]);
		expect(ids(card)).toEqual(["approve-plan", "edit-plan", "not-now"]);
		expect(card.actions.map((action) => action.label)).toEqual(["Approve plan", "Edit", "Later"]);
	});

	test("Done says when it was merged; Working names its agent, and reads Paused while the goal is held", () => {
		expect(projectCard(project({ status: "done" }), "done", { at: "Oct 30" })).toMatchObject({ label: "Merged", body: "Oct 30" });
		const working = projectCard(project({ status: "ready", criteria: { done: 2, total: 4 } }), "working", { working: "Claude working", agent: "claude" });
		expect(working).toMatchObject({ agent: "claude", body: "Claude working, 2 of 4 met" });
		expect(projectCard(project({ status: "ready", criteria: { done: 2, total: 4 } }), "working", { held: true }).body).toBe("Paused at 2 of 4 met");
	});

	test("ready to merge has Approve, See report and Send back, and says where it goes", () => {
		const card = projectCard(project({ reason: "ready", status: "done" }), "forYou", { into: "goal/assets" });
		expect(card.mono).toBe("Into goal/assets");
		expect(ids(card)).toEqual(["merge", "see-report", "send-back"]);
	});

	test("a project with no account is a review card that says so", () => {
		const card = projectCard(project({ reason: "no_account", blocked: "no_account", blockedReason: "Nobody has an account." }), "forYou");
		expect(card.body).toBe("Nobody has an account.");
		expect(ids(card)).toContain("connect");
	});

	test("a project with no repository is research, and one that waits asks for help", () => {
		expect(projectCard(project({ research: true, status: "ready" }), "working").label).toBe("Research");
		expect(projectCard(project({ status: "ready", agentState: "awaiting_input" }), "working").label).toBe("Asks for help");
	});

	test("Next up says why it waits, and a card put off can come back", () => {
		expect(ids(projectCard(project({ deferred: true }), "nextUp"))).toEqual(["bring-back"]);
		expect(projectCard(project({ approvedBy: { id: "u", name: "Alex" } }), "nextUp").body).toContain("Alex");
	});
});

describe("other cards", () => {
	test("a decision, a doc edit and an app change have their buttons", () => {
		expect(ids(otherCard({ kind: "decision", id: "d", section: "Scale", key: "Users", value: "40", why: "" }, null))).toEqual(["yes", "no", "talk"]);
		const edit = otherCard({ kind: "doc_edit", id: "e", docId: "doc", chatId: "c", before: "", after: "Keep it free", createdAt: "" }, "doc");
		expect(edit.label).toBe("Goal doc edit");
		expect(ids(edit)).toEqual(["keep", "undo"]);
		expect(ids(otherCard({ kind: "app", id: "a", chatId: "c", messageId: "m", index: 0, containerId: null, repo: "r", name: "web", change: "add", why: null, lines: [], secrets: [] }, null))).toEqual(["apply", "reject"]);
	});

	test("the agent's question is a card, the other waits are cards of their own already", () => {
		const cards = waitingCards({ waiting: [{ kind: "question", title: "Which?", detail: "" }, { kind: "merge", title: "Ready", detail: "" }] });
		expect(cards.map((card) => card.label)).toEqual(["Question"]);
	});
});

describe("a drop is the card's button", () => {
	test("the same action as the buttons, or nothing", () => {
		expect(dropAction(project({ reason: "plan" }), "forYou", "working")).toBe("approve-plan");
		expect(dropAction(project({ reason: "plan" }), "forYou", "nextUp")).toBe("not-now");
		expect(dropAction(project({ reason: "ready" }), "forYou", "done")).toBe("merge");
		expect(dropAction(project({ deferred: true }), "nextUp", "forYou")).toBe("bring-back");
		expect(dropAction(project(), "working", "done")).toBeNull();
		expect(dropAction(project(), "done", "nextUp")).toBeNull();
		expect(dropAction(project(), "working", "working")).toBe("move");
		expect(dropAction({ kind: "doc_edit", id: "e", docId: "d", chatId: "c", before: "", after: "", createdAt: "" }, "forYou", "done")).toBe("keep");
		expect(dropAction({ kind: "decision", id: "d", section: "", key: "", value: "", why: "" }, "forYou", "done")).toBeNull();
	});
});

describe("the page's words", () => {
	test("the review cap, the address of a tab, and what else runs", () => {
		expect(reviewNote({ reviewCount: 4, reviewCap: 8 })).toBe("4 of 8, then work pauses");
		expect(goalHref("/o/w/x", "gol_1")).toBe("/o/w/x/g/gol_1");
		expect(goalHref("/o/w/x", "gol_1", "doc")).toBe("/o/w/x/g/gol_1?tab=doc");
		expect(alsoRunning([{ id: "a", title: "A", state: "running" }, { id: "b", title: "B", state: "paused" }, { id: "c", title: "C", state: "waiting" }], "a")).toEqual(["C"]);
	});

	test("the notice says what holds the goal up beyond a card", () => {
		expect(goalNotice({ state: "running", waitingFor: "stuck", stalls: 3, decisions: null })?.action?.id).toBe("retry");
		expect(goalNotice({ state: "error", waitingFor: null, stalls: 0, decisions: null })?.action?.id).toBe("retry");
		expect(goalNotice({ state: "running", waitingFor: null, stalls: 0, decisions: null })).toBeNull();
	});
});

describe("the goal's header", () => {
	const NOW = Date.parse("2026-11-07T12:00:00Z");
	const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
	const goal = (over: Partial<GoalDto> = {}): GoalDto =>
		({
			state: "running",
			waitingFor: null,
			closedAt: null,
			projects: { total: 9, running: 1, review: 0, done: 3 },
			waiting: [],
			openQuestion: null,
			createdAt: ago(432),
			pausedAt: null,
			updatedAt: ago(4),
			iteration: null,
			iterations: [{ id: "i", index: 1, reason: "first", detail: null, phase: "build", summary: null, startedAt: ago(10), endedAt: ago(4), outcome: "progress", running: false }],
			usage: { agentMs: 0, costUsd: 18, turns: 3 },
			statement: "the chat app runs for 100 users",
			context: [],
			budgetCents: null,
			pausedReason: null,
			...over,
		}) as GoalDto;
	const stalled = goal({ state: "waiting", waitingFor: "question", openQuestion: "Grow to 100k users without a rewrite?", projects: { total: 9, running: 0, review: 0, done: 3 }, iterations: [{ ...goal().iterations[0]!, endedAt: ago(42) }] });

	test("spans read in hours and minutes", () => {
		expect(span(432 * 60_000)).toBe("7 h 12 min");
		expect(span(42 * 60_000)).toBe("42 min");
		expect(span(26 * 3_600_000)).toBe("1 d 2 h");
	});

	test("a goal at work: 3 of 9 done, its facts, and Pause", () => {
		expect(goalProgress(goal(), NOW).label).toBe("3 of 9 done");
		expect(goalFacts(goal(), NOW).map((fact) => `${fact.label} ${fact.value}`)).toEqual(["Running for 7 h 12 min", "Spent $18", "Last progress 4 min ago", "Done when the chat app runs for 100 users"]);
		expect(goalControl(goal(), NOW, true)).toEqual({ id: "pause", label: "Pause" });
	});

	test("stalled on a question: Stalled, Ran for, Pause still offered, and the band", () => {
		expect(goalProgress(stalled, NOW)).toMatchObject({ label: "Stalled", tone: "warn" });
		expect(goalFacts(stalled, NOW)[0]!.label).toBe("Ran for");
		expect(goalControl(stalled, NOW, true)).toEqual({ id: "pause", label: "Pause" });
		expect(goalControl(stalled, NOW, false)).toEqual({ id: "pause", label: "Pause" });
		expect(stallText(stalled, NOW)?.lead).toBe("No progress for 42 min.");
		// Waiting a short while is not stalled.
		expect(goalProgress({ ...stalled, iterations: goal().iterations }, NOW).label).toBe("3 of 9 done");
	});

	test("paused resumes, unless the runner is offline; a met goal still open can be paused and resumed; a closed one has no control", () => {
		expect(goalControl(goal({ state: "paused" }), NOW, true)).toEqual({ id: "resume", label: "Resume" });
		expect(goalControl(goal({ state: "paused" }), NOW, false)?.off?.short).toBe("Runner offline");
		const done = goal({ state: "done", waitingFor: "met", projects: { total: 9, running: 0, review: 0, done: 9 }, usage: { agentMs: 0, costUsd: 41, turns: 9 } });
		expect(goalControl(done, NOW, true)).toEqual({ id: "pause", label: "Pause" });
		expect(goalControl({ ...done, state: "paused" }, NOW, true)).toEqual({ id: "resume", label: "Resume" });
		expect(goalControl({ ...done, closedAt: ago(1) }, NOW, true)).toBeNull();
		expect(metText(done)?.lead).toBe("Done: the chat app runs for 100 users.");
		expect(metText(done)?.text).toBe("9 projects merged in 7 h 8 min for $41.");
	});

	test("a budget: Spent $18 of $50; reached, it reads Budget reached, Resume is off, and the band offers Raise to $80", () => {
		expect(goalFacts(goal({ budgetCents: 5_000 }), NOW)[1]).toMatchObject({ label: "Spent", value: "$18 of $50" });
		const reached = goal({ state: "paused", pausedReason: "budget", budgetCents: 5_000, usage: { agentMs: 0, costUsd: 50, turns: 9 }, projects: { total: 9, running: 0, review: 0, done: 6 } });
		expect(goalProgress(reached, NOW)).toMatchObject({ label: "Budget reached", tone: "warn" });
		expect(goalControl(reached, NOW, true)?.off?.short).toBe("Raise to resume");
		expect(budgetText(reached, ["Search", "Presence"])).toEqual({ lead: "Budget reached: $50 of $50.", text: "6 of 9 done; Search and Presence wait. Nothing more is spent.", raiseTo: 8_000 });
		// A person's pause is not the budget's.
		expect(budgetText({ ...reached, pausedReason: "person" }, [])).toBeNull();
		expect(suggestedBudget(1_000, 12.4)).toBe(3_000);
	});

	test("a typed budget is dollars above what was spent", () => {
		expect(parseBudget("$80")).toBe(8_000);
		expect(parseBudget("12.50")).toBe(1_250);
		expect(parseBudget("ten")).toBeNull();
		expect(parseBudget("0.5")).toBeNull();
		expect(budgetError("18", 18)).toBe("It spent $18 already: set more than that, or pause the goal.");
		expect(budgetError("50", 18)).toBeNull();
	});
});

describe("the goal's context", () => {
	test("a chip says its kind, and adding keeps what is there once", () => {
		expect(contextKind({ kind: "doc", id: "d" })).toBe("doc");
		expect(contextKind({ kind: "block", id: "b", blockType: "prototype" })).toBe("prototype");
		expect(contextKind({ kind: "repo", id: "r", repo: { repoId: "r", ref: { type: "branch", name: "main" } } })).toBe("main");
		const current = [{ ref: { kind: "doc" as const, id: "d" }, keptAs: "live" as const }];
		expect(withContext(current, [{ kind: "doc", id: "d" }])).toBeNull();
		expect(withContext(current, [{ kind: "goal", id: "g", label: "G" }])?.length).toBe(2);
	});
});
