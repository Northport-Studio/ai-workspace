// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Item, Label } from "@yard/shared/contract";
import { ItemLabels, nextColor, type ItemLabelsDeps } from "./item-labels.svelte.ts";

const base = { id: "i1", key: "ACME-7", orgId: "org_1", projectId: "p1", labels: [] } as unknown as Item;

function setup(start: Partial<Item> = {}, fail: { save?: string } = {}) {
	let current = { ...base, ...start } as Item;
	const calls: string[] = [];
	const toasts: string[] = [];
	const known: Label[] = [
		{ id: "lbl_bug", projectId: "p1", name: "bug", color: 1 },
		{ id: "lbl_ux", projectId: null, name: "ux", color: 2 },
	];
	const deps: ItemLabelsDeps = {
		async list(org, project) {
			calls.push(`list ${org} ${project}`);
			return known;
		},
		async create(org, body) {
			calls.push(`create ${org} ${body.name} ${body.color} ${body.projectId}`);
			return { id: "lbl_new", projectId: body.projectId, name: body.name, color: body.color };
		},
		async save(id, labelIds) {
			calls.push(`save ${id} ${labelIds.join(",")}`);
			if (fail.save) throw new Error(fail.save);
			const all = [...known, { id: "lbl_new", projectId: "p1", name: "perf", color: 3 }];
			return { ...current, labels: labelIds.map((l) => all.find((x) => x.id === l)!).map(({ id, name, color }) => ({ id, name, color })) };
		},
		toast: (text) => void toasts.push(text),
	};
	const labels = new ItemLabels(deps, () => current, (next) => (current = next));
	return { labels, calls, toasts, item: () => current };
}

describe("an item's labels", () => {
	test("it lists the org's and the project's labels and puts one on, then takes it off", async () => {
		const { labels, calls, item } = setup();
		await labels.load();
		expect(labels.choices.map((l) => l.name)).toEqual(["bug", "ux"]);
		expect(await labels.toggle("lbl_ux")).toBe(true);
		expect(item().labels?.map((l) => l.name)).toEqual(["ux"]);
		expect(await labels.toggle("lbl_ux")).toBe(true);
		expect(item().labels).toEqual([]);
		expect(calls).toEqual(["list org_1 p1", "save i1 lbl_ux", "save i1 "]);
	});

	test("a new name makes a project label in a free colour and puts it on; a known name just picks that label", async () => {
		const { labels, calls, item } = setup();
		await labels.load();
		expect(await labels.create("  perf ")).toBe(true);
		expect(calls).toContain("create org_1 perf 3 p1");
		expect(item().labels?.map((l) => l.id)).toEqual(["lbl_new"]);
		expect(await labels.create("BUG")).toBe(true);
		expect(calls.filter((c) => c.startsWith("create"))).toHaveLength(1);
		expect(item().labels?.map((l) => l.id)).toEqual(["lbl_new", "lbl_bug"]);
	});

	test("an org label has no project", async () => {
		const { labels, calls } = setup();
		await labels.load();
		await labels.create("design", "org");
		expect(calls).toContain("create org_1 design 3 null");
	});

	test("a failed save says so and keeps the item as it was", async () => {
		const { labels, toasts, item } = setup({}, { save: "Not allowed" });
		await labels.load();
		expect(await labels.toggle("lbl_bug")).toBe(false);
		expect(item().labels).toEqual([]);
		expect(labels.error).toBe("Not allowed");
		expect(toasts).toEqual(["Could not change the labels: Not allowed"]);
	});

	test("a deleted item's labels are read-only", async () => {
		const { labels, calls } = setup({ deletedAt: "2026-12-30T00:00:00Z" } as Partial<Item>);
		expect(labels.readOnly).toBe(true);
		expect(await labels.toggle("lbl_bug")).toBe(false);
		expect(calls).toEqual([]);
	});

	test("new labels take the first colour not used", () => {
		expect(nextColor([])).toBe(1);
		expect(nextColor([{ color: 1 }, { color: 3 }])).toBe(2);
		expect(nextColor(Array.from({ length: 10 }, (_, i) => ({ color: i + 1 })))).toBe(1);
	});
});
