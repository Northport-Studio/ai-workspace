import { HostStats } from "@yard/shared/protocol";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HostSampler, parseMemAvailable, parsePressure } from "./host-stats.ts";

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

	test("pressure is `some avg10` of /proc/pressure", () => {
		const cpu = "some avg10=62.50 avg60=40.10 avg300=12.00 total=123456\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n";
		expect(parsePressure(cpu)).toBe(62.5);
		expect(parsePressure("")).toBeNull();
	});

	test.skipIf(process.platform !== "linux")("pressure goes out with the pong, and is null where the kernel does not say", () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-psi-"));
		writeFileSync(join(dir, "cpu"), "some avg10=71.25 avg60=0 avg300=0 total=0\n");
		const stats = new HostSampler(tmpdir(), dir).sample();
		expect(stats.cpuPressure).toBe(71.3);
		expect(stats.ioPressure).toBeNull();
		expect(HostStats.safeParse(stats).success).toBe(true);
	});
});
