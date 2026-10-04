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

	// Captured from `docker stats --no-stream --format '{{json .}}'` against a
	// real box on Docker 29.8.1, not written from the documentation: `Container`
	// is the full id, the memory figure carries three decimals and a byte count
	// under a kilobyte is plain `126B`.
	test("one docker stats line", () => {
		const line = '{"BlockIO":"0B / 0B","CPUPerc":"28.14%","Container":"a70880ae82adcf6412dc34c7863e49ccfe3c70e73884e73623b1b1143426a103","ID":"a70880ae82ad","MemPerc":"0.24%","MemUsage":"4.969MiB / 2GiB","Name":"yard-ws-ws_probe","NetIO":"1.17kB / 126B","PIDs":"2"}';
		expect(parseDockerStats(line)).toEqual({ name: "yard-ws-ws_probe", cpuPercent: 28.14, memBytes: 5210374, memLimitBytes: 2147483648, netRxBytes: 1170, netTxBytes: 126, pids: 2 });
		expect(parseDockerStats("not json")).toBeNull();
		expect(parseDockerStats('{"Name":"x","CPUPerc":"--","MemUsage":"-- / --","NetIO":"--","PIDs":"--"}')).toEqual({ name: "x", cpuPercent: null, memBytes: null, memLimitBytes: null, netRxBytes: null, netTxBytes: null, pids: null });
	});

	test("nvidia-smi rows and ps rows", () => {
		// Captured from `nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits` on an RTX 2080 SUPER.
		expect(parseGpu("NVIDIA GeForce RTX 2080 SUPER, 25, 3092, 8192\n")).toEqual([{ name: "NVIDIA GeForce RTX 2080 SUPER", utilPercent: 25, memUsedBytes: 3242196992, memTotalBytes: 8589934592 }]);
		expect(parseGpu("NVIDIA GeForce RTX 4090, 37, 2048, 24564\n")).toEqual([{ name: "NVIDIA GeForce RTX 4090", utilPercent: 37, memUsedBytes: 2147483648, memTotalBytes: 25757220864 }]);
		const ps = "    1 yws-1        02:10:01   688 sleep infinity\n   42 yws-1           05:12 51200 node /home/yws-1/app/server.js --port 3000\n";
		expect(parseProcesses(ps)).toEqual([
			{ pid: 1, user: "yws-1", elapsed: "02:10:01", rssBytes: 704512, command: "sleep infinity" },
			{ pid: 42, user: "yws-1", elapsed: "05:12", rssBytes: 52428800, command: "node /home/yws-1/app/server.js --port 3000" },
		]);
	});
});
