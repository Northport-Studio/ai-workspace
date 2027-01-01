// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Item, ItemList, ItemStoredStatus, ItemSummary } from "@yard/shared/contract";
import type { UndoEntry } from "#lib/undo/undo.svelte.ts";
import { BoardState } from "./board.svelte.ts";
import { statusAfterMove } from "./format.ts";
import { ItemsListState, type ItemsDeps } from "./items.svelte.ts";

function row(n: number, over: Partial<ItemSummary> = {}): ItemSummary {
	return {
		id: `i${n}`,
		key: `ACME-${n}`,
		projectId: "p1",
		orgId: "o1",
		number: n,
		kind: "task",
		title: `Item ${n}`,
		status: "planned",
		statusReason: "not_started",
		statusOverride: null,
		agentState: null,
		priority: "none",
		parentId: null,
		assigneeUserId: null,
		assigneeAgentId: null,
		milestoneId: null,
		dueOn: null,
		deletedAt: null,
		createdAt: "2026-03-01T00:00:00Z",
		updatedAt: "2026-03-01T00:00:00Z",
		...over,
	} as ItemSummary;
}

function setup(rows: ItemSummary[], opts: { failMove?: boolean } = {}) {
	const store = new Map(rows.map((r) => [r.id, { ...r }]));
	const undo: UndoEntry[] = [];
	const toasts: string[] = [];
	const moves: [string, ItemStoredStatus | null][] = [];
	const memory = new Map<string, string>();
	const deps: ItemsDeps = {
		async list(): Promise<ItemList> {
			const items = [...store.values()].filter((r) => !r.deletedAt);
			return { items, groups: [{ id: "planned", label: "Planned", count: items.filter((r) => r.status === "planned").length }], total: items.length, nextCursor: null, invalid: [] };
		},
		async create(_project, body) {
			const made = row(store.size + 1, { title: body.title });
			store.set(made.id, made);
			return made as Item;
		},
		async move(id, status) {
			moves.push([id, status]);
			if (opts.failMove) throw new Error("nope");
			const r = store.get(id)!;
			// Derived again (null) reads as Planned here: none of these items has an agent.
			const next = { ...r, status: statusAfterMove(status, "planned"), statusOverride: status === "done" || status === "planned" || status === "dropped" ? status : null };
			store.set(id, next);
			return next as Item;
		},
		async remove(id) {
			const r = { ...store.get(id)!, deletedAt: "2026-03-02T00:00:00Z" };
			store.set(id, r);
			return r as Item;
		},
		async restore(id) {
			const r = { ...store.get(id)!, deletedAt: null };
			store.set(id, r);
			return r as Item;
		},
		undo: { push: (entry) => void undo.push(entry) },
		toast: (text) => void toasts.push(text),
		storage: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v) },
	};
	const list = new ItemsListState(deps, () => ({ org: "o1", project: "p1" }));
	return { list, store, undo, toasts, moves, memory };
}

const key = (k: string, more: Partial<KeyboardEvent> = {}) => ({ key: k, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...more });

describe("the order with an item open beside the list", () => {
	const keysOf = (list: ItemsListState, group: string) => list.groups.find((g) => g.id === group)?.items.map((r) => r.number) ?? [];

	test("rows keep their places as work changes them; a new or moved one goes on top of its group; closing sorts again", async () => {
		const { list, store } = setup([]);
		const serve = (...rows: ItemSummary[]) => {
			store.clear();
			for (const r of rows) store.set(r.id, r);
			return list.load();
		};
		const busy = { status: "agents_working" } as const;
		await serve(row(1), row(2), row(3), row(9, busy));
		list.show("ACME-2");
		await serve(row(3, { title: "Changed" }), row(2), row(1), row(9, busy));
		expect(keysOf(list, "planned")).toEqual([1, 2, 3]);
		expect(list.byKey("ACME-3")?.title).toBe("Changed");

		await serve(row(2, busy), row(4), row(3), row(1), row(9, busy));
		expect(keysOf(list, "planned")).toEqual([4, 1, 3]);
		expect(keysOf(list, "agents_working")).toEqual([2, 9]);

		list.open = null;
		expect(keysOf(list, "planned")).toEqual([4, 3, 1]);
	});

	test("another filter is read in the list's own order", async () => {
		const { list, store } = setup([row(1), row(2)]);
		await list.load();
		list.show("ACME-1");
		const [one, two] = [...store.values()];
		store.clear();
		for (const r of [two!, one!]) store.set(r.id, r);
		await list.load();
		expect(keysOf(list, "planned")).toEqual([1, 2]);
		list.setTyped("item");
		await list.load();
		expect(keysOf(list, "planned")).toEqual([2, 1]);
	});
});

