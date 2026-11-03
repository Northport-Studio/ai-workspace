import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestRun } from "@yard/shared/contract";
import type { BoxSpec } from "../box/driver.ts";
import { recordKill } from "../box/kills.ts";
import { endState, TestRunTracker } from "./progress.ts";
import { progressResult } from "./run.ts";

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

function box(options: ConstructorParameters<typeof TestRunTracker>[2] = {}) {
	const runDir = mkdtempSync(join(tmpdir(), "yard-runs-"));
	dirs.push(runDir);
	const spec = { id: "ctr-test", workspaceId: "ws_1", container: "slow-suite", runDir } as BoxSpec;
	const reports: TestRun[] = [];
	const tracker = new TestRunTracker((r) => reports.push(r.run), 25, options);
	trackers.push(tracker);
	const release = tracker.hold(spec);
	return { runDir, reports, release };
}

/** Runs a shell command through `yard run`, as an agent turn does: not on a terminal, with the box's tags. */
async function yardRun(runDir: string, script: string, flags: string[] = [], cwd?: string, env: Record<string, string> = {}): Promise<number> {
	const child = Bun.spawn(["bun", YARD, "run", ...flags, "--", script], { cwd, env: { ...process.env, YARD_RUN_DIR: runDir, YARD_TURN: "evc_turn", CLAUDECODE: "1", ...env }, stdout: "pipe", stderr: "pipe" });
	await new Response(child.stdout).text();
	return child.exited;
}

/** A stand-in cgroup for `yard run` to read (`memory.events`, `pids.events`), as `yard-oom.sh` reads the box's. */
function cgroup(): { dir: string; set(memoryKills: number, taskLimitHits: number): void } {
	const dir = mkdtempSync(join(tmpdir(), "yard-cgroup-"));
	dirs.push(dir);
	const set = (memoryKills: number, taskLimitHits: number) => {
		writeFileSync(join(dir, "memory.events"), `oom 0\noom_kill ${memoryKills}\n`);
		writeFileSync(join(dir, "pids.events"), `max ${taskLimitHits}\n`);
	};
	writeFileSync(join(dir, "pids.max"), "8192\n");
	set(0, 0);
	return { dir, set };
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

	test("in a subdirectory of a checkout it names the repository and the directory, for a run on the base", async () => {
		const { runDir, reports } = box();
		const checkout = join(mkdtempSync(join(tmpdir(), "yard-checkout-")), "atlas");
		dirs.push(checkout);
		mkdirSync(join(checkout, "apps", "runner"), { recursive: true });
		Bun.spawnSync(["git", "init", "-q", checkout]);
		await yardRun(runDir, 'printf "not ok 1 - copies the tools\n1..1\n"; exit 1', [], join(checkout, "apps", "runner"));
		expect(await ended(reports)).toMatchObject({ repo: "atlas", dir: "apps/runner", state: "failed" });
		// At the root of the checkout there is no directory to name.
		const root = box();
		await yardRun(root.runDir, 'printf "ok 1 - adds\n1..1\n"', [], checkout);
		const atRoot = await ended(root.reports);
		expect(atRoot.repo).toBe("atlas");
		expect(atRoot.dir).toBeUndefined();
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
		// A SIGKILL is a memory kill only when `yard run` saw the box's count rise; otherwise it is a kill, not a guess.
		expect(endState({ exitCode: 137, oom: true }, 0)).toBe("oom");
		expect(endState({ exitCode: null, signal: "SIGKILL", oom: true }, 0)).toBe("oom");
		expect(endState({ exitCode: 137 }, 0)).toBe("killed");
		expect(endState({ exitCode: null, signal: "SIGKILL", oom: false }, 0)).toBe("killed");
		expect(endState({ exitCode: null, signal: "SIGTERM" }, 0)).toBe("stopped");
		expect(endState({ exitCode: 0 }, 2)).toBe("failed");
		expect(endState({ exitCode: 0 }, 0)).toBe("passed");
	});
});

