import { describe, expect, test } from "bun:test";
import { html } from "../testing/ssr.ts";
import { areaPath, barLayout, chartKey, colorClass, donutArcs, hoverIndex, linearScale, linePath, niceStep, niceTicks, stackValues, yDomain, type ChartSeries } from "./chart.ts";
import { axisTicks, fraction, laneItems, rangeBox, tickStep, timelineMove, zoomRange } from "./timeline.ts";

const { default: Chart } = await import("./Chart.svelte");
const { default: Timeline } = await import("./Timeline.svelte");

const a: ChartSeries = { id: "a", label: "Passed", values: [1, 4, null, 2] };
const b: ChartSeries = { id: "b", label: "Failed", values: [2, 1, 3, 0], color: 4 };

describe("scales", () => {
	test("nice steps are 1, 2 or 5 times a power of ten", () => {
		expect(niceStep(10, 4)).toBe(5);
		expect(niceStep(97, 4)).toBe(50);
		expect(niceStep(0.7, 4)).toBe(0.2);
	});
	test("nice ticks widen to whole steps", () => {
		expect(niceTicks(0, 97)).toEqual({ domain: [0, 100], ticks: [0, 50, 100] });
		expect(niceTicks(-3, 9)).toEqual({ domain: [-5, 10], ticks: [-5, 0, 5, 10] });
		expect(niceTicks(4, 4).domain).toEqual([4, 5]);
		// Counts: no half a run on the axis.
		expect(niceTicks(0, 1, 4, true).ticks).toEqual([0, 1]);
		expect(yDomain([{ id: "a", label: "A", values: [0, 1] }], false, 4, true).ticks.every(Number.isInteger)).toBe(true);
	});
	test("y domain includes zero, and counts stacked totals", () => {
		expect(yDomain([a, b]).domain).toEqual([0, 4]);
		expect(yDomain([a, b], true).domain).toEqual([0, 6]);
		expect(yDomain([]).domain).toEqual([0, 1]);
	});
	test("a linear scale maps and inverts the range", () => {
		const y = linearScale([0, 10], [100, 0]);
		expect(y(0)).toBe(100);
		expect(y(5)).toBe(50);
		expect(y(10)).toBe(0);
	});
	test("stacking adds series in order, a gap counts as 0", () => {
		expect(stackValues([a, b])).toEqual([
			[1, 4, 0, 2],
			[3, 5, 3, 2],
		]);
	});
});

describe("geometry", () => {
	const x = (i: number) => i * 10;
	const y = (v: number) => 100 - v * 10;
	test("a gap lifts the pen", () => {
		expect(linePath(a.values, x, y)).toBe("M0 90 L10 60 M30 80");
	});
	test("the area closes down to the base, one run per stretch", () => {
		expect(areaPath([1, 2], x, y, 0)).toBe("M0 90 L10 80 L10 100 L0 100 Z");
		expect(areaPath([1, null, 2], x, y, 0)).toBe("M0 90 L0 100 Z M20 80 L20 100 Z");
		expect(areaPath([3, 4], x, y, [1, 2])).toBe("M0 70 L10 60 L10 80 L0 90 Z");
	});
	test("bars share a slot, or fill it when stacked", () => {
		const grouped = barLayout(4, 2, 400, false);
		expect(grouped.slot).toBe(100);
		expect(grouped.x(1, 1)).toBeGreaterThan(grouped.x(1, 0));
		const stacked = barLayout(4, 2, 400, true);
		expect(stacked.x(1, 0)).toBe(stacked.x(1, 1));
	});
	test("hover finds the nearest point, or the bar's slot", () => {
		expect(hoverIndex(49, 3, 100, "line")).toBe(1);
		expect(hoverIndex(99, 4, 100, "bar")).toBe(3);
		expect(hoverIndex(-10, 4, 100, "bar")).toBe(0);
		expect(hoverIndex(10, 0, 100, "line")).toBeNull();
	});
	test("keys move the column", () => {
		expect(chartKey("ArrowRight", null, 5)).toBe(0);
		expect(chartKey("ArrowLeft", null, 5)).toBe(4);
		expect(chartKey("End", 1, 5)).toBe(4);
		expect(chartKey("a", 1, 5)).toBeNull();
	});
	test("donut arcs share the circle", () => {
		const arcs = donutArcs([a, b], 10);
		expect(arcs.map((x) => x.share)).toEqual([7 / 13, 6 / 13]);
		expect(colorClass(b, 0)).toBe("c4");
		expect(colorClass(a, 9)).toBe("c2");
	});
});

