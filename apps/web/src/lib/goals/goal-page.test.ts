// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test`
import { describe, expect, test } from "bun:test";
import { dropAction, otherCard, projectCard, reviewNote, waitingCards, type GoalProjectCardDto } from "./board-cards.ts";
import { alsoRunning, goalHref, goalNotice } from "./goal-page.ts";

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
	test("a plan to approve has Approve plan, Edit plan and Not now", () => {
		const card = projectCard(project({ reason: "plan" }), "forYou", { plan: ["Signed links"] });
		expect(card.label).toBe("New project");
		expect(card.list?.lines).toEqual(["Signed links"]);
		expect(ids(card)).toEqual(["approve-plan", "edit-plan", "not-now"]);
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
