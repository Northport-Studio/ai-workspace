// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ItemRelationList, ItemSummary, WorkResult } from "@yard/shared/contract";
import type { ItemContainer } from "./item.svelte.ts";
import { ItemWork, planItText } from "./item-work.svelte.ts";
import { criteriaGroups, filterPhases, ItemPlan, planPhases, readOnlyPlan, specBody } from "./plan.svelte.ts";
import { barActions, blockedLine, gatingKeys, ItemPr } from "./pr.svelte.ts";
import { ItemRaw, rawPaths } from "./raw.svelte.ts";

const result = (outcome: WorkResult["outcome"] = "planning"): WorkResult => ({ itemId: "i1", outcome, containerId: "c1", queueEntry: null });

function criteria(over: Partial<ItemContainer["criteria"]> = {}): ItemContainer["criteria"] {
	return {
		total: 4,
		done: 1,
		ticks: [{ text: "Logs in" }],
		open: [
			{ text: "Nice glow", reason: null, priority: "nice" },
			{ text: "Shows errors", reason: "No test yet", priority: "must" },
		],
		skipped: [{ text: "Dark mode", reason: "Later", by: { name: "Ada" } }],
		breakdown: { marked: true, priorities: { must: { done: 1, total: 2, skipped: 0 }, should: { done: 0, total: 0, skipped: 0 }, nice: { done: 0, total: 1, skipped: 1 } } },
		...over,
	} as unknown as ItemContainer["criteria"];
}

function box(over: Record<string, unknown> = {}): ItemContainer {
	return { id: "c1", slug: "box", title: "Box", workspaceId: "ws1", closedAt: null, repos: [], plan: [], progress: null, criteria: criteria(), linkedItems: [{ kind: "doc", id: "d1", label: "Spec" }], mergeQueue: null, ...over } as unknown as ItemContainer;
}

describe("Plan tab (W12)", () => {
	test("phases come from the progress file, else the plan as one phase", () => {
		expect(planPhases(box({ plan: [{ text: "A", status: "completed" }, { text: "B", status: "pending" }] }))).toEqual([
			{ title: "Plan", steps: [{ text: "A", status: "done", note: null, commit: null }, { text: "B", status: "pending", note: null, commit: null }], done: 1, total: 2 },
		]);
		const progress = { phases: [{ title: "Build", steps: [{ text: "X", status: "in_progress", note: "half", commit: null }] }] };
		expect(planPhases(box({ progress }))[0]).toMatchObject({ title: "Build", done: 0, total: 1 });
	});

	test("the spec gives the criteria their order, area and tags; its criteria section is not shown twice", async () => {
		const spec = "# Login\n\nPeople sign in.\n\n## Acceptance criteria\n\n### Form\n\n- [ ] (must) Shows errors #ui\n- [x] (must) Logs in\n\n## Notes\n\nKeep it small.";
		let read = 0;
		const plan = new ItemPlan({ spec: async () => (read++, spec) } as never, () => null, () => box());
		plan.load();
		plan.load();
		await new Promise((r) => setTimeout(r, 0));
		expect(read).toBe(1);
		expect(plan.rows.map((r) => [r.text, r.state, r.area, r.tags])).toEqual([["Shows errors", "open", "Form", ["ui"]], ["Logs in", "met", "Form", []]]);
		expect(specBody(spec, true)).toBe("# Login\n\nPeople sign in.\n\n## Notes\n\nKeep it small.");
		expect(specBody(spec, false)).toBe(spec);
	});

	test("steps narrow by state and words", () => {
		const phases = [{ title: "Build", done: 1, total: 2, steps: [{ text: "Form", status: "done" as const, note: null, commit: null }, { text: "Errors", status: "blocked" as const, note: "Which words?", commit: null }] }];
		expect(filterPhases(phases, "needs", "")[0]?.steps.map((s) => s.text)).toEqual(["Errors"]);
		expect(filterPhases(phases, "all", "words")[0]?.steps.map((s) => s.text)).toEqual(["Errors"]);
		expect(filterPhases(phases, "done", "errors")).toEqual([]);
	});

	test("criteria tiles by priority; before the spec is read, what the box reports", () => {
		expect(criteriaGroups(box().criteria).map((g) => [g.label, g.done, g.total])).toEqual([["Must", 1, 2], ["Nice to have", 0, 1]]);
		expect(readOnlyPlan(box()).rows.map((l) => [l.text, l.state])).toEqual([["Logs in", "met"], ["Nice glow", "open"], ["Shows errors", "open"], ["Dark mode", "skipped"]]);
		expect(readOnlyPlan(box()).refs).toEqual([{ kind: "doc", id: "d1", label: "Spec" }]);
	});

	test("approve and request changes go to the item; a skip goes to the box with its note", async () => {
		const calls: string[] = [];
		let changed = 0;
		const plan = new ItemPlan(
			{
				approve: async (id) => (calls.push(`approve ${id}`), result()),
				requestChanges: async (id, note) => (calls.push(`changes ${id} ${note}`), result()),
				skip: async (id, text, reason) => calls.push(`skip ${id} ${text} ${reason}`),
				restore: async (id, text) => calls.push(`restore ${id} ${text}`),
			},
			() => ({ id: "i1", statusReason: "plan_approval" }),
			() => box(),
			() => void changed++,
		);
		expect(plan.waiting).toBe(true);
		await plan.approve();
		plan.askChanges();
		expect(await plan.sendChanges()).toBe(false);
		plan.note = "Smaller steps";
		await plan.sendChanges();
		expect(plan.note).toBeNull();
		plan.askSkip("Nice glow");
		plan.skipping!.reason = "Not now";
		await plan.skip();
		await plan.restore("Dark mode");
		expect(calls).toEqual(["approve i1", "changes i1 Smaller steps", "skip c1 Nice glow Not now", "restore c1 Dark mode"]);
		expect(changed).toBe(4);
	});

	test("a failed approve says why and keeps the bar", async () => {
		const plan = new ItemPlan({ approve: async () => { throw new Error("The plan is not waiting"); }, requestChanges: async () => result(), skip: async () => {}, restore: async () => {} }, () => ({ id: "i1", statusReason: "plan_approval" }), () => box());
		expect(await plan.approve()).toBe(false);
		expect(plan.error).toBe("The plan is not waiting");
		expect(plan.busy).toBeNull();
	});
});