describe("what ended a run, as yard run reads it in the box", () => {
	const cases = (cg: { dir: string }, runDir: string) => ({ YARD_OOM_CGROUP: cg.dir, YARD_KILLS: join(runDir, "kills") });

	test("a SIGKILL with the box's memory-kill count up is oom", async () => {
		const { runDir, reports } = box();
		const cg = cgroup();
		expect(await yardRun(runDir, `printf 'oom 1\\noom_kill 1\\n' > "${cg.dir}/memory.events"; kill -9 $$`, [], undefined, cases(cg, runDir))).toBe(137);
		expect(await ended(reports)).toMatchObject({ state: "oom", exitCode: null });
	});

	test("a SIGKILL that was not memory and not Yard is killed, and says so", async () => {
		const { runDir, reports } = box();
		const cg = cgroup();
		expect(await yardRun(runDir, "kill -9 $$", [], undefined, cases(cg, runDir))).toBe(137);
		const last = await ended(reports);
		expect(last).toMatchObject({ state: "killed", cause: "killed by a signal from inside the box (not memory, not Yard)" });
		expect(last.lastLine).toBe("yard: the check was killed by a signal from inside the box (not memory, not Yard).");
	});

	test("a failure while the box's task limit refused a fork names the limit", async () => {
		const { runDir, reports } = box();
		const cg = cgroup();
		expect(await yardRun(runDir, `printf 'max 4\\n' > "${cg.dir}/pids.events"; exit 1`, [], undefined, cases(cg, runDir))).toBe(1);
		const last = await ended(reports);
		expect(last).toMatchObject({ state: "failed", cause: "the box reached its limit of 8192 processes and threads, so some could not start" });
		expect(last.lastLine).toBe("yard: the box reached its limit of 8192 processes and threads, so some could not start. Run fewer test files at once.");
	});

	test("a stop by Yard, with a kill record for its turn, says why", async () => {
		const { runDir, reports } = box();
		const cg = cgroup();
		const spec = { id: "ctr-test", runDir } as BoxSpec;
		const exit = yardRun(runDir, "sleep 30", [], undefined, cases(cg, runDir));
		const running = await until(() => reports.find((r) => r.state === "running"), "the run to start");
		const pid = Number(running.processId!.split(":")[1]);
		recordKill(spec, { reason: "leftovers_stopped", by: "Yard", turnId: "evc_turn", pids: [pid], box: false });
		process.kill(pid, "SIGTERM");
		expect(await exit).toBe(143);
		expect(await ended(reports)).toMatchObject({ state: "stopped", cause: "stopped by Yard: an earlier session left it running, and a new turn started in this box" });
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

/** A run directory as `yard run` leaves it, without a `yard run` behind it: the test plays its heartbeat. */
function plantRun(runDir: string, name: string, alive: string | null, startedAt = new Date(Date.now() - 60_000)) {
	const dir = join(runDir, "runs", name);
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "meta.json"), JSON.stringify({ id: name, pid: 7, command: "bun test", cwd: "/", repo: null, turn: "evc_turn", startedAt: startedAt.toISOString() }));
	writeFileSync(join(dir, "output.log"), "");
	if (alive !== null) writeFileSync(join(dir, "alive"), alive);
	return dir;
}

describe("a run whose yard run stopped reporting", () => {
	test("yard run outlives its run directory: the heartbeat after it is gone is not fatal", async () => {
		const runDir = mkdtempSync(join(tmpdir(), "yard-runs-"));
		dirs.push(runDir);
		const exit = yardRun(runDir, "sleep 5.5; exit 0");
		await until(() => (existsSync(join(runDir, "runs")) && readdirSync(join(runDir, "runs")).length ? true : undefined), "the run directory");
		rmSync(join(runDir, "runs"), { recursive: true, force: true });
		expect(await exit).toBe(0);
	}, 20_000);

	test("an empty or missing heartbeat does not end a run that just started: it counts from the start", async () => {
		const { runDir, reports } = box({ deadAfterMs: 300 });
		plantRun(runDir, "empty", "", new Date());
		plantRun(runDir, "missing", null, new Date());
		await until(() => (reports.length >= 2 ? true : undefined), "both runs");
		await Bun.sleep(200);
		expect(reports.every((r) => r.state === "running")).toBe(true);
	});

	test("is over only after two stale looks a full period apart, and reads as lost, not as stopped by a signal", async () => {
		const { runDir, reports } = box({ deadAfterMs: 300 });
		const since = Date.now();
		plantRun(runDir, "stale", String(Date.now() - 10_000));
		const last = await ended(reports);
		expect(Date.now() - since).toBeGreaterThanOrEqual(300);
		expect(reports.filter((r) => r.state === "running").length).toBeGreaterThan(0);
		expect(last).toMatchObject({ state: "stopped", exitCode: null, lastLine: "Yard lost track of this run: it stopped reporting without saying how it ended." });
	});

	test("a fresh heartbeat between two stale looks starts the count again", async () => {
		const { runDir, reports } = box({ deadAfterMs: 300 });
		const dir = plantRun(runDir, "flaky", String(Date.now() - 10_000));
		await until(() => reports[0], "the run");
		const beat = setInterval(() => writeFileSync(join(dir, "alive"), String(Date.now())), 50);
		await Bun.sleep(600);
		clearInterval(beat);
		expect(reports.every((r) => r.state === "running")).toBe(true);
	});

	test("while the runner itself stalled, a run gets that much longer", async () => {
		const { runDir, reports } = box({ deadAfterMs: 300, stalledMs: () => 1_000 });
		plantRun(runDir, "patient", String(Date.now() - 10_000));
		await until(() => reports[0], "the run");
		await Bun.sleep(700);
		expect(reports.every((r) => r.state === "running")).toBe(true);
		expect((await ended(reports)).state).toBe("stopped");
	});

	test("a finished run's long log is read a slice per look, all of it before the end is reported", async () => {
		const { runDir, reports } = box();
		const dir = plantRun(runDir, "long", String(Date.now()));
		// 5 MB of passing TAP lines: three looks at 2 MB.
		const line = "ok 1 - a test with a long enough name to fill the log quickly\n";
		const count = Math.ceil((5 * 1024 * 1024) / line.length);
		writeFileSync(join(dir, "output.log"), `TAP version 13\n${line.repeat(count)}`);
		writeFileSync(join(dir, "end.json"), JSON.stringify({ exitCode: 0, signal: null, timedOut: false }));
		const last = await ended(reports);
		expect(last).toMatchObject({ state: "passed", passed: count });
		await until(() => (readdirSync(join(runDir, "runs")).length === 0 ? true : undefined), "the run directory to go");
	});
});

describe("an agent's command read on the base branch (`format: \"progress\"`)", () => {
	const run = (over: Partial<TestRun>): TestRun => ({ id: "r", command: "bun test", label: "bun test", repo: "atlas", origin: "baseline", processId: null, source: "output", tool: "bun-test", unit: "tests", passed: 3, failed: 1, skipped: 0, total: 4, totalKind: "exact", current: null, failures: [{ file: "a.test.ts", name: "a > b" }], lastLine: null, startedAt: "2026-10-21T10:00:00Z", lastReportAt: null, state: "failed", endedAt: "2026-10-21T10:01:00Z", exitCode: 1, ...over });

	test("its named failures are its result", () => {
		expect(progressResult(run({}))).toEqual({ ok: true, failures: [{ kind: "test", file: "a.test.ts", name: "a > b" }] });
		expect(progressResult(run({ failed: 0, failures: [], exitCode: 0, state: "passed" }))).toEqual({ ok: true, failures: [] });
	});

	test("output nobody could count, more failures than are named, or an exit with no failing test is no result", () => {
		expect(progressResult(run({ source: "activity", tool: null }))).toMatchObject({ ok: false, why: "no test tool was recognised in its output" });
		expect(progressResult(run({ failed: 63 }))).toMatchObject({ ok: false, why: "63 failed, more than Yard names one by one (1)" });
		expect(progressResult(run({ failed: 0, failures: [], exitCode: 1 }))).toMatchObject({ ok: false, why: "exited with code 1 without a failing test" });
	});
});