describe("the items list", () => {
	test("groups rows in status order and walks them with J/K", async () => {
		const { list } = setup([row(1), row(2, { status: "needs_you" }), row(3)]);
		await list.load();
		expect(list.groups.map((g) => g.id)).toEqual(["needs_you", "planned"]);
		expect(list.order).toEqual(["ACME-2", "ACME-1", "ACME-3"]);
		list.keydown(key("j"));
		list.keydown(key("j"));
		expect(list.focused).toBe("ACME-1");
		list.keydown(key("Enter"));
		expect(list.open).toBe("ACME-1");
		list.keydown(key("Escape"));
		expect(list.open).toBeNull();
	});

	test("a folded group leaves the walk and is remembered", async () => {
		const { list, memory } = setup([row(1), row(2, { status: "needs_you" })]);
		await list.load();
		list.toggleGroup("needs_you");
		expect(list.order).toEqual(["ACME-1"]);
		expect(JSON.parse(memory.get("yard.items.collapsed:p1")!)).toEqual(["needs_you"]);
	});

	test("X selects, ⇧ ranges, the bulk bar moves the selection with one Undo", async () => {
		const { list, undo, store } = setup([row(1), row(2), row(3)]);
		await list.load();
		list.keydown(key("j"));
		list.keydown(key("x"));
		list.keydown(key("j"));
		list.keydown(key("j"));
		list.keydown(key("x", { shiftKey: true }));
		expect(list.selection.count).toBe(3);
		expect(list.bulk.some((a) => a.id === "done")).toBe(true);
		await list.runBulk("done");
		expect([...store.values()].every((r) => r.status === "done")).toBe(true);
		expect(list.selection.count).toBe(0);
		expect(undo).toHaveLength(1);
		await undo[0]!.undo();
		expect([...store.values()].every((r) => r.status === "planned")).toBe(true);
	});

	test("a failed move puts the row back and says why", async () => {
		const { list, toasts, undo } = setup([row(1)], { failMove: true });
		await list.load();
		expect(await list.move(["ACME-1"], "done")).toBe(0);
		expect(list.byKey("ACME-1")!.status).toBe("planned");
		expect(toasts[0]).toContain("Could not move ACME-1");
		expect(undo).toHaveLength(0);
	});

	test("delete takes rows out; Undo restores them", async () => {
		const { list, undo } = setup([row(1), row(2)]);
		await list.load();
		list.show("ACME-1");
		expect(await list.remove(["ACME-1"])).toBe(1);
		expect(list.items.map((r) => r.key)).toEqual(["ACME-2"]);
		expect(list.open).toBeNull();
		await undo[0]!.undo();
		expect(list.byKey("ACME-1")?.deletedAt).toBeNull();
	});

	test("the quick add makes the item in the group it was opened in", async () => {
		const { list, moves } = setup([row(1)]);
		await list.load();
		list.adding = "queued";
		const made = await list.create("  Write docs ");
		expect(made?.title).toBe("Write docs");
		expect(moves).toEqual([[made!.id, "queued"]]);
		expect(list.byKey(made!.key)!.status).toBe("queued");
		expect(list.adding).toBeNull();
	});
});

describe("the board", () => {
	test("a drop moves the item by hand, with an Undo saying no agent starts", async () => {
		const { list, undo, moves } = setup([row(1)]);
		await list.load();
		const board = new BoardState(list);
		expect(board.columns.map((c) => c.id)).toEqual(["planned", "working", "review", "shipped"]);
		expect(await board.drop("i1", "working")).toBe(true);
		expect(moves).toEqual([["i1", "working"]]);
		expect(undo[0]!.label).toContain("no agent starts");
		expect(await board.drop("i1", "working")).toBe(false);
	});

	test("⇧→ moves the focused card one column on", async () => {
		const { list } = setup([row(1, { status: "queued" })]);
		await list.load();
		const board = new BoardState(list);
		board.focused = "i1";
		expect(board.keydown({ key: "ArrowRight", shiftKey: true })).toBe(true);
		await new Promise((r) => setTimeout(r, 0));
		expect(list.byKey("ACME-1")!.status).toBe("needs_you");
	});

	test("folds and limits are kept per scope", () => {
		const { list } = setup([]);
		const memory = new Map<string, string>();
		const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) };
		const board = new BoardState(list, storage);
		board.restore("p1");
		board.collapse("shipped", true);
		board.setLimit("working", 3);
		const again = new BoardState(list, storage);
		again.restore("p1");
		expect(again.columns.find((c) => c.id === "shipped")!.collapsed).toBe(true);
		expect(again.columns.find((c) => c.id === "working")!.wip).toBe(3);
		again.setLimit("working", null);
		expect(again.prefs.limits.working).toBeUndefined();
	});

	test("queued work sits under Agent working, after the running cards", async () => {
		const { list } = setup([row(1, { status: "queued" }), row(2, { status: "agents_working" })]);
		await list.load();
		const board = new BoardState(list);
		expect(board.cards.map((c) => [c.key, c.column, c.firstQueued])).toEqual([
			["ACME-2", "working", false],
			["ACME-1", "working", true],
		]);
	});

	test("the roster names each card's agent and fills the agents strip", async () => {
		const { list } = setup([row(1, { status: "agents_working" })]);
		await list.load();
		const run = { id: "r1", number: 7, kind: "agent", sourceTable: "x", sourceId: "x", projectId: "p1", itemId: "i1", title: "t", status: "running", agentAccountId: "a1", startedBy: null, machineId: "m1", location: "local", queuedAt: null, startedAt: new Date().toISOString(), endedAt: null, durationMs: null, testsPassed: 3, testsFailed: 2, costCents: null, tokensIn: null, tokensOut: null, diagnosis: null } as const;
		const board = new BoardState(list, null, {
			roster: async () => ({ members: [], agents: [], accounts: [{ id: "a1", provider: "codex" }], machines: [{ id: "m1", name: "gpu-box" }], runs: [run] }),
		});
		board.restore("p1");
		await new Promise((r) => setTimeout(r, 0));
		const card = board.cards[0]!;
		expect(card.agentLabel).toBe("Codex");
		expect(card.step?.text).toBe("Running tests 3 of 5 · gpu-box");
		expect(card.progress).toBe(60);
		expect(board.agents[0]).toMatchObject({ provider: "codex", running: 1, text: "1 running · gpu-box" });
	});
});
