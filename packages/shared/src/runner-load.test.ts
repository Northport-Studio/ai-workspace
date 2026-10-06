import { describe, expect, test } from "bun:test";
import type { BoxStats, HostStats } from "./protocol/link.ts";
import { boxLoad, hostLoad, loadSource, loadText, settleLoad, workspaceLoad } from "./runner-load.ts";

const GB = 1e9;
const idle: HostStats = { cpuPercent: 10, load1: 0.5, memUsedBytes: 4 * GB, memTotalBytes: 16 * GB, diskUsedBytes: 100 * GB, diskTotalBytes: 500 * GB };
const box = (over: Partial<BoxStats> = {}): BoxStats => ({ container: null, cpuPercent: 20, cpuLimit: 2, memBytes: 0.5 * GB, memLimitBytes: 2 * GB, ...over });

describe("hostLoad", () => {
	test("each resource at its thresholds", () => {
		expect(hostLoad(idle, 8)).toEqual({ level: "normal", reasons: [] });
		expect(hostLoad({ ...idle, cpuPercent: 89.9 }, 8).level).toBe("normal");
		expect(hostLoad({ ...idle, cpuPercent: 90 }, 8)).toEqual({ level: "high", reasons: ["cpu"] });
		expect(hostLoad({ ...idle, cpuPercent: 97 }, 8)).toEqual({ level: "critical", reasons: ["cpu"] });
		expect(hostLoad({ ...idle, memUsedBytes: 14.4 * GB }, 8)).toEqual({ level: "high", reasons: ["memory"] });
		expect(hostLoad({ ...idle, memUsedBytes: 15.6 * GB }, 8).level).toBe("critical");
		expect(hostLoad({ ...idle, diskUsedBytes: 450 * GB }, 8)).toEqual({ level: "high", reasons: ["disk"] });
		expect(hostLoad({ ...idle, diskUsedBytes: 490 * GB }, 8).level).toBe("critical");
	});

	test("the load average counts only with the core count", () => {
		expect(hostLoad({ ...idle, load1: 12 }, 8)).toEqual({ level: "high", reasons: ["cpu"] });
		expect(hostLoad({ ...idle, load1: 11.9 }, 8).level).toBe("normal");
		expect(hostLoad({ ...idle, load1: 12 }, null).level).toBe("normal");
	});

	test("missing numbers never warn", () => {
		expect(hostLoad(undefined, 8).level).toBe("normal");
		expect(hostLoad({ cpuPercent: null, load1: null, memUsedBytes: null, memTotalBytes: null, diskUsedBytes: 99, diskTotalBytes: null }, 8).level).toBe("normal");
	});
});

describe("boxLoad", () => {
	test("CPU and memory against the workspace's limits", () => {
		expect(boxLoad([box()]).level).toBe("normal");
		expect(boxLoad([box({ cpuPercent: 180 })])).toEqual({ level: "high", reasons: ["cpu-limit"], box: null });
		expect(boxLoad([box({ cpuPercent: 195 })]).level).toBe("critical");
		expect(boxLoad([box({ memBytes: 1.8 * GB })])).toEqual({ level: "high", reasons: ["memory-limit"], box: null });
		expect(boxLoad([box({ memBytes: 1.95 * GB })]).level).toBe("critical");
	});

	test("a workspace without limits is never flagged by its boxes", () => {
		expect(boxLoad([box({ cpuPercent: 800, cpuLimit: null, memBytes: 15 * GB, memLimitBytes: null })]).level).toBe("normal");
		expect(boxLoad([]).level).toBe("normal");
		expect(boxLoad(undefined).level).toBe("normal");
	});

	test("the worst box names the project's container", () => {
		const load = boxLoad([box(), box({ container: "billing", cpuPercent: 196 })]);
		expect(load).toEqual({ level: "critical", reasons: ["cpu-limit"], box: "billing" });
		expect(loadText(load)).toBe("At its CPU limit (billing)");
	});
});

describe("workspaceLoad", () => {
	test("the worse of the machine and the limits, with both reasons", () => {
		const load = workspaceLoad({ ...idle, cpuPercent: 92 }, 8, [box({ memBytes: 1.96 * GB })]);
		expect(load).toEqual({ level: "critical", reasons: ["cpu", "memory-limit"], box: null });
		expect(loadSource(load)).toBe("both");
		expect(loadText(load)).toBe("High CPU · Near its memory limit");
		expect(loadSource(workspaceLoad({ ...idle, cpuPercent: 92 }, 8, null))).toBe("machine");
		expect(loadSource(workspaceLoad(idle, 8, [box({ cpuPercent: 190 })]))).toBe("limits");
		expect(workspaceLoad(undefined, null, undefined).level).toBe("normal");
	});

	test("labels", () => {
		expect(loadText({ level: "high", reasons: ["cpu"] })).toBe("High CPU");
		expect(loadText({ level: "high", reasons: ["memory"] })).toBe("Memory nearly full");
		expect(loadText({ level: "high", reasons: ["cpu", "memory"] })).toBe("High CPU and memory");
		expect(loadText({ level: "high", reasons: ["cpu-limit"], box: null })).toBe("At its CPU limit");
		expect(loadText({ level: "high", reasons: ["memory-limit"], box: null })).toBe("Near its memory limit");
		expect(loadText({ level: "normal", reasons: [] })).toBe("");
	});

	test("a flagged workspace stays flagged until 5 points below the threshold", () => {
		const at = (cpuPercent: number) => (slack: number) => hostLoad({ ...idle, cpuPercent }, 8, slack);
		expect(settleLoad("normal", at(88)).level).toBe("normal");
		expect(settleLoad("high", at(88)).level).toBe("high");
		expect(settleLoad("critical", at(88)).level).toBe("high");
		expect(settleLoad("high", at(84.9)).level).toBe("normal");
	});
});
