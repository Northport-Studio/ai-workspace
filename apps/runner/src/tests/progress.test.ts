import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestRun } from "@yard/shared/contract";
import type { BoxSpec } from "../box/driver.ts";
import { endState, TestRunTracker } from "./progress.ts";

/**
 * `yard run` in a box and the runner's tracker, together: the real command writes its run directory, the tracker
 * reads it as the runner does (through the path jail) and reports the run as it goes.
 */
const YARD = join(import.meta.dir, "..", "..", "..", "..", "docker", "box", "yard.ts");
const dirs: string[] = [];
const trackers: TestRunTracker[] = [];
afterEach(() => {
	for (const t of trackers.splice(0)) t.stop();
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function box() {
	const runDir = mkdtempSync(join(tmpdir(), "yard-runs-"));
	dirs.push(runDir);
	const spec = { id: "ctr-test", workspaceId: "ws_1", container: "slow-suite", runDir } as BoxSpec;
	const reports: TestRun[] = [];
	const tracker = new TestRunTracker((r) => reports.push(r.run), 25);
	trackers.push(tracker);
	const release = tracker.hold(spec);
	return { runDir, reports, release };
}

/** Runs a shell command through `yard run`, as an agent turn does: not on a terminal, with the box's tags. */
async function yardRun(runDir: string, script: string, flags: string[] = []): Promise<number> {
	const child = Bun.spawn(["bun", YARD, "run", ...flags, "--", script], { env: { ...process.env, YARD_RUN_DIR: runDir, YARD_TURN: "evc_turn", CLAUDECODE: "1" }, stdout: "pipe", stderr: "pipe" });
	await new Response(child.stdout).text();
	return child.exited;
}

async function until<T>(read: () => T | undefined, what: string): Promise<T> {
	const end = Date.now() + 10_000;
	for (;;) {
		const value = read();
		if (value !== undefined) return value;
		if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
		await Bun.sleep(20);
	}
}
const ended = (reports: TestRun[]) => until(() => reports.find((r) => r.state !== "running"), "the run to end");

describe("a run through yard run", () => {
	test("is reported while it goes, with its counts, its failure and how it ended, and leaves nothing behind", async () => {
		const { runDir, reports } = box();
		const exit = yardRun(runDir, 'printf "TAP version 13\\nok 1 - adds\\n"; sleep 0.4; printf "not ok 2 - multiplies\\n1..2\\n"; exit 1');
		const first = await until(() => reports.find((r) => r.passed === 1), "the first test");
		expect(first).toMatchObject({ state: "running", source: "output", tool: "tap", passed: 1, failed: 0, total: null, origin: "agent", label: "printf", endedAt: null });
		expect(first.processId).toMatch(/^evc_turn:\d+$/);
		expect(await exit).toBe(1);
		const last = await ended(reports);
		expect(last).toMatchObject({ state: "failed", passed: 1, failed: 1, total: 2, totalKind: "exact", exitCode: 1, failures: [{ file: "", name: "multiplies" }] });
		await until(() => (readdirSync(join(runDir, "runs")).length === 0 ? true : undefined), "the run directory to go");
	});

	test("the progress file wins over the output, and the agent's markers are cleared for the command", async () => {
		const { runDir, reports } = box();
		await yardRun(runDir, `echo "ok 1 - from the output"; echo '{"total": 12, "passed": 5, "current": "checkout"}' >> "$YARD_TEST_PROGRESS"; echo "marker=\${CLAUDECODE:-none}"`);
		const last = await ended(reports);
		expect(last).toMatchObject({ state: "passed", source: "file", passed: 5, total: 12, totalKind: "exact", lastLine: "marker=none" });
	});

	test("output no reader knows gives its last line and no counts", async () => {
		const { runDir, reports } = box();
		const exit = yardRun(runDir, 'echo "building the suite"; sleep 0.3; echo "waiting for the server"');
		const running = await until(() => reports.find((r) => r.lastLine === "building the suite"), "the first line");
		expect(running).toMatchObject({ state: "running", source: "activity", tool: null, passed: 0, failed: 0, total: null, totalKind: null });
		await exit;
		expect(await ended(reports)).toMatchObject({ state: "passed", source: "activity", lastLine: "waiting for the server" });
	});

	test("a timeout and a stop each end the run in their own way", async () => {
		const { runDir, reports } = box();
		expect(await yardRun(runDir, "sleep 30", ["--timeout", "0.005"])).toBe(124);
		expect(await ended(reports)).toMatchObject({ state: "timed_out" });
		expect(endState({ exitCode: 137 }, 0)).toBe("oom");
		expect(endState({ exitCode: null, signal: "SIGKILL" }, 0)).toBe("oom");
		expect(endState({ exitCode: null, signal: "SIGTERM" }, 0)).toBe("stopped");
		expect(endState({ exitCode: 0 }, 2)).toBe("failed");
		expect(endState({ exitCode: 0 }, 0)).toBe("passed");
	});
});

describe("what a box plants in its run directory", () => {
	test("a link in place of the log is not followed, and a directory without a run in it is ignored", async () => {
		const { runDir, reports } = box();
		const secret = join(runDir, "..", `secret-${Date.now()}`);
		writeFileSync(secret, "ok 1 - read from outside\n");
		dirs.push(secret);
		const dir = join(runDir, "runs", "planted");
		mkdirSync(dir, { recursive: true });
		mkdirSync(join(runDir, "runs", "empty"));
		symlinkSync(secret, join(dir, "output.log"));
		symlinkSync(secret, join(dir, "progress.jsonl"));
		writeFileSync(join(dir, "alive"), String(Date.now()));
		writeFileSync(join(dir, "meta.json"), JSON.stringify({ id: "x", pid: 4, command: "bun run e2e", cwd: "/", repo: "../../etc", turn: null, startedAt: new Date().toISOString() }));
		const seen = await until(() => reports[0], "the planted run");
		expect(seen).toMatchObject({ command: "bun run e2e", label: "e2e", repo: null, processId: null, source: "activity", passed: 0, lastLine: null });
		writeFileSync(join(dir, "end.json"), JSON.stringify({ exitCode: 0, signal: null, timedOut: false }));
		expect(await ended(reports)).toMatchObject({ state: "passed", passed: 0, lastLine: null });
		expect(existsSync(secret)).toBe(true);
		expect(reports.every((r) => r.command === "bun run e2e")).toBe(true);
	});
});
