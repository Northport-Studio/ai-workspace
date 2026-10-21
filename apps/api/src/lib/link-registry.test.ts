import { describe, expect, test } from "bun:test";
import type { BoxStats, HostStats, RunnerCapabilities } from "@yard/shared/protocol";
import { type LoadChange, LinkRegistry, RunnerCallError, type RunnerSocket } from "./link-registry.ts";

const GB = 1e9;
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box", cpus: 8, memBytes: 16 * GB, docker: "29", gpu: [], display: false, driver: "docker", posixMode: "host" };
const host = (cpuPercent: number): HostStats => ({ cpuPercent, load1: 1, memUsedBytes: 4 * GB, memTotalBytes: 16 * GB, diskUsedBytes: 10 * GB, diskTotalBytes: 100 * GB });
const box = (cpuPercent: number, over: Partial<BoxStats> = {}): BoxStats => ({ container: null, cpuPercent, cpuLimit: 2, memBytes: 0.2 * GB, memLimitBytes: 2 * GB, ...over });

function setup() {
	const links = new LinkRegistry();
	const socket: RunnerSocket = { send: () => {}, close: () => {} };
	links.attach("run_1", socket, { capabilities: caps, version: "0.13.1" });
	const changes: LoadChange[] = [];
	links.onLoad((c) => void changes.push(c));
	return { links, changes, pong: (h?: HostStats, boxes?: Record<string, BoxStats[]>) => links.heard("run_1", socket, 5, h, boxes) };
}

describe("runner load", () => {
	test("one CPU spike is not load; three high readings are, and it clears only below the threshold minus the margin", () => {
		const { links, changes, pong } = setup();
		for (const cpu of [10, 99, 10, 10]) pong(host(cpu));
		expect(links.load("run_1", "ws_a")?.level).toBe("normal");
		expect(changes).toEqual([]);
		for (const cpu of [98, 98, 98]) pong(host(cpu));
		expect(links.load("run_1", "ws_a")).toEqual({ level: "critical", reasons: ["cpu"] });
		expect(changes).toEqual([{ runnerId: "run_1", workspaceId: null, level: "critical" }]);
		for (const cpu of [88, 88, 88]) pong(host(cpu));
		expect(links.load("run_1", "ws_a")?.level).toBe("high");
		for (const cpu of [80, 80, 80]) pong(host(cpu));
		expect(links.load("run_1", "ws_a")?.level).toBe("normal");
		expect(changes.map((c) => c.level)).toEqual(["critical", "high", "normal"]);
	});

	test("a box at its limit flags only its own workspace, after two snapshots", () => {
		const { links, changes, pong } = setup();
		const snapshot = (cpu: number) => ({ ws_a: [box(cpu)], ws_b: [box(20, { cpuLimit: null, memLimitBytes: null })] });
		pong(host(10), snapshot(195));
		// The same snapshot again (the runner samples every 30 s) is not a second reading.
		pong(host(10), snapshot(195));
		expect(links.load("run_1", "ws_a")?.level).toBe("normal");
		pong(host(10), snapshot(194));
		expect(links.load("run_1", "ws_a")).toEqual({ level: "critical", reasons: ["cpu-limit"], box: null });
		expect(links.load("run_1", "ws_b")?.level).toBe("normal");
		expect(links.boxes("run_1", "ws_a")).toEqual([box(194)]);
		expect(changes).toEqual([{ runnerId: "run_1", workspaceId: "ws_a", level: "critical" }]);
		// The box stops: its workspace is normal again.
		pong(host(10), { ws_b: [box(20, { cpuLimit: null, memLimitBytes: null })] });
		expect(links.load("run_1", "ws_a")?.level).toBe("normal");
		expect(changes.at(-1)).toEqual({ runnerId: "run_1", workspaceId: "ws_a", level: "normal" });
	});

	test("a runner that reports nothing never warns", () => {
		const { links, pong } = setup();
		pong();
		expect(links.load("run_1", "ws_a")?.level).toBe("normal");
		expect(links.boxes("run_1", "ws_a")).toBeNull();
		expect(links.load("run_other", "ws_a")).toBeNull();
	});
});

describe("runner call errors", () => {
	test("git that ran and said no is a 422 with its words, not a 502 a proxy would take for its own", () => {
		const err = new RunnerCallError("git_failed", "git push failed: remote: Permission to northport/atlas.git denied to alexkim.");
		expect(err.status).toBe(422);
		expect(err.message).toContain("Permission to northport/atlas.git denied");
		expect(new RunnerCallError("github_workflow_permission", "x").status).toBe(422);
		expect(new RunnerCallError("upstream_diverged", "x").status).toBe(409);
		expect(new RunnerCallError("timeout", "x").status).toBe(504);
		expect(new RunnerCallError("something_broke", "x").status).toBe(502);
	});
});

describe("why a link went away", () => {
	const socket = (): RunnerSocket => ({ send: () => {}, close: () => {} });

	test("the close code says silent or not answering; a new process says restarted, and why when it died", () => {
		const links = new LinkRegistry();
		const first = socket();
		links.attach("run_1", first, { capabilities: caps, version: "0.37.2", instance: "a" });
		expect(links.lossCause("run_1")).toBeNull();
		links.detach("run_1", first, 4005);
		expect(links.lossCause("run_1")).toBe("silent");

		// The same process dials again: still silent.
		const again = socket();
		links.attach("run_1", again, { capabilities: caps, version: "0.37.2", instance: "a" });
		expect(links.lossCause("run_1")).toBe("silent");
		links.detach("run_1", again, 4006);
		expect(links.lossCause("run_1")).toBe("not_answering");

		// Another process: it restarted, whatever the close looked like.
		const next = socket();
		links.attach("run_1", next, { capabilities: caps, version: "0.37.2", instance: "b" });
		expect(links.lossCause("run_1")).toBe("restarted");
		links.detach("run_1", next, 1006);
		expect(links.lossCause("run_1")).toBe("closed");
		links.attach("run_1", socket(), { capabilities: caps, version: "0.37.2", instance: "c", previousExit: { startedAt: "2026-10-21T10:00:00.000Z", oomKilled: true, restartCount: 3 } });
		expect(links.lossCause("run_1")).toBe("restarted_oom");
		// Only losses since a turn started explain it.
		expect(links.lossCause("run_1", Date.now() + 1)).toBeNull();
	});
});
