import { describe, expect, test } from "bun:test";
import { parseDockerStats, parseGpu, parseProcesses, parseSize } from "./usage.ts";

describe("usage parsing", () => {
	test("sizes in Docker's units", () => {
		expect(parseSize("12.5MiB")).toBe(13107200);
		expect(parseSize("1.2kB")).toBe(1200);
		expect(parseSize("2GiB")).toBe(2147483648);
		expect(parseSize("0B")).toBe(0);
		expect(parseSize("--")).toBeNull();
	});

	// A line as `docker stats --no-stream --format '{{json .}}'` prints it (Docker 27).
	test("one docker stats line", () => {
		const line = '{"BlockIO":"12.3MB / 4.1MB","CPUPerc":"3.42%","Container":"8fafa0f1efe7","ID":"8fafa0f1efe7","MemPerc":"1.21%","MemUsage":"247.9MiB / 2GiB","Name":"yard-ws-ws_1","NetIO":"1.45MB / 310kB","PIDs":"23"}';
		expect(parseDockerStats(line)).toEqual({ name: "yard-ws-ws_1", cpuPercent: 3.42, memBytes: 259941990, memLimitBytes: 2147483648, netRxBytes: 1450000, netTxBytes: 310000, pids: 23 });
		expect(parseDockerStats("not json")).toBeNull();
		expect(parseDockerStats('{"Name":"x","CPUPerc":"--","MemUsage":"-- / --","NetIO":"--","PIDs":"--"}')).toEqual({ name: "x", cpuPercent: null, memBytes: null, memLimitBytes: null, netRxBytes: null, netTxBytes: null, pids: null });
	});

	test("nvidia-smi rows and ps rows", () => {
		expect(parseGpu("NVIDIA GeForce RTX 4090, 37, 2048, 24564\n")).toEqual([{ name: "NVIDIA GeForce RTX 4090", utilPercent: 37, memUsedBytes: 2147483648, memTotalBytes: 25757220864 }]);
		const ps = "    1 yws-1        02:10:01   688 sleep infinity\n   42 yws-1           05:12 51200 node /home/yws-1/app/server.js --port 3000\n";
		expect(parseProcesses(ps)).toEqual([
			{ pid: 1, user: "yws-1", elapsed: "02:10:01", rssBytes: 704512, command: "sleep infinity" },
			{ pid: 42, user: "yws-1", elapsed: "05:12", rssBytes: 52428800, command: "node /home/yws-1/app/server.js --port 3000" },
		]);
	});
});
