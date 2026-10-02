import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BoxDriver, BoxSpec, ExecHandle, ExecOptions } from "./driver.ts";

/**
 * Runs "box" commands as plain host processes in the workspace home.
 * NO ISOLATION: anything an agent or a repository script runs has the
 * runner's own privileges. Tests only; `loadConfig` refuses this driver
 * unless RUNNER_UNSAFE_NO_ISOLATION=1.
 */
/** What a locally installed browser needs to start. Everything else of the runner's environment stays out. */
function browserEnv(): Record<string, string> {
	const out: Record<string, string> = {};
	for (const key of ["LD_LIBRARY_PATH", "NODE_PATH", "CHROMIUM_PATH", "PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH", "FONTCONFIG_SYSROOT", "DISPLAY"]) {
		const value = process.env[key];
		if (value) out[key] = value;
	}
	return out;
}

export class ProcessDriver implements BoxDriver {
	readonly name = "process" as const;
	/** The repo's docker/box directory, where the helper scripts live. */
	readonly toolsDir = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..", "..", "docker", "box");
	private readonly live = new Set<string>();

	constructor(unsafeNoIsolation: boolean) {
		if (!unsafeNoIsolation) throw new Error("the process driver has no isolation and is disabled");
	}

	runPath(spec: BoxSpec): string {
		return spec.runDir;
	}

	async ensure(spec: BoxSpec): Promise<void> {
		mkdirSync(spec.runDir, { recursive: true });
		this.live.add(spec.id);
	}

	exec(spec: BoxSpec, argv: string[], options: ExecOptions = {}): ExecHandle {
		const interactive = !!options.interactive;
		const proc = Bun.spawn(argv, {
			cwd: options.cwd ?? spec.workdir,
			env: { PATH: process.env.PATH ?? "", LANG: "C.UTF-8", ...browserEnv(), ...spec.env, HOME: spec.home, ...options.env },
			stdout: "pipe",
			stderr: "pipe",
			stdin: interactive || options.stdin !== undefined ? "pipe" : "ignore",
		});
		if (options.stdin !== undefined && proc.stdin) {
			proc.stdin.write(options.stdin);
			if (!interactive) void proc.stdin.end();
		}
		return {
			stdout: proc.stdout as ReadableStream<Uint8Array>,
			stderr: proc.stderr as ReadableStream<Uint8Array>,
			write: interactive ? (data) => void proc.stdin?.write(data) : undefined,
			closeStdin: interactive ? () => void proc.stdin?.end() : undefined,
			exited: proc.exited,
			kill: (signal) => proc.kill(signal),
		};
	}

	async stop(id: string): Promise<void> {
		this.live.delete(id);
	}

	async remove(id: string): Promise<void> {
		this.live.delete(id);
	}

	async running(id: string): Promise<boolean> {
		return this.live.has(id);
	}

	async list(): Promise<string[]> {
		return [...this.live];
	}
}
