// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { RecentItem } from "@yard/shared/contract";
import { listFor, withVisit } from "./recent.ts";

const NOW = Date.parse("2026-10-14T12:00:00Z");
const doc = { kind: "doc", id: "d1", workspace: "w1", board: "b1", title: "Plan" } as const;

describe("recent visits", () => {
	test("a visit goes first and is counted once", () => {
		const list = withVisit([], doc, NOW);
		expect(list).toHaveLength(1);
		expect(list[0]!.count).toBe(1);
	});

	test("a second visit a minute on counts again; one within a minute does not", () => {
		const first = withVisit([], doc, NOW);
		expect(withVisit(first, doc, NOW + 5_000)[0]!.count).toBe(1);
		expect(withVisit(first, doc, NOW + 90_000)[0]!.count).toBe(2);
	});

	test("the count starts again after 30 days", () => {
		const first = withVisit([], doc, NOW);
		const later = withVisit(first, doc, NOW + 31 * 86_400_000);
		expect(later[0]!.count).toBe(1);
	});

	test("a workspace keeps 20, and the others are left alone", () => {
		let list: RecentItem[] = withVisit([], { ...doc, workspace: "w2", id: "x" }, NOW);
		for (let i = 0; i < 25; i++) list = withVisit(list, { ...doc, id: `d${i}` }, NOW + i * 120_000);
		expect(list.filter((item) => item.workspace === "w1")).toHaveLength(20);
		expect(list.filter((item) => item.workspace === "w2")).toHaveLength(1);
	});

	test("often opened items come first, then the newest", () => {
		let list: RecentItem[] = [];
		for (let i = 0; i < 3; i++) list = withVisit(list, { ...doc, id: "often" }, NOW + i * 120_000);
		list = withVisit(list, { ...doc, id: "new" }, NOW + 1_000_000);
		expect(listFor(list, "w1", NOW + 1_000_000).map((item) => item.id)).toEqual(["often", "new"]);
		expect(listFor(list, "other", NOW)).toEqual([]);
	});
});
