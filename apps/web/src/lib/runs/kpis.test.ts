// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Run, RunKpis } from "@yard/shared/contract";
import { dayRows, delta, diagnosed, diskGauge, failingTests, failingText, failureRate, loadGauge, runsByProject, quietSpans, rangeLabel, runLinks, runRow, filterKinds, parseViewQuery, percentText, rangeOf, tilesOf, viewQueryOf } from "./kpis.ts";

const totals = (over: Partial<RunKpis["current"]> = {}): RunKpis["current"] => ({ total: 0, succeeded: 0, failed: 0, successRate: null, medianDurationMs: null, costCents: 0, ...over });
const kpis = (current: Partial<RunKpis["current"]>, previous: Partial<RunKpis["current"]>, series: RunKpis["series"] = []): RunKpis => ({
	since: "2026-12-01T00:00:00Z",
	until: "2026-12-31T00:00:00Z",
	current: totals(current),
	previous: totals(previous),
	series,
	kinds: [],
});

test("a run's row leads to its chat, its number to the run, and its chip to what it works for", () => {
	const at = { org: "northport", scope: "all", projects: new Map([["p1", "SHED"]]) };
	const run = (over: Partial<Run>) => runLinks({ id: "run_1", projectId: "p1", chatId: null, about: null, ...over } as Run, at);
	expect(run({})).toEqual({ href: "/northport/all/runs/run_1", runHref: "/northport/all/runs/run_1", about: null });
	expect(run({ chatId: "cht_1", about: { kind: "item", id: "itm_1", key: "SHED-4", title: "Ferry" } })).toMatchObject({ href: "/northport/chat/agent/cht_1", runHref: "/northport/all/runs/run_1", about: { id: "SHED-4", href: "/northport/SHED/items/SHED-4" } });
	expect(run({ about: { kind: "doc", id: "doc_1", key: null, title: "Plan" } }).about).toMatchObject({ id: null, title: "Plan", href: "/northport/SHED/docs/doc_1" });
});

describe("delta", () => {
	test("more of a good thing is good, more of a bad thing is bad", () => {
		expect(delta(12, 10, "up")).toEqual({ text: "+20%", dir: "up", tone: "good" });
		expect(delta(12, 10, "down")).toEqual({ text: "+20%", dir: "up", tone: "bad" });
		expect(delta(9, 10, "up")).toEqual({ text: "−10%", dir: "down", tone: "bad" });
		expect(delta(9.5, 10, "up")?.text).toBe("−5.0%");
	});
	test("rates compare in points", () => {
		expect(delta(0.9, 0.95, "up", true)).toEqual({ text: "−5.0 pts", dir: "down", tone: "bad" });
	});
	test("no change, nothing before, nothing at all", () => {
		expect(delta(10, 10, "up")).toEqual({ text: "No change", dir: "flat", tone: null });
		expect(delta(0, 0, "up")?.dir).toBe("flat");
		expect(delta(3, 0, "up")).toEqual({ text: "New", dir: "up", tone: "good" });
		expect(delta(null, 10, "up")).toBeNull();
	});
});

test("percents read short", () => {
	expect(percentText(0.125)).toBe("13%");
	expect(percentText(0.004)).toBe("0.4%");
	expect(percentText(null)).toBe("—");
	expect(failureRate(1, 4)).toBe(0.25);
	expect(failureRate(0, 0)).toBeNull();
});

test("the range reads 7d, 30d, 90d and defaults to 30", () => {
	expect(rangeOf("7d")).toBe(7);
	expect(rangeOf("90d")).toBe(90);
	expect(rangeOf("12d")).toBe(30);
	expect(rangeOf(null)).toBe(30);
});

test("day rows: oldest first, succeeded is runs less failures, today says so", () => {
	const rows = dayRows(
		[
			{ day: "2026-12-30", runs: 5, failed: 1 },
			{ day: "2026-12-29", runs: 4, failed: 0 },
		],
		"2026-12-30",
	);
	expect(rows.map((r) => r.day)).toEqual(["2026-12-29", "2026-12-30"]);
	expect(rows[1]).toMatchObject({ label: "Today, so far", succeeded: 4, failed: 1, total: 5, failureRate: 0.2 });
	expect(rows[0]!.x).toBe("Dec 29");
});

