import { join } from "node:path";
import type { TestsRunCommand, TestsRunResult } from "@yard/shared/protocol";
import { OOM_EXIT, type ParseResult, parseTestOutput, type RunFormat } from "@yard/shared/tests";
import type { TestRun } from "@yard/shared/contract";
import type { BoxDriver, BoxSpec } from "../box/driver.ts";
import { safeList, safeReadFrom, safeRemove, safeRemoveDir } from "../fs/safe.ts";
import type { Git } from "../git/run.ts";
import { type GitOps, withLock, YARD_AUTHOR } from "../git/ops.ts";
import { log } from "../log.ts";
import { RUNS_DIR, RunProgress, SUITE_PREFIX } from "./progress.ts";

export interface TestCommandSpec {
	name: string;
	run: string;
	format: RunFormat;
	timeoutMin: number;
	/** Where in the checkout it runs, relative to its root (checked by the protocol: no `..`, not absolute). */
	dir?: string;
}

/** What comes back of a command's output: enough to see why it failed. */
const TAIL_BYTES = 4096;
/** A command's output is read whole (a Playwright JSON report can be large); past this it is cut and has no summary. */
const MAX_OUTPUT = 32 * 1024 * 1024;
const SETUP_TIMEOUT_MS = 20 * 60_000;
/** Test output without colours or interactive reporters, in every tool that listens. */
const TEST_ENV = { CI: "1", NO_COLOR: "1", FORCE_COLOR: "0", TERM: "dumb" };

const tail = (text: string) => {
	const bytes = Buffer.from(text, "utf8");
	return bytes.length <= TAIL_BYTES ? text : bytes.subarray(bytes.length - TAIL_BYTES).toString("utf8").replace(/^[^\n]*\n/, "");
};

/** `2048m` → 2048. */
export function memoryLimitMb(spec: BoxSpec): number | null {
	const m = spec.limits.memory?.match(/^(\d+)([kmg])?$/i);
	if (!m) return null;
	const n = Number(m[1]);
	const unit = (m[2] ?? "").toLowerCase();
	return unit === "g" ? n * 1024 : unit === "k" ? Math.round(n / 1024) : unit === "m" ? n : Math.round(n / 1024 / 1024);
}

export const oomWhy = (spec: BoxSpec) => {
	const mb = memoryLimitMb(spec);
	return `killed: out of memory (limit ${mb ? `${mb} MB` : "the machine's memory"})`;
};

/** Where a suite's commands are told about while they run: which repository, for a comparison, a baseline or a base check. */
export interface SuiteReport {
	origin: "compare" | "baseline" | "base";
	repo: string;
	emit(run: TestRun): void;
}

/** How often a command's progress is reported while it runs, at most. */
const REPORT_EVERY_MS = 1_000;

/**
 * Runs one shell command in the box with stdout and stderr together, as a test tool's output is read. The exit code is
 * null when the command ran past its timeout and was stopped. `onOutput` gets each piece as it comes.
 */
async function runShell(driver: BoxDriver, spec: BoxSpec, cwd: string, command: string, timeoutMs: number, onOutput?: (chunk: Uint8Array) => void, env: Record<string, string> = {}): Promise<{ exit: number | null; output: string }> {
	const handle = driver.exec(spec, ["sh", "-c", `exec 2>&1\n${command}`], { cwd, env: { ...TEST_ENV, ...env } });
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		handle.kill(15);
		// Whatever ignores SIGTERM goes a little later.
		setTimeout(() => handle.kill(9), 10_000).unref?.();
	}, timeoutMs);
	const chunks: Uint8Array[] = [];
	let size = 0;
	const reader = handle.stdout.getReader();
	const drainErr = new Response(handle.stderr).text().catch(() => "");
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (size < MAX_OUTPUT) {
			chunks.push(value);
			size += value.length;
		}
		onOutput?.(value);
	}
	const code = await handle.exited;
	clearTimeout(timer);
	const stray = await drainErr;
	return { exit: timedOut ? null : code, output: Buffer.concat(chunks).toString("utf8") + stray };
}

