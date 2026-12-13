import { posix } from "node:path";
import { askpassPath } from "./tooling-env.ts";
import type { GitAuthor } from "@yard/shared/protocol";
import type { BoxDriver, BoxSpec, ExecHandle, RunResult } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
import { debugging, log, redact, scrub } from "../log.ts";
import { RpcError } from "../rpc.ts";
import { lfsFailure } from "./lfs-failure.ts";

export interface GitOptions {
	/**
	 * Per-call credentials for the remote. Passed in the environment of this one command only, and handed out by
	 * `askpass.sh` only to `host` (the GitHub host the API named): a remote the box rewrote to another host gets none.
	 */
	auth?: { token: string; username?: string; host?: string; url?: string };
	author?: GitAuthor;
	stdin?: string;
	timeoutMs?: number;
	/** Stops it once it has printed nothing on stderr for this long (`runInBox`'s `idleMs`): with `--progress`, it is stuck. */
	idleMs?: number;
	maxBytes?: number;
	/** Do not throw on a non-zero exit. */
	allowFail?: boolean;
	/** Sees stderr as it comes: git's `--progress` lines. */
	onStderr?: (text: string) => void;
	/** More environment for this one command (`GIT_INDEX_FILE`). */
	env?: Record<string, string>;
}

/**
 * GitHub refuses a push that adds or changes a file under `.github/workflows/` unless the token may write workflows:
 * the GitHub App needs the Workflows permission, an OAuth App or classic token the `workflow` scope.
 */
const WORKFLOW_REFUSAL = /refusing to allow an? (GitHub App|OAuth App|Personal Access Token) to create or update workflow `([^`]+)` without `workflows?` (?:permission|scope)/;

/** What a refused workflow push needs, said so a person can act on it (docs/github-app.md). */
export function workflowRefusal(output: string): string | null {
	const match = WORKFLOW_REFUSAL.exec(output);
	if (!match) return null;
	const [, who, file] = match;
	const fix =
		who === "GitHub App"
			? "Yard's GitHub App needs the Workflows permission (Read and write): add it in the App's settings, then accept the new permission on the installation (GitHub → Settings → Applications)."
			: "The GitHub token needs the `workflow` scope (or, for a fine-grained token, Workflows: Read and write).";
	return `GitHub refused the push because it changes ${file}. ${fix}`;
}

/**
 * Repository config that could send an authenticated call (and its token) somewhere else, or run a program with the
 * token in its environment: URL rewrites, proxies and TLS overrides, a remote helper or a custom pack program. Yard
 * never sets any of these; the box can, since it owns the repository's `.git/config`.
 */
const REDIRECT_KEYS = /^(url\..*\.(insteadof|pushinsteadof)|http\.(.*\.)?(proxy|proxysslcainfo|sslverify|sslcainfo|sslcapath|sslcert|sslkey|sslbackend|extraheader|curloptresolve|followredirects|emptyauth)|remote\..*\.(vcs|uploadpack|receivepack|proxy|pushurl)|core\.(gitproxy|sshcommand|askpass))$/;

/**
 * The offending keys in `git config -z --name-only --get-regexp .` output (fixture: `__fixtures__/config-redirect.txt`).
 * The same test `yard-git-auth.py` makes in the box, which gets `REDIRECT_KEYS` from the runner (`YARD_GIT_REDIRECT_KEYS`).
 */
export function redirectingConfig(stdout: string): string[] {
	return stdout
		.split("\0")
		.map((name) => name.toLowerCase())
		.filter((key) => key && REDIRECT_KEYS.test(key));
}

/** How `yard-git-auth.py` says it refused (exit 97, `yard-git-auth: …` on stderr). */
const AUTH_REFUSED = 97;
const AUTH_REFUSAL = /^yard-git-auth: (refused|unreadable): (.*)$/m;

/** A refusal of `yard-git-auth.py` as the error it is, or null for any other outcome. */
export function authRefusal(result: Pick<RunResult, "code" | "stderr">): RpcError | null {
	if (result.code !== AUTH_REFUSED) return null;
	const match = AUTH_REFUSAL.exec(result.stderr);
	if (!match) return null;
	const [, kind, detail] = match;
	return new RpcError(
		"git_config_redirect",
		kind === "refused"
			? `This repository's git config sets ${detail}, which could send GitHub credentials elsewhere. Remove it (git config --unset) and try again.`
			: `This repository's git config could not be checked (${detail}), so no GitHub credentials were sent. Fix the config and try again.`,
	);
}

