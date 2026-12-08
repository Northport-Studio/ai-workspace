import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runnerMethods, type MethodParams, type MethodResult, type RunnerMethod } from "@yard/shared/protocol";
import { loadConfig, type RunnerConfig } from "../config.ts";
import { Runner, type RunnerOptions } from "../runner.ts";

export interface TestRunner {
	runner: Runner;
	config: RunnerConfig;
	dataDir: string;
	/** Calls a method the way the API would, with params and result validated against the protocol. */
	call<M extends RunnerMethod>(method: M, params: MethodParams<typeof runnerMethods, M>): Promise<MethodResult<typeof runnerMethods, M>>;
	stop(): Promise<void>;
}

/** A runner on a temp data dir using the process driver. No Docker, no root. */
export function createTestRunner(env: Record<string, string> = {}, options: Pick<RunnerOptions, "hosting" | "control"> = {}): TestRunner {
	const dataDir = mkdtempSync(join(tmpdir(), "yard-runner-"));
	const config = loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_DRIVER: "process", RUNNER_UNSAFE_NO_ISOLATION: "1", RUNNER_POSIX_MODE: "off", RUNNER_BOX_IDLE_MINUTES: "0", RUNNER_ENABLE_FAKE_AGENT: "1", RUNNER_LOAD_GATE: "0", ...env });
	const runner = new Runner(config, { docTimings: { materializeMs: 30, autosaveMs: 60_000, settleMs: 20 }, loginTimeScale: 0.02, ...options });
	return {
		runner,
		config,
		dataDir,
		async call(method, params) {
			const result = await runner.registry.dispatch(method, params);
			return runnerMethods[method].result.parse(result) as never;
		},
		stop: () => runner.stop(),
	};
}

/** Runs a git command on the host for test fixtures (bare remotes, seed commits). */
export async function git(cwd: string, ...args: string[]): Promise<string> {
	const proc = Bun.spawn(["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "init.defaultBranch=main", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err}`);
	return out.trim();
}
