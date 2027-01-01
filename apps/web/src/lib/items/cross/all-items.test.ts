// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { ItemList, ItemSummary } from "@yard/shared/contract";
import { AllItemsState, chipsOf, groupRows, isArchived, rowTemplate, withArchived, withoutToken } from "./all-items.svelte.ts";

const item = (over: Partial<ItemSummary>): ItemSummary => ({
	id: "it_1",
	key: "SHED-1",
	projectId: "ws_shed",
	orgId: "org_1",
	number: 1,
	kind: "task",
	title: "A",
	status: "planned",
	statusReason: "idle",
	statusOverride: null,
	agentState: null,
	priority: "none",
	parentId: null,
	assigneeUserId: null,
	assigneeAgentId: null,
	milestoneId: null,
	dueOn: null,
	deletedAt: null,
	createdAt: "2026-12-01T00:00:00Z",
	updatedAt: "2026-12-01T00:00:00Z",
	...over,
}) as ItemSummary;

describe("all-projects items (W21)", () => {
	test("a field has a column while it is on; the parent and the agent always have theirs", () => {
		const names = (template: string) => [...template.matchAll(/\[([a-z -]+)\]/g)].map((m) => m[1]);
		expect(names(rowTemplate(["key", "project", "status", "priority", "assignee", "due", "updated"]))).toEqual(["priority", "key", "status", "title", "parent", "project", "agent", "assignee", "due", "updated"]);
		expect(names(rowTemplate(["status", "due"]))).toEqual(["status", "title", "parent", "agent", "due"]);
		expect(names(rowTemplate([]))).toEqual(["title", "parent", "agent"]);
		expect(rowTemplate(["key", "priority", "updated"], "stacked")).toBe("[priority] 14px [title] 50px [key-end parent] 88px [agent] 20px [updated] minmax(84px, 1fr)");
		expect(rowTemplate(["status"], "phone")).toBe("[status] 14px [title] 0px [key-end agent] minmax(20px, 1fr)");
	});

	test("rows group by project in the API's order", () => {
		const rows = [item({ id: "1", projectId: "ws_yard" }), item({ id: "2", projectId: "ws_shed" }), item({ id: "3", projectId: "ws_yard" })];
		const groups = groupRows(rows, [{ id: "ws_shed", label: "Shed", count: 5 }, { id: "ws_yard", label: "Yard", count: 2 }], "project");
		expect(groups.map((g) => [g.label, g.count, g.items.map((i) => i.id)])).toEqual([
			["Shed", 5, ["2"]],
			["Yard", 2, ["1", "3"]],
		]);
		expect(groupRows(rows, [], "none")[0]?.items.length).toBe(3);
	});

	test("Archived adds and removes is:deleted and keeps the rest", () => {
		expect(withArchived("status:needs_you plan", true)).toBe("status:needs_you is:deleted plan");
		expect(isArchived("status:needs_you is:deleted plan")).toBe(true);
		expect(withArchived("status:needs_you is:deleted,open plan", false)).toBe("status:needs_you is:open plan");
		expect(isArchived("-is:deleted")).toBe(false);
	});

	test("chips read the tokens and × takes one out", () => {
		expect(chipsOf("-status:done priority:high,urgent milestone:c1 x", ["milestone:c1"])).toEqual([
			{ index: 0, text: "status is not done", key: "status", value: "is not done", broken: false },
			{ index: 1, text: "priority is high, urgent", key: "priority", value: "is high, urgent", broken: false },
			{ index: 2, text: "cycle is c1", key: "cycle", value: "is c1", broken: true },
		]);
		expect(chipsOf("status:done status:planned").map((c) => c.key)).toEqual(["status", "status 2"]);
		expect(withoutToken("-status:done priority:high x", 0)).toBe("priority:high x");
	});

	test("the state asks the org's list with its display and keeps the choice", async () => {
		const asked: unknown[] = [];
		const kept = new Map<string, string>();
		const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
		const list: ItemList = { items: [item({})], groups: [{ id: "ws_shed", label: "Shed", count: 1 }], total: 1, nextCursor: null, invalid: [] };
		const state = new AllItemsState(() => "north", { list: async (org, query) => (asked.push([org, query]), list), storage });
		await state.setQuery("status:planned");
		expect(asked.at(-1)).toEqual(["north", { q: "status:planned", group: "project", sort: "updated", dir: "desc", limit: 100 }]);
		await state.setDisplay({ sort: "priority" });
		expect(new AllItemsState(() => "north", { list: async () => list, storage }).display.sort).toBe("priority");
		state.toggleGroup("ws_shed");
		expect(state.groups[0]?.items).toEqual([]);
	});
});
