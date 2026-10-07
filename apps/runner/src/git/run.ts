import { posix } from "node:path";
import type { GitAuthor } from "@yard/shared/protocol";
import type { BoxDriver, BoxSpec, ExecHandle, RunResult } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
import { redact } from "../log.ts";
import { RpcError } from "../rpc.ts";

export interface GitOptions {
	/** Per-call credentials for the remote. Passed in the environment of this one command only. */
	auth?: { token: string; username?: string };
	author?: GitAuthor;
	stdin?: string;
	timeoutMs?: number;
	maxBytes?: number;
	/** Do not throw on a non-zero exit. */
	allowFail?: boolean;
	/** More environment for this one command (`GIT_INDEX_FILE`). */
	env?: Record<string, string>;
}

export class GitError extends RpcError {
	constructor(
		public readonly args: string[],
		public readonly result: RunResult,
	) {
		super("git_failed", `git ${args[0]} failed: ${(result.stderr || result.stdout).trim().split("\n").slice(-3).join(" ").slice(0, 400)}`);
	}
}

/**
 * Git always runs inside the workspace's box, never on the runner host: a
 * repository's config, hooks or filters could otherwise execute code with
 * the runner's privileges.
 */
export class Git {
	constructor(private readonly driver: BoxDriver) {}

	/** A plain command in the box, next to git's own: changing file modes around a checkout. */
	exec(spec: BoxSpec, cwd: string, argv: string[]): Promise<RunResult> {
		return runInBox(this.driver, spec, argv, { cwd, timeoutMs: 5 * 60_000 });
	}

	private command(args: string[], options: GitOptions): { argv: string[]; env: Record<string, string> } {
		const env: Record<string, string> = {
			GIT_TERMINAL_PROMPT: "0",
			// The runner reads status and diffs while an agent may be committing in the same checkout.
			// Without this, a read takes the index lock to refresh it and the agent's `git add` fails.
			GIT_OPTIONAL_LOCKS: "0",
			GIT_CONFIG_NOSYSTEM: "1",
			LC_ALL: "C",
			...options.env,
		};
		if (options.auth) {
			redact(options.auth.token);
			env.GIT_ASKPASS = posix.join(this.driver.toolsDir, "askpass.sh");
			env.YARD_GIT_TOKEN = options.auth.token;
			if (options.auth.username) env.YARD_GIT_USERNAME = options.auth.username;
		}
		if (options.author) {
			env.GIT_AUTHOR_NAME = options.author.name;
			env.GIT_AUTHOR_EMAIL = options.author.email;
			env.GIT_COMMITTER_NAME = options.author.name;
			env.GIT_COMMITTER_EMAIL = options.author.email;
		}
		const argv = [
			"git",
			// No stored credentials, no external protocol helpers, and the box user owns nothing by passwd entry.
			"-c",
			"credential.helper=",
			"-c",
			"protocol.ext.allow=never",
			"-c",
			"safe.directory=*",
			"-c",
			"core.quotepath=false",
			...args,
		];
		return { argv, env };
	}

	async run(spec: BoxSpec, cwd: string, args: string[], options: GitOptions = {}): Promise<RunResult> {
		const { argv, env } = this.command(args, options);
		const result = await runInBox(this.driver, spec, argv, { cwd, env, stdin: options.stdin, timeoutMs: options.timeoutMs ?? 120_000, maxBytes: options.maxBytes });
		if (result.code !== 0 && !options.allowFail) throw new GitError(args, result);
		return result;
	}

	/** Like `run`, with the output as a stream (a binary archive), for the caller to read and wait on. */
	stream(spec: BoxSpec, cwd: string, args: string[], options: Omit<GitOptions, "stdin" | "maxBytes" | "allowFail"> = {}): ExecHandle {
		const { argv, env } = this.command(args, options);
		return this.driver.exec(spec, argv, { cwd, env });
	}
}