/**
 * What a failed git command leaves behind for the person who has to find out why: the command as run, where, how it
 * ended and git's own words. Travels to the API as the RPC error's `detail` and is logged as it is. Redacted.
 */
export interface GitFailureDetail {
	/** git's arguments as run, `-c` options included. */
	args: string[];
	cwd: string;
	/** Exit code; null when the runner stopped it. */
	code: number | null;
	timedOut: boolean;
	durationMs: number;
	/** The last lines of stderr, then stdout (progress lines collapsed). */
	output: string;
	/** Direct mode: the git that ran, the result of `git lfs version` there, and the PATH and HOME it had. */
	git?: string | null;
	gitLfs?: string;
	path?: string;
	home?: string;
}

/** git's own argv out of what was run (`python3 yard-git-auth.py git …` with a token). */
const gitArgs = (argv: string[]): string[] => argv.slice(Math.max(0, argv.indexOf("git")));

/** Lines of output kept in a failure's detail. */
export const DETAIL_LINES = 60;

/** `--progress` lines rewrite themselves with `\r`: only what each line ended as is kept, blank lines dropped. */
const outputLines = (text: string): string[] =>
	text
		.split("\n")
		.map((line) => line.split("\r").filter((part) => part.trim()).pop() ?? "")
		.filter((line) => line.trim());

/** git's output as a person reads it: the last `max` lines of stderr, then stdout. */
export function gitOutput(result: Pick<RunResult, "stdout" | "stderr">, max = DETAIL_LINES): string {
	return [...outputLines(result.stderr), ...outputLines(result.stdout)].slice(-max).join("\n");
}

/** The line that says what went wrong: the last `fatal:` or `error:` line, else the last line. Null for no output. */
export function lastGitLine(output: string): string | null {
	const lines = outputLines(output);
	return [...lines].reverse().find((line) => /^\s*(fatal|error):/i.test(line))?.trim() ?? lines.at(-1)?.trim() ?? null;
}

/** The git command's name in its arguments, past any leading `-c key=value`: `worktree` in `-c x=y worktree add …`. */
export function gitSubcommand(args: string[]): string {
	let i = 0;
	while (args[i] === "-c") i += 2;
	return args[i] ?? "";
}

export class GitError extends RpcError {
	constructor(
		public readonly args: string[],
		public readonly result: RunResult,
		detail?: GitFailureDetail,
	) {
		const output = outputLines(result.stderr || result.stdout).join("\n").trim();
		const workflow = workflowRefusal(output);
		// A Git LFS failure gets its own code and the line that says which (`lfsFailure`), wherever it is in the output.
		const lfs = workflow ? null : lfsFailure(`${result.stderr}\n${result.stdout}`);
		const name = gitSubcommand(args);
		super(
			workflow ? "github_workflow_permission" : lfs ? `git_lfs_${lfs.kind}` : "git_failed",
			workflow ?? (lfs ? `git ${name} failed: ${lfs.line}` : `git ${name} failed: ${output.split("\n").slice(-3).join(" ").slice(0, 400)}`),
			detail as Record<string, unknown> | undefined,
		);
	}