describe("Next step bar and PR flow (W16)", () => {
	const relations: ItemRelationList = {
		outgoing: [],
		incoming: [
			{ id: "r1", fromItemId: "b1", toItemId: "i1", toKey: "AST-1", fromKey: "INF-7", kind: "blocks", gatesMerge: true, createdAt: "" },
			{ id: "r2", fromItemId: "b2", toItemId: "i1", toKey: "AST-1", fromKey: "INF-8", kind: "blocks", gatesMerge: false, createdAt: "" },
			{ id: "r3", fromItemId: "b3", toItemId: "i1", toKey: "AST-1", fromKey: "AST-9", kind: "relates", gatesMerge: false, createdAt: "" },
		],
	};

	test("only incoming gating blocks hold the merge; the line matches the API's", () => {
		expect(gatingKeys(relations)).toEqual(["INF-7"]);
		expect(blockedLine([{ key: "INF-7" }])).toBe("The merge waits for INF-7 to be done: it blocks this merge.");
		expect(blockedLine([])).toBeNull();
		const actions = barActions({ kind: "review", head: "", text: "", actions: [{ id: "merge", label: "Merge", primary: true }, { id: "queue", label: "Queue" }] }, [{ key: "INF-7", title: "Infra" }], null);
		expect(actions[0]!.reason).toContain("INF-7");
		expect(actions[1]!.reason).toBeUndefined();
	});

	test("an item's bar speaks of the item, not of a project", () => {
		const pr = new ItemPr({} as never, () => ({ id: "i1" }), () => ({ repos: [], closedAt: null, criteria: { done: 0, total: 0, skipped: [], acceptedAt: null } }) as never);
		expect(pr.actions.map((a) => a.label)).toEqual(["Open its files", "Mark done"]);
		expect(pr.bar!.text).not.toContain("project");
	});

	test("open blockers are read; done ones are left out", async () => {
		const pr = new ItemPr(
			{ relations: async () => relations, lookup: async (key: string) => ({ title: key, status: key === "INF-7" ? "agents_working" : "done" }) } as never,
			() => ({ id: "i1" }),
			() => box(),
			undefined,
			undefined,
			(key) => `/o/all/items/${key}`,
		);
		await pr.loadBlockers();
		expect(pr.blockers).toEqual([{ key: "INF-7", title: "INF-7", href: "/o/all/items/INF-7" }]);
		expect(pr.blocked).toContain("INF-7");
	});

	test("actions call the box; queue and close open their dialogs first; a 409 shows its message", async () => {
		const calls: string[] = [];
		let closed = 0;
		const deps = {
			push: async (id: string) => calls.push(`push ${id}`),
			merge: async () => {
				throw new Error("The merge waits for INF-7 to be done: it blocks this merge.");
			},
			queue: async (ws: string, id: string, o: { method: string }) => calls.push(`queue ${ws} ${id} ${o.method}`),
			close: async (id: string) => calls.push(`close ${id}`),
		};
		const pr = new ItemPr(deps as never, () => ({ id: "i1" }), () => box(), () => {}, { onclosed: () => void closed++ });
		await pr.act("push");
		expect(await pr.act("merge")).toBe(false);
		expect(pr.error).toContain("INF-7");
		pr.act("queue");
		expect(pr.dialog).toBe("queue");
		await pr.queue({ method: "squash", closeAfter: true });
		expect(pr.dialog).toBeNull();
		pr.act("close");
		expect(pr.dialog).toBe("close");
		await pr.confirmClose();
		expect(calls).toEqual(["push c1", "queue ws1 c1 squash", "close c1"]);
		expect(closed).toBe(1);
	});

	test("a closed box has no bar", () => {
		const pr = new ItemPr({} as never, () => ({ id: "i1" }), () => box({ closedAt: "2026-12-01T00:00:00Z" }));
		expect(pr.bar).toBeNull();
		expect(pr.closed).toBe(true);
	});
});