test("tiles: Deploys, Median run time, Agent runs, Test pass rate, with deltas red when worse", () => {
	const tiles = tilesOf({
		all: kpis({ medianDurationMs: 300_000 }, { medianDurationMs: 200_000 }),
		agent: kpis({ total: 40 }, { total: 20 }, [{ day: "2026-12-30", runs: 3, failed: 1 }]),
		deploy: kpis({ total: 4 }, { total: 5 }),
		test: kpis({ successRate: 0.98 }, { successRate: 0.9 }),
	});
	expect(tiles.map((t) => t.label)).toEqual(["Deploys", "Median run time", "Agent runs", "Test pass rate"]);
	expect(tiles[0]).toMatchObject({ value: "4", delta: { tone: "bad" } });
	expect(tiles[1]).toMatchObject({ value: "5m", delta: { tone: "bad", text: "+50%" } });
	expect(tiles[2]).toMatchObject({ value: "40", delta: { tone: "good" }, spark: [3] });
	expect(tiles[3]).toMatchObject({ value: "98%", delta: { tone: "good", text: "+8.0 pts" } });
});

test("a saved view's query round-trips", () => {
	expect(viewQueryOf(7, ["agent", "test"])).toBe("range:7d kind:agent,test");
	expect(parseViewQuery("range:7d kind:agent,test,nope")).toEqual({ days: 7, kinds: ["agent", "test"] });
	expect(parseViewQuery("")).toEqual({ days: 30, kinds: [] });
});

test("diagnosed failures and kind filters", () => {
	const run = (id: string, over: Partial<Run>): Run => ({ id, kind: "agent", status: "succeeded", diagnosis: null, ...over }) as Run;
	const runs = [run("a", { status: "failed", diagnosis: { cause: "offline", text: "gpu-box is offline", fixes: [] } }), run("b", { status: "failed" }), run("c", { kind: "test" })];
	expect(diagnosed(runs, new Set()).map((r) => r.id)).toEqual(["a"]);
	expect(diagnosed(runs, new Set(["a"]))).toEqual([]);
	expect(filterKinds(runs, ["test"]).map((r) => r.id)).toEqual(["c"]);
	expect(filterKinds(runs, []).length).toBe(3);
});

test("a run's row: its project key, where it ran, its tests", () => {
	const facts = { projects: new Map([["p1", "SHED"]]), machines: new Map([["m1", { name: "gpu-box", online: false }]]), now: new Date("2026-12-30T12:00:00Z") };
	const r = runRow({ id: "r", number: 7, kind: "test", status: "failed", title: "unit", projectId: "p1", machineId: "m1", location: "remote", startedAt: "2026-12-29T10:00:00Z", queuedAt: null, durationMs: 134_000, testsPassed: 40, testsFailed: 2, diagnosis: null } as Run, facts);
	expect(r).toMatchObject({ project: "SHED", ranOn: { where: "remote", label: "gpu-box", offline: true }, detail: "40 passed · 2 failed", started: "Dec 29 · 2m 14s", agent: false });
	expect(diskGauge({ totalBytes: 100, freeBytes: 38 })).toEqual({ label: "Disk", value: 62, text: "62%" });
	expect(diskGauge(null)).toBeNull();
});

test("a machine Ran on without a known machine still says where", () => {
	const r = runRow({ id: "r", number: 8, kind: "agent", status: "succeeded", title: "x", projectId: null, machineId: null, location: "local", startedAt: null, queuedAt: null, durationMs: null, diagnosis: null } as Run, { projects: new Map(), machines: new Map(), now: new Date() });
	expect(r.ranOn).toMatchObject({ where: "local", label: "Local" });
});

test("the range's dates, quiet stretches and load gauges", () => {
	expect(rangeLabel(30, new Date("2026-12-29T12:00:00Z"))).toBe("Nov 30 – Dec 29");
	const series = ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30"].map((day, i) => ({ day, runs: [3, 0, 0, 0, 2, 0, 0][i]!, failed: 0 }));
	const rows = dayRows(series, "2026-12-30");
	expect(quietSpans(rows, "2026-12-30")).toEqual([{ from: 1, to: 3, label: "No runs" }]);
	expect(quietSpans(dayRows(series.map((s) => ({ ...s, runs: 0 })), "2026-12-30"), "2026-12-30")).toEqual([]);
	expect(loadGauge("CPU", 41.6)).toEqual({ label: "CPU", value: 42, text: "42%" });
	expect(loadGauge("Mem", null)).toBeNull();
});

test("failing tests: each suite's latest run counts; runs per project", () => {
	const t = (id: string, projectId: string, title: string, status: Run["status"], testsFailed: number | null) => ({ id, kind: "test", projectId, title, status, testsFailed }) as Run;
	const runs = [t("a", "p1", "unit", "failed", 2), t("b", "p1", "unit", "succeeded", 0), t("c", "p2", "e2e", "succeeded", 0), t("d", "p2", "e2e", "failed", 5), t("e", "p2", "lint", "failed", null)];
	const f = failingTests(runs);
	expect(f.total).toBe(3);
	expect([...f.byProject]).toEqual([["p1", 2], ["p2", 1]]);
	expect([failingText(1), failingText(3)]).toEqual(["1 test failing", "3 tests failing"]);
	expect(runsByProject(runs).get("p2")).toBe(3);
});
