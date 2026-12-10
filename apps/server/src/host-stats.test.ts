import { HostStats } from "@yard/shared/protocol";
import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { HostSampler, parseMemAvailable } from "./host-stats.ts";

describe("host stats", () => {
	test("MemAvailable of /proc/meminfo", () => {
		const meminfo = "MemTotal:       16303428 kB\nMemFree:          812340 kB\nMemAvailable:   10485760 kB\nBuffers:          301244 kB\n";
		expect(parseMemAvailable(meminfo)).toBe(10485760 * 1024);
		expect(parseMemAvailable("MemTotal: 16303428 kB\n")).toBeNull();
	});

	test("a reading is what the link's pong accepts, with used never above total", () => {
		const stats = new HostSampler(tmpdir()).sample();
		expect(HostStats.safeParse(stats).success).toBe(true);
		expect(stats.memTotalBytes).toBeGreaterThan(0);
		expect(stats.memUsedBytes!).toBeLessThanOrEqual(stats.memTotalBytes!);
		expect(stats.diskTotalBytes).toBeGreaterThan(0);
		expect(stats.diskUsedBytes!).toBeLessThanOrEqual(stats.diskTotalBytes!);
	});

	test("a home root that is not there leaves the disk unknown", () => {
		const stats = new HostSampler("/no/such/directory/for/yard").sample();
		expect(stats.diskUsedBytes).toBeNull();
		expect(stats.diskTotalBytes).toBeNull();
		expect(stats.memTotalBytes).toBeGreaterThan(0);
	});
});