describe("Plan it and Start work on rows (W7)", () => {
	test("the first line is the title; a long one is cut and kept whole in the brief", () => {
		expect(planItText("# Fix login\nIt fails on Safari")).toEqual({ title: "Fix login", brief: "It fails on Safari" });
		const long = "word ".repeat(80).trim();
		const out = planItText(long);
		expect(out.title.length).toBeLessThanOrEqual(300);
		expect(out.title.endsWith("…")).toBe(true);
		expect(out.brief).toBe(long);
	});

	test("Plan it makes the item, starts it with Plan first and gives the brief to its box", async () => {
		const calls: string[] = [];
		const made = { id: "i9", key: "AST-9" } as ItemSummary;
		const work = new ItemWork(
			{
				create: async (project, body) => (calls.push(`create ${project} ${body.title}${body.body ? `: ${body.body}` : ""}`), made),
				brief: async (id, box, m) => calls.push(`brief ${id} ${box} ${m.text} ${m.links.length}`),
				start: async (id, body) => (calls.push(`start ${id} ${body.planFirst}`), result()),
				body: (planFirst) => ({ planFirst, mode: "work" }),
			},
			() => "p1",
		);
		expect(await work.planIt({ text: "Fix login\nOn Safari", files: [], links: [{ type: "doc", ref: "d1", title: "Spec", href: null }] })).toBe(true);
		expect(calls).toEqual(["create p1 Fix login: On Safari", "start i9 true", "brief i9 c1 On Safari 1"]);
		expect(work.last?.item.key).toBe("AST-9");
		calls.length = 0;
		await work.planIt({ text: "Just a title", files: [], links: [] });
		expect(calls).toEqual(["create p1 Just a title", "start i9 true"]);
	});

	test("Start work on a row uses the list's choice; a failure says which row", async () => {
		const work = new ItemWork({ create: async () => ({}) as ItemSummary, brief: async () => {}, start: async () => { throw new Error("No account"); }, body: (planFirst) => ({ planFirst, mode: "work" }) }, () => "p1");
		expect(await work.start({ id: "i1", key: "AST-1" })).toBeNull();
		expect(work.error).toBe("Could not start AST-1: No account");
		expect(work.starting).toBeNull();
	});
});

describe("Raw (W19)", () => {
	test("reads the bundle's item.md and its identity file", async () => {
		expect(rawPaths(".yard/items/login.item/")).toEqual([".yard/items/login.item/item.md", ".yard/items/login.item/.meta/item.json"]);
		const raw = new ItemRaw({ read: async (_ws, path) => (path.endsWith(".md") ? "# Login" : null) }, () => ({ workspaceId: "ws1", bundlePath: ".yard/items/login.item" }));
		raw.toggle();
		await raw.load();
		expect(raw.open).toBe(true);
		expect(raw.files).toEqual([{ path: ".yard/items/login.item/item.md", text: "# Login" }]);
		const none = new ItemRaw({ read: async () => "" }, () => null);
		none.toggle();
		expect(none.open).toBe(false);
	});
});