	/** `detail`, typed. */
	get failure(): GitFailureDetail | undefined {
		return this.detail as GitFailureDetail | undefined;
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
			env.GIT_ASKPASS = askpassPath(this.driver);
			env.YARD_GIT_TOKEN = options.auth.token;
			env.YARD_GIT_HOST = options.auth.host ?? "";
			// The box user's `~/.gitconfig` is box-writable too: an authenticated call reads only the repository's
			// config, which `run` checks first (`redirectingConfig`).
			env.GIT_CONFIG_GLOBAL = "/dev/null";
			if (options.auth.username) env.YARD_GIT_USERNAME = options.auth.username;
		}
		if (options.author) {
			env.GIT_AUTHOR_NAME = options.author.name;
			env.GIT_AUTHOR_EMAIL = options.author.email;
			env.GIT_COMMITTER_NAME = options.author.name;
			env.GIT_COMMITTER_EMAIL = options.author.email;
		}
		const git = [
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
			// Windows: worktrees under a workspace home go past 260 characters quickly.
			...(process.platform === "win32" ? ["-c", "core.longpaths=true"] : []),
			// With a token in the environment, nothing from the repository may run: no hooks, no fsmonitor daemon,
			// and only the transports Yard uses.
			// No redirect may take the request (and the token) to another host than the one asked.
			...(options.auth ? ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "protocol.allow=never", "-c", "protocol.https.allow=always", "-c", "protocol.file.allow=always", "-c", "http.followRedirects=false"] : []),
			...args,
		];
		if (!options.auth) return { argv: git, env };
		// With a token the repository's config is checked and git started in one process, in the box
		// (`yard-git-auth.py`): no second exec the box could change the config between, and nothing left unread.
		env.YARD_GIT_REDIRECT_KEYS = REDIRECT_KEYS.source;
		return { argv: ["python3", posix.join(this.driver.toolsDir, "yard-git-auth.py"), ...git], env };
	}

	async run(spec: BoxSpec, cwd: string, args: string[], options: GitOptions = {}): Promise<RunResult> {
		const { argv, env } = this.command(args, options);
		const trace = debugging("git");
		// `--debug` / YARD_DEBUG=git: git's (and git-lfs's) own trace, on stderr, which the log line below carries.
		if (trace) Object.assign(env, { GIT_TRACE: "1", GIT_TRACE_SETUP: "1", GIT_TRACE_PERFORMANCE: "1" });
		const started = Date.now();
		// With a token, git runs as a job of its own (`isolated`): nothing in the box can read the token from `/proc`.
		const result = await runInBox(this.driver, spec, argv, { cwd, env, stdin: options.stdin, timeoutMs: options.timeoutMs ?? 120_000, idleMs: options.idleMs, maxBytes: options.maxBytes, isolated: !!options.auth, onStderr: options.onStderr });
		const durationMs = Date.now() - started;
		if (trace) log.info("git", { args: gitArgs(argv), cwd, code: result.code, durationMs, ...(result.timedOut ? { timedOut: true } : {}), stderr: gitOutput({ stdout: "", stderr: result.stderr }) });
		const refused = options.auth ? authRefusal(result) : null;
		if (refused) throw refused;
		// Stopped by the time limit: said as that, not as whatever a killed git (or its LFS filter) printed last.
		if (result.timedOut && !options.allowFail) {
			const limit = result.stalled && options.idleMs ? options.idleMs : (options.timeoutMs ?? 120_000);
			const minutes = limit >= 60_000 ? `${Math.round(limit / 60_000)} minute${limit >= 120_000 ? "s" : ""}` : limit >= 1000 ? `${Math.round(limit / 1000)} seconds` : `${limit} ms`;
			const said = result.stalled ? `made no progress for ${minutes}` : `took longer than ${minutes}`;
			// Stuck: where it was (`Receiving objects:  45% (…)`), which is where it hung. A command stopped mid-way by the
			// overall limit is not quoted: what a killed git (or its LFS filter) printed last misleads.
			const at = result.stalled ? outputLines(result.stderr).at(-1)?.trim().slice(0, 160) : undefined;
			throw new RpcError("git_timeout", `git ${gitSubcommand(args)} ${said} and was stopped.${at ? ` Its last output: ${at}` : ""}`, { ...(await this.failureDetail(spec, cwd, argv, result, durationMs)) });
		}
		if (result.code !== 0 && !options.allowFail) throw new GitError(args, result, await this.failureDetail(spec, cwd, argv, result, durationMs));
		return result;
	}

	/** What a failed command leaves behind (`GitFailureDetail`), redacted. In direct mode also the PATH, HOME, git and git-lfs it had. */
	async failureDetail(spec: BoxSpec, cwd: string, argv: string[], result: RunResult, durationMs: number): Promise<GitFailureDetail> {
		const detail: GitFailureDetail = {
			args: gitArgs(argv).map(scrub),
			cwd,
			code: result.timedOut ? null : result.code,
			timedOut: !!result.timedOut,
			durationMs,
			output: scrub(gitOutput(result)).slice(-8000),
		};
		const env = this.driver.describeEnv?.(spec);
		if (!env) return detail;
		Object.assign(detail, { git: env.git, path: scrub(env.path), home: env.home });
		const lfs = await runInBox(this.driver, spec, ["git", "lfs", "version"], { cwd, timeoutMs: 10_000 }).catch((err: unknown) => ({ code: -1, stdout: "", stderr: String(err), truncated: false }));
		detail.gitLfs = scrub(lfs.code === 0 ? lfs.stdout.trim() : `failed (${lfs.code}): ${lastGitLine(`${lfs.stderr}\n${lfs.stdout}`) ?? "no output"}`).slice(0, 500);
		return detail;
	}

	/** Like `run`, with the output as a stream (a binary archive), for the caller to read and wait on. */
	stream(spec: BoxSpec, cwd: string, args: string[], options: Omit<GitOptions, "stdin" | "maxBytes" | "allowFail"> = {}): ExecHandle {
		const { argv, env } = this.command(args, options);
		return this.driver.exec(spec, argv, { cwd, env, isolated: !!options.auth });
	}
}
