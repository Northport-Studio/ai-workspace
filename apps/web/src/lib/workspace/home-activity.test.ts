// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { duration, recentlyDone, weekStats, type ActivityDoc, type ActivityProject } from "./home-activity.ts";

const NOW = Date.parse("2026-12-06T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * 24 * 60 * 60_000).toISOString();
const hrefs = { project: (slug: string) => `/c/${slug}`, doc: (id: string, sheet: string | null) => `/docs/${id}${sheet ? `?sheet=${sheet}` : ""}` };

function project(over: Partial<ActivityProject> & { id: string }): ActivityProject {
	return { slug: over.id, title: over.id, status: "ready", additions: 0, deletions: 0, createdAt: ago(10), updatedAt: ago(1), closedAt: null, reportAt: null, criteria: { done: 0, total: 0 }, progress: null, createdBy: { name: "Alex Kim" }, ...over };
}
const doc = (id: string, createdAt: string | null, over: Partial<ActivityDoc> = {}): ActivityDoc => ({ id, title: id, createdAt, sheetId: null, ...over });

describe("weekStats", () => {
	test("lines changed count only the projects worked on this week", () => {
		const tiles = weekStats([project({ id: "a", additions: 120, deletions: 30 }), project({ id: "b", additions: 5, deletions: 1, updatedAt: ago(9) })], [], NOW);
		expect(tiles.find((tile) => tile.id === "lines")).toMatchObject({ value: "+120 −30", detail: "in 1 project this week" });
	});

	test("start to done is the median over projects finished in the last 30 days, closed or done", () => {
		const tiles = weekStats(
			[
				project({ id: "a", createdAt: ago(3), closedAt: ago(1) }),
				project({ id: "b", createdAt: ago(5), status: "done", reportAt: ago(1) }),
				project({ id: "c", createdAt: ago(5), closedAt: ago(2) }),
				project({ id: "old", createdAt: ago(80), closedAt: ago(40) }),
			],
			[],
			NOW,
		);
		expect(tiles.find((tile) => tile.id === "time-to-done")).toMatchObject({ value: "3 days", detail: "median of 3 projects, last 30 days" });
	});

	test("criteria met adds up the open projects' acceptance criteria", () => {
		const tiles = weekStats([project({ id: "a", criteria: { done: 3, total: 4 } }), project({ id: "b", criteria: { done: 1, total: 4 } }), project({ id: "closed", closedAt: ago(1), criteria: { done: 0, total: 10 } })], [], NOW);
		expect(tiles.find((tile) => tile.id === "criteria")).toMatchObject({ value: "50%", detail: "4 of 8 in open projects" });
	});

	test("docs written this week, archived ones left out; nothing to say leaves every tile out", () => {
		expect(weekStats([], [doc("a", ago(2)), doc("b", ago(3), { archived: true }), doc("c", ago(20))], NOW)).toEqual([{ id: "docs", count: 1, label: "doc written", detail: "this week" }]);
		expect(weekStats([project({ id: "idle", updatedAt: ago(20) })], [], NOW)).toEqual([]);
	});
});

describe("recentlyDone", () => {
	test("closed and finished projects and new docs, newest first, each saying what happened", () => {
		const rows = recentlyDone(
			[
				project({ id: "shipped", closedAt: ago(2), progress: { lastAction: "Merged the export" } }),
				project({ id: "review", status: "done", reportAt: ago(1) }),
				project({ id: "working", status: "ready" }),
				project({ id: "long-ago", closedAt: ago(30) }),
			],
			[doc("d1", ago(0.5), { title: "Launch plan", sheetId: "sht_1" }), doc("d2", ago(1), { untitled: true }), doc("old", ago(30))],
			hrefs,
			NOW,
		);
		expect(rows.map((row) => row.key)).toEqual(["doc:d1", "project:review", "doc:d2", "project:shipped"]);
		expect(rows[0]).toMatchObject({ label: "Launch plan", href: "/docs/d1?sheet=sht_1", kind: "Doc written", when: "12h ago" });
		expect(rows[1]!.status).toEqual({ label: "Ready to review", tone: "info" });
		expect(rows[2]!.label).toBe("Untitled");
		expect(rows[3]).toMatchObject({ href: "/c/shipped", note: "Merged the export", who: "Alex Kim", status: { label: "Closed", tone: "neutral" }, when: "2 days ago" });
	});

	test("keeps to the limit", () => {
		const docs = Array.from({ length: 12 }, (_, i) => doc(`d${i}`, ago(i / 10)));
		expect(recentlyDone([], docs, hrefs, NOW, 8)).toHaveLength(8);
	});
});

test("duration", () => {
	expect(duration(20 * 60_000)).toBe("20m");
	expect(duration(5 * 60 * 60_000)).toBe("5h");
	expect(duration(24 * 60 * 60_000)).toBe("1 day");
	expect(duration(2.54 * 24 * 60 * 60_000)).toBe("2.5 days");
});
