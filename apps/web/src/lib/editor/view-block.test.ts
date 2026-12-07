// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { entityBlock } from "./view-block.ts";

describe("entity in a doc", () => {
	test("a chart draws as one chart element over its rows", () => {
		const rows = [{ week: "1", revenue: 10 }, { week: "2", revenue: 12 }];
		const block = entityBlock({ id: "chart:a", kind: "chart", components: { Chart: { data: { chart: "line", x: "week", y: ["revenue"], title: "Revenue", rows, snapshotAt: "2026-12-06T10:00:00.000Z" } } } });
		expect(block.label).toBe("Revenue");
		expect(block.view?.body[0]).toMatchObject({ type: "chart", chart: "line", rows: "rows", x: "week" });
		expect(block.scope.rows).toEqual(rows);
		expect(block.snapshotAt).toBe("2026-12-06T10:00:00.000Z");
	});

	test("a stat is the view's number, its last row's value", () => {
		const block = entityBlock({ id: "chart:b", kind: "chart", components: { Chart: { data: { chart: "stat", y: ["mrr"], rows: [{ mrr: 1 }, { mrr: 5 }] } } } });
		expect(block.view?.body[0]).toMatchObject({ chart: "number", value: "rows[1].mrr" });
	});

	test("anything else is a card", () => {
		const block = entityBlock({ id: "task:1", kind: "task", components: { Title: { data: { text: "Fix login" } } } });
		expect(block.view).toBeNull();
		expect(block.label).toBe("Fix login");
	});
});
