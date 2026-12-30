import { describe, expect, test } from "bun:test";
import { applyAgentEvent, groupItems, ITEM_GROUPS, itemGroup, itemKey, manualMove, overrideFor, parseItemKey, personMovedLast, priorityName, priorityValue, startedByPerson, statusAfterMove, statusForAgentEvent, type ItemStatusFields } from "./state.ts";
import { builtInView, BUILT_IN_VIEWS } from "../views/builtin.ts";

const t = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s));

describe("list groups (W 3.1)", () => {
	test("Needs you: awaiting input, error, review, a plan to approve, an open conflict", () => {
		expect(itemGroup({ state: { agentState: "awaiting_input" } }).status).toBe("needs_you");
		expect(itemGroup({ state: { agentState: "error" } }).status).toBe("needs_you");
		expect(itemGroup({ state: { status: "review" } }).status).toBe("needs_you");
		expect(itemGroup({ state: { planState: "waiting_approval" } }).status).toBe("needs_you");
		expect(itemGroup({ state: { openConflicts: 1, agentState: "idle" } }).status).toBe("needs_you");
	});
	test("Agents working: running or background, or a live run", () => {
		expect(itemGroup({ state: { agentState: "running" } }).status).toBe("agents_working");
		expect(itemGroup({ state: { agentState: "background" } }).status).toBe("agents_working");
		expect(itemGroup({ state: {}, runs: [{ state: "running" }] }).status).toBe("agents_working");
	});
	test("Queued: a queue entry, held by a limit included", () => {
		expect(itemGroup({ state: { agentState: "queued" } }).status).toBe("queued");
		expect(itemGroup({ state: {}, queue: [{ heldBy: "acct:week" }] })).toEqual({ status: "queued", reason: "held" });
	});
	test("Planned: planned with no queue entry and no active run", () => {
		expect(itemGroup({ state: { status: "planned" } }).status).toBe("planned");
		expect(itemGroup({ state: { status: "planned" }, queue: [{}] }).status).toBe("queued");
		expect(itemGroup({ state: { status: "planned" }, runs: [{ state: "starting" }] }).status).toBe("agents_working");
	});
	test("Done: done or dropped", () => {
		expect(itemGroup({ state: { status: "done", agentState: "running" } }).status).toBe("done");
		expect(itemGroup({ state: { statusOverride: "dropped" } }).status).toBe("done");
	});
	test("groupItems keeps all five groups in order, with counts", () => {
		const groups = groupItems(["a", "b", "c"], (x) => (x === "a" ? "done" : "planned"));
		expect(groups.map((g) => g.id)).toEqual(ITEM_GROUPS.map((g) => g.id));
		expect(groups.find((g) => g.id === "planned")!.count).toBe(2);
		expect(groups.find((g) => g.id === "queued")!.count).toBe(0);
	});
});

describe("who moves the stored status", () => {
	const empty: ItemStatusFields = { status: "planned", statusSetBy: null, statusSetAt: null, agentEventAt: null };

	test("agent events: turn start → working, awaiting input → review, merged → done", () => {
		expect(statusForAgentEvent("turn_started")).toBe("working");
		expect(statusForAgentEvent("awaiting_input")).toBe("review");
		expect(statusForAgentEvent("merged")).toBe("done");
		expect(applyAgentEvent(empty, "turn_started", t(1)).status).toBe("working");
		const ended = applyAgentEvent({ ...empty, status: "working" }, "turn_ended", t(2));
		expect(ended.status).toBe("working");
		expect(ended.agentEventAt).toEqual(t(2));
	});

	test("manual-move precedence: a person's move after the last agent event stays", () => {
		let f = applyAgentEvent(empty, "turn_started", t(1));
		const moved = manualMove("planned", "usr_ann", t(2));
		f = { ...f, ...moved, agentEventAt: f.agentEventAt };
		expect(personMovedLast(f)).toBe(true);
		f = applyAgentEvent(f, "awaiting_input", t(3));
		expect(f.status).toBe("planned");
		f = applyAgentEvent(f, "merged", t(4));
		expect(f.status).toBe("planned");
		expect(f.statusSetBy).toBe("usr_ann");
	});

	test("an agent event after the move hands the status back only when work is started again", () => {
		let f: ItemStatusFields = { status: "done", statusSetBy: "usr_ann", statusSetAt: t(5), agentEventAt: t(1) };
		f = startedByPerson(f, t(6));
		expect(personMovedLast(f)).toBe(false);
		expect(applyAgentEvent(f, "turn_started", t(7)).status).toBe("working");
	});

	test("a move older than the last agent event does not hold", () => {
		const f: ItemStatusFields = { status: "planned", statusSetBy: "usr_ann", statusSetAt: t(1), agentEventAt: t(2) };
		expect(applyAgentEvent(f, "turn_started", t(3)).status).toBe("working");
	});

	test("a manual move writes only status fields", () => {
		const m = manualMove("done", "usr_ann", t(1));
		expect(Object.keys(m).sort()).toEqual(["agentEventAt", "status", "statusOverride", "statusSetAt", "statusSetBy"]);
		expect(m.statusOverride).toBe("done");
		expect(overrideFor("working")).toBeNull();
	});

	test("the person's status shows while the agent is idle; an active agent still shows as working", () => {
		expect(statusAfterMove({ agentState: "idle", containerStatus: "ready" }, { status: "planned" }).status).toBe("planned");
		expect(statusAfterMove({ agentState: "running" }, { status: "planned" }).status).toBe("agents_working");
		expect(statusAfterMove({ agentState: "running" }, { status: "done" }).status).toBe("done");
	});
});

describe("keys and priorities", () => {
	test("keys", () => {
		expect(itemKey("SHED", 41)).toBe("SHED-41");
		expect(parseItemKey("shed-41")).toEqual({ key: "SHED", number: 41 });
		expect(parseItemKey("T-42")).toBeNull();
		expect(parseItemKey("SHED-0")).toBeNull();
		expect(parseItemKey("SHED41")).toBeNull();
	});
	test("priorities round-trip", () => {
		expect(priorityName(null)).toBe("none");
		expect(priorityName(9)).toBe("urgent");
		expect(priorityName(priorityValue("high"))).toBe("high");
	});
});

describe("built-in views", () => {
	test("ids are unique per app and every W5 items view is there", () => {
		const keys = BUILT_IN_VIEWS.map((v) => `${v.app}:${v.id}`);
		expect(new Set(keys).size).toBe(keys.length);
		for (const id of ["needs-you", "working", "queued", "planned", "all", "done", "board", "cycles", "backlog", "projects-table", "ready-to-ship", "conflicts", "archived", "my-items", "waiting-review", "blocked"]) expect(builtInView("items", id)).not.toBeNull();
		expect(BUILT_IN_VIEWS.some((v) => v.app === "inbox")).toBe(true);
		expect(BUILT_IN_VIEWS.some((v) => v.app === "runs")).toBe(true);
	});
});