/**
 * One command of a suite, with its progress reported while it runs: read from its output as any test run's, or from
 * the progress file it writes (`$YARD_TEST_PROGRESS`, a file under the box's run directory made for this command).
 */
async function runReported(driver: BoxDriver, spec: BoxSpec, dir: string, c: TestCommandSpec, report: SuiteReport): Promise<{ exit: number | null; output: string; run: TestRun }> {
	const started = new Date();
	const name = `${SUITE_PREFIX}${started.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
	const rel = `${RUNS_DIR}/${name}`;
	const inBox = `${driver.runPath(spec)}/${rel}`;
	const progress = new RunProgress({ id: `${spec.id}:${name}`.slice(0, 100), command: c.run, label: c.name, repo: report.repo, origin: report.origin, processId: null, startedAt: started.toISOString() });
	let offset = 0;
	let sent = 0;
	const readFile = () => {
		const file = safeReadFrom(spec.runDir, `${rel}/progress.jsonl`, offset);
		if (!file?.data.length) return;
		offset = file.offset;
		progress.file(file.data);
	};
	const tell = (force = false) => {
		if (!force && Date.now() - sent < REPORT_EVERY_MS) return;
		sent = Date.now();
		readFile();
		report.emit(progress.run());
	};
	tell(true);
	// A quiet command is still looked at: its progress file, and the time since it last said anything.
	const timer = setInterval(() => tell(), REPORT_EVERY_MS * 5);
	try {
		// The box's own user makes the directory, so the command can write the file in it.
		const res = await runShell(driver, spec, dir, `mkdir -p "${inBox}" 2>/dev/null\n${c.run}`, c.timeoutMin * 60_000, (chunk) => {
			progress.output(chunk);
			tell();
		}, { YARD_TEST_PROGRESS: `${inBox}/progress.jsonl` });
		readFile();
		const run = progress.run({ exitCode: res.exit, timedOut: res.exit === null });
		report.emit(run);
		return { ...res, run };
	} catch (err) {
		report.emit(progress.run({ exitCode: null, state: "stopped" }));
		throw err;
	} finally {
		clearInterval(timer);
		for (const file of safeList(spec.runDir, rel)) safeRemove(spec.runDir, `${rel}/${file}`);
		safeRemoveDir(spec.runDir, rel);
	}
}

/**
 * A command read as `progress`: the failures the readers named, as any `yard run`'s. Counts that come from nothing
 * (output no reader knows), and more failures than are kept by name, are no result: a comparison with them would call
 * failures new that are not.
 */
export function progressResult(run: TestRun): ParseResult {
	if (run.source === "activity") return { ok: false, why: "no test tool was recognised in its output" };
	if (run.failed > run.failures.length) return { ok: false, why: `${run.failed} failed, more than Yard names one by one (${run.failures.length})` };
	if (run.failed === 0 && run.exitCode !== 0) return { ok: false, why: `exited with code ${run.exitCode} without a failing test` };
	return { ok: true, failures: run.failures.map((f) => ({ kind: "test", file: f.file, name: f.name })) };
}

/** Told nowhere: a `progress` command still needs its output read as it goes. */
const UNREPORTED: SuiteReport = { origin: "baseline", repo: "", emit: () => {} };

/**
 * Runs the commands in a checkout and reads each one's output. The setup command, when there is one, goes first. With
 * `report`, each command's progress is told while it runs.
 */
export async function runSuite(driver: BoxDriver, spec: BoxSpec, dir: string, setup: string | null | undefined, commands: TestCommandSpec[], report?: SuiteReport): Promise<Pick<TestsRunResult, "setupFailed" | "commands">> {
	if (setup) {
		const res = await runShell(driver, spec, dir, setup, SETUP_TIMEOUT_MS);
		if (res.exit !== 0) {
			const oomKilled = res.exit === OOM_EXIT;
			const why = oomKilled ? oomWhy(spec) : res.exit === null ? "setup timed out" : `setup exited with code ${res.exit}`;
			return { setupFailed: { exit: res.exit, oomKilled, why, tail: tail(res.output) }, commands: [] };
		}
	}
	const results: TestsRunCommand[] = [];
	for (const c of commands) {
		const started = Date.now();
		const cwd = c.dir ? join(dir, c.dir) : dir;
		const res: { exit: number | null; output: string; run?: TestRun } = report || c.format === "progress" ? await runReported(driver, spec, cwd, c, report ?? UNREPORTED) : await runShell(driver, spec, cwd, c.run, c.timeoutMin * 60_000);
		const oomKilled = res.exit === OOM_EXIT;
		const parsed = c.format !== "progress" ? parseTestOutput(c.format, res) : res.exit === OOM_EXIT ? { ok: false as const, why: "killed: out of memory" } : res.exit === null ? { ok: false as const, why: "timed out" } : progressResult(res.run!);
		const why = parsed.ok ? null : oomKilled ? oomWhy(spec) : res.exit === null ? `timed out after ${c.timeoutMin} min` : parsed.why;
		results.push({ name: c.name, exit: res.exit, ok: parsed.ok, failures: parsed.ok ? parsed.failures : [], oomKilled, why, tail: tail(res.output) });
		log.info("tests_command_done", { boxId: spec.id, name: c.name, exit: res.exit, ok: parsed.ok, failures: parsed.ok ? parsed.failures.length : null, ms: Date.now() - started });
	}
	return { setupFailed: null, commands: results };
}

/** Where a repository's scratch checkout and its kept `node_modules` live, under the workspace home (never tracked or listed). */
export const scratchDir = (home: string, repo: string) => join(home, ".yard", "run", "tests", repo);

/**
 * A baseline run: a scratch detached worktree of the workspace's clone at `sha`, with `mergeBranch` merged in when
 * asked, the suite run in it, and the worktree removed again. `node_modules` is kept aside between runs of the same
 * repository, so the setup's install is quick the next time.
 */
export async function runAtCommit(
	deps: { driver: BoxDriver; git: Git; gitOps: GitOps },
	spec: BoxSpec,
	primary: string,
	repo: string,
	checkout: { sha: string; mergeBranch?: string },
	setup: string | null | undefined,
	commands: TestCommandSpec[],
	report?: SuiteReport,
): Promise<TestsRunResult> {
	const { driver, git, gitOps } = deps;
	const base = scratchDir(spec.home, repo);
	const target = join(base, "wt");
	const cache = join(base, "node_modules");
	// One scratch checkout per repository: runs of the same one wait for each other.
	return withLock(`tests:${spec.workspaceId}:${repo}`, async () => {
		await git.exec(spec, spec.home, ["mkdir", "-p", base]);
		await gitOps.removeWorktree(spec, primary, target);
		await git.exec(spec, spec.home, ["rm", "-rf", target]);
		await gitOps.addDetachedWorktree(spec, primary, target, checkout.sha);
		try {
			if (checkout.mergeBranch) {
				const merged = await git.run(spec, target, ["merge", "--no-commit", "--no-ff", "-q", checkout.mergeBranch], { allowFail: true, author: YARD_AUTHOR });
				if (merged.code !== 0) {
					await git.run(spec, target, ["merge", "--abort"], { allowFail: true });
					return { head: checkout.sha, dirty: false, conflict: true, setupFailed: null, commands: [] };
				}
			}
			await git.exec(spec, target, ["sh", "-c", `if [ -d "${cache}" ]; then mv "${cache}" node_modules; fi; exit 0`]);
			const ran = await runSuite(driver, spec, target, setup, commands, report);
			return { head: checkout.sha, dirty: !!checkout.mergeBranch, conflict: false, ...ran };
		} finally {
			await git.exec(spec, target, ["sh", "-c", `if [ -d node_modules ]; then rm -rf "${cache}"; mv node_modules "${cache}"; fi; exit 0`]).catch(() => {});
			await gitOps.removeWorktree(spec, primary, target).catch(() => {});
			await git.exec(spec, spec.home, ["rm", "-rf", target]).catch(() => {});
		}
	});
}