describe("Chart markup", () => {
	test("line chart draws series on the chart colour classes", () => {
		const out = html(Chart, { kind: "line", series: [a, b], x: ["Mon", "Tue", "Wed", "Thu"], label: "Runs" });
		expect(out).toContain('class="p-chart');
		expect(out).toContain('aria-label="Runs"');
		expect(out).toMatch(/class="line c1\s*"/);
		expect(out).toMatch(/class="line c4\s*"/);
		expect(out).toContain("p-legend");
	});
	test("bar chart has one column group per x and dims the unhighlighted", () => {
		const out = html(Chart, { kind: "bar", series: [a], x: ["1", "2", "3", "4"], label: "Bars", highlight: [1] });
		expect(out.match(/<g class="col/g)?.length).toBe(4);
		expect(out.match(/class="col dim"/g)?.length).toBe(3);
		expect(out.match(/class="bar c1/g)?.length).toBe(3);
	});
	test("area, donut and empty", () => {
		expect(html(Chart, { kind: "area", series: [a], x: ["1", "2", "3", "4"], label: "A" })).toContain('class="area c1');
		expect(html(Chart, { kind: "donut", series: [a, b], x: [], label: "Share" })).toContain('class="p-donut"');
		expect(html(Chart, { kind: "line", series: [{ id: "z", label: "Z", values: [null] }], x: ["1"], label: "E" })).toContain("No data");
	});
});

describe("timeline", () => {
	const H = 3600_000;
	test("fractions clamp to the span", () => {
		expect(fraction(5, 0, 10)).toBe(0.5);
		expect(fraction(-5, 0, 10)).toBe(0);
		expect(rangeBox({ start: 2, end: 4 }, 0, 10)).toEqual({ x: "20%", w: "20%" });
	});
	test("ticks fall on round steps inside the span", () => {
		expect(tickStep(6 * H)).toBe(H);
		const t = axisTicks(Date.UTC(2026, 0, 1, 0, 30), Date.UTC(2026, 0, 1, 6, 0));
		expect(t.length).toBe(6);
		expect(t.every((x) => x.at % H === 0)).toBe(true);
		expect(axisTicks(5, 5)).toEqual([]);
	});
	test("zoom keeps the pivot still", () => {
		expect(zoomRange(0, 100_000, 2)).toEqual({ start: 25_000, end: 75_000 });
		expect(zoomRange(0, 100_000, 2, 0)).toEqual({ start: 0, end: 50_000 });
		expect(zoomRange(0, 100_000, 0.5)).toEqual({ start: -50_000, end: 150_000 });
	});
	test("keys move between lanes and items", () => {
		expect(timelineMove("ArrowDown", { lane: 0, item: 3 }, [4, 2])).toEqual({ lane: 1, item: 1 });
		expect(timelineMove("ArrowRight", { lane: 1, item: 1 }, [4, 2])).toEqual({ lane: 1, item: 1 });
		expect(timelineMove("End", { lane: 0, item: 0 }, [4, 2])).toEqual({ lane: 0, item: 3 });
		expect(timelineMove("q", { lane: 0, item: 0 }, [4])).toBeNull();
	});
	test("lane items in time order, and the markup", () => {
		const events = [{ id: "e1", lane: "api", at: 8, label: "Deploy", tone: "success" as const }];
		const ranges = [{ id: "r1", lane: "api", start: 2, end: 5, label: "Outage", tone: "danger" as const }];
		expect(laneItems("api", events, ranges).map((x) => x.id)).toEqual(["r1", "e1"]);
		const out = html(Timeline, { lanes: [{ id: "api", label: "API" }], events, ranges, start: 0, end: 10, now: 9 });
		expect(out).toContain('class="p-timeline');
		expect(out).toContain('class="p-tl-range danger"');
		expect(out).toContain("--x:20%;--w:30%");
		expect(out).toContain('class="p-tl-ev success"');
		expect(out).toContain("p-tl-now");
	});
});
