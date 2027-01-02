// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Pin } from "@yard/shared/contract";
import { movedOrder, pinGroups, pinOfDrop } from "./pins-model.ts";

const pin = (id: string, entityKey: string, position: number, projectId: string | null = null): Pin => ({ id, orgId: "o1", projectId, entityKey, position, createdAt: "2026-12-01T00:00:00Z" });
const projects = [
	{ id: "p1", key: "NP", name: "Northport" },
	{ id: "p2", key: "SH", name: "Shed" },
];

describe("the Pinned page's groups", () => {
	test("the org's first, then each project's that has pins, each in its saved order", () => {
		const groups = pinGroups([pin("c", "doc:handbook", 2, "p1"), pin("a", "item:NP-12", 1), pin("b", "run:run_9", 0, "p1"), pin("d", "channel:general", 3)], "northport", projects);
		expect(groups.map((g) => [g.id, g.rows.map((r) => r.id)])).toEqual([
			["org", ["a", "d"]],
			["p1", ["b", "c"]],
		]);
		expect(groups[0]!.rows[0]).toMatchObject({ label: "NP-12", href: "/northport/NP/items/NP-12", icon: "circle-dot" });
		expect(groups[1]!.rows[1]).toMatchObject({ href: "/northport/NP/docs/handbook", icon: "file-text" });
	});
	test("a pin of something whose app was removed is not shown", () => {
		expect(pinGroups([pin("a", "canvas:sht_1", 0), pin("b", "calendar-entry:ce_1", 1), pin("c", "doc:x", 2)], "northport", projects).map((g) => g.rows.map((r) => r.id))).toEqual([["c"]]);
	});
	test("a pin of a project no longer in the list shows with the org's", () => {
		expect(pinGroups([pin("a", "doc:x", 0, "gone")], "northport", projects).map((g) => g.rows.length)).toEqual([1]);
	});
});

describe("moving a pin", () => {
	test("it moves inside its group; the other groups' pins keep their places", () => {
		// a, x, b, c with x in another group: c goes before a.
		expect(movedOrder(["a", "x", "b", "c"], ["a", "b", "c"], "c", 0)).toEqual(["c", "x", "a", "b"]);
		expect(movedOrder(["a", "x", "b", "c"], ["a", "b", "c"], "a", 3)).toEqual(["b", "x", "c", "a"]);
		expect(movedOrder(["a", "b"], ["a", "b"], "z", 0)).toEqual(["a", "b"]);
	});
});

describe("dropping to pin", () => {
	test("an object's key pins as it is", () => {
		expect(pinOfDrop("item:NP-12", "northport")).toEqual({ entityKey: "item:NP-12", projectKey: null });
	});
	test("a link of this org pins what it opens, in its project", () => {
		expect(pinOfDrop("https://yard.example/northport/NP/items/NP-12?tab=work", "northport", "https://yard.example")).toEqual({ entityKey: "item:NP-12", projectKey: "NP" });
		expect(pinOfDrop("/northport/SH/docs/onboarding/day-one", "northport")).toEqual({ entityKey: "doc:onboarding/day-one", projectKey: "SH" });
		expect(pinOfDrop("/northport/all/runs/run_42", "northport")).toEqual({ entityKey: "run:run_42", projectKey: null });
	});
	test("another org's link, another site or a page with nothing to pin is refused", () => {
		expect(pinOfDrop("/other/NP/items/NP-1", "northport")).toBeNull();
		expect(pinOfDrop("https://elsewhere.example/northport/NP/items/NP-1", "northport", "https://yard.example")).toBeNull();
		expect(pinOfDrop("/northport/NP/settings", "northport")).toBeNull();
		expect(pinOfDrop("just some words", "northport")).toBeNull();
	});
});
