import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestRun } from "@yard/shared/contract";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import type { BoxSpec } from "../box/driver.ts";
import { Link } from "../link.ts";
import { RpcRegistry } from "../rpc.ts";
import { TestRunTracker } from "./progress.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box", cpus: 8, memBytes: 16e9, docker: null, gpu: [], display: false, driver: "process", posixMode: "off" };
const runDir = mkdtempSync(join(tmpdir(), "yard-pong-"));
afterAll(() => rmSync(runDir, { recursive: true, force: true }));

/**
 * The link's pongs while the test-run tracker reads the 64 MB log `yard run` may leave (`RUN_LOG_MAX`): an API that
 * pings every 100 ms hears back within a second every time, so the runner never goes silent over a long run.
 */
test("pongs come back within a second while a 64 MB run log is read", async () => {
	const rtts: number[] = [];
	let pinger: ReturnType<typeof setInterval> | null = null;
	const server = Bun.serve({
		port: 0,
		fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response("no", { status: 400 })),
		websocket: {
			message(ws, raw) {
				const message = JSON.parse(String(raw)) as { type: string; t?: number };
				if (message.type === "hello") {
					ws.send(JSON.stringify({ type: "welcome", runnerId: "rnr_test", serverTime: new Date().toISOString() }));
					pinger = setInterval(() => ws.send(JSON.stringify({ type: "ping", t: Date.now() })), 100);
				}
				if (message.type === "pong") rtts.push(Date.now() - message.t!);
			},
		},
	});
	// Stats that are slow to read stay off the ping path.
	const link = new Link({ apiUrl: `http://localhost:${server.port}`, token: "t", registry: new RpcRegistry(), capabilities: () => caps, instance: "pong-test", hostStats: () => ({ cpuPercent: 1, load1: 0, memUsedBytes: 1, memTotalBytes: 2, diskUsedBytes: 1, diskTotalBytes: 2 }) });
	try {
		link.start();
		await link.waitUntilConnected(5_000);

		const dir = join(runDir, "runs", "big");
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "meta.json"), JSON.stringify({ id: "big", pid: 7, command: "bun test", cwd: "/", repo: null, turn: null, startedAt: new Date().toISOString() }));
		const line = "ok 1 - a passing test with a name long enough to fill sixty-four megabytes of output\n";
		writeFileSync(join(dir, "output.log"), `TAP version 13\n${line.repeat(Math.floor((64 * 1024 * 1024) / line.length))}`);
		writeFileSync(join(dir, "end.json"), JSON.stringify({ exitCode: 0, signal: null, timedOut: false }));

		const reports: TestRun[] = [];
		const tracker = new TestRunTracker((r) => reports.push(r.run), 50);
		const release = tracker.hold({ id: "ctr-pong", workspaceId: "ws_1", container: null, runDir } as BoxSpec);
		const from = rtts.length;
		const deadline = Date.now() + 120_000;
		while (!reports.some((r) => r.state !== "running") && Date.now() < deadline) await Bun.sleep(50);
		release();
		tracker.stop();
		expect(reports.at(-1)?.state).toBe("passed");
		const during = rtts.slice(from);
		expect(during.length).toBeGreaterThan(5);
		expect(Math.max(...during)).toBeLessThan(1_000);
	} finally {
		if (pinger) clearInterval(pinger);
		link.stop();
		server.stop(true);
	}
}, 180_000);
