import { describe, expect, test } from "bun:test";
import type { BoxSpec } from "./box/driver.ts";
import type { HostExec } from "./exec.ts";
import { BoxLoadSampler, parseDockerStats, parseGpu, parseProcesses, parseSize } from "./usage.ts";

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

describe("BoxLoadSampler", () => {
	const spec = (id: string, workspaceId: string, container: string | null) => ({ id, workspaceId, container }) as BoxSpec;
	const line = (name: string, cpu: string, mem: string) => JSON.stringify({ Name: name, CPUPerc: cpu, MemUsage: mem, NetIO: "0B / 0B", PIDs: "3" });
	const stats = [line("yard-ws-ws_a", "195.00%", "1GiB / 2GiB"), line("yard-ctr-ws_a-billing", "12.00%", "100MiB / 2GiB"), line("yard-ws-ws_b", "50.00%", "1GiB / 15.5GiB"), line("postgres", "99%", "1GiB / 2GiB"), line("yard-ws-ws_elsewhere", "300%", "1GiB / 2GiB")].join("\n");

	function sampler(options: { driver?: "docker" | "process"; running?: BoxSpec[]; code?: number } = {}) {
		const calls: string[][] = [];
		const exec: HostExec = async (argv) => {
			calls.push(argv);
			return { code: options.code ?? 0, stdout: stats, stderr: options.code ? "Cannot connect to the Docker daemon" : "" };
		};
		const limits: Record<string, { cpus: number | null; memoryMb: number | null }> = { ws_a: { cpus: 2, memoryMb: 2048 } };
		const running = options.running ?? [spec("ws-ws_a", "ws_a", null), spec("ctr-ws_a-billing", "ws_a", "billing"), spec("ws-ws_b", "ws_b", null)];
		return { calls, s: new BoxLoadSampler({ driver: { name: options.driver ?? "docker" }, exec, running: () => running, limitsOf: (id) => limits[id] ?? null, engine: null }) };
	}

	test("one docker stats for every box, mapped back to its workspace", async () => {
		const { calls, s } = sampler();
		await s.sample();
		expect(calls).toEqual([["docker", "stats", "--no-stream", "--format", "{{json .}}"]]);
		expect(s.latest).toEqual({
			ws_a: [
				{ container: null, cpuPercent: 195, cpuLimit: 2, memBytes: 1073741824, memLimitBytes: 2147483648 },
				{ container: "billing", cpuPercent: 12, cpuLimit: 2, memBytes: 104857600, memLimitBytes: 2147483648 },
			],
			// No limits: Docker's memory limit is the machine's RAM, not the workspace's.
			ws_b: [{ container: null, cpuPercent: 50, cpuLimit: null, memBytes: 1073741824, memLimitBytes: null }],
		});
	});

	test("nothing runs without a running box, or without Docker", async () => {
		const idle = sampler({ running: [] });
		await idle.s.sample();
		expect(idle.calls).toEqual([]);
		expect(idle.s.latest).toEqual({});
		const proc = sampler({ driver: "process" });
		proc.s.start();
		await proc.s.sample();
		proc.s.stop();
		expect(proc.calls).toEqual([]);
	});

	test("a failing docker stats leaves no numbers behind", async () => {
		const { s } = sampler({ code: 1 });
		await s.sample();
		expect(s.latest).toEqual({});
	});
});
