import { posix } from "node:path";
import { askpassPath } from "./tooling-env.ts";
import type { GitAuthor } from "@yard/shared/protocol";
import type { BoxDriver, BoxSpec, ExecHandle, RunResult } from "../box/driver.ts";
import { runInBox } from "../box/driver.ts";
import { redact } from "../log.ts";
import { RpcError } from "../rpc.ts";

export interface GitOptions {
	/**
	 * Per-call credentials for the remote. Passed in the environment of this one command only, and handed out by
	 * `askpass.sh` only to `host` (the GitHub host the API named): a remote the box rewrote to another host gets none.
	 */
	auth?: { token: string; username?: string; host?: string; url?: string };
	author?: GitAuthor;
	stdin?: string;
	timeoutMs?: number;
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

export class GitError extends RpcError {
	constructor(
		public readonly args: string[],
		public readonly result: RunResult,
	) {
		// `--progress` lines rewrite themselves with `\r`: only what each line ended as is kept.
		const output = (result.stderr || result.stdout)
			.split("\n")
			.map((line) => line.split("\r").filter((part) => part.trim()).pop() ?? "")
			.filter((line) => line.trim())
			.join("\n")
			.trim();
		const workflow = workflowRefusal(output);
		super(workflow ? "github_workflow_permission" : "git_failed", workflow ?? `git ${args[0]} failed: ${output.split("\n").slice(-3).join(" ").slice(0, 400)}`);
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
		// With a token, git runs as a job of its own (`isolated`): nothing in the box can read the token from `/proc`.
		const result = await runInBox(this.driver, spec, argv, { cwd, env, stdin: options.stdin, timeoutMs: options.timeoutMs ?? 120_000, maxBytes: options.maxBytes, isolated: !!options.auth, onStderr: options.onStderr });
		const refused = options.auth ? authRefusal(result) : null;
		if (refused) throw refused;
		if (result.code !== 0 && !options.allowFail) throw new GitError(args, result);
		return result;
	}

	/** Like `run`, with the output as a stream (a binary archive), for the caller to read and wait on. */
	stream(spec: BoxSpec, cwd: string, args: string[], options: Omit<GitOptions, "stdin" | "maxBytes" | "allowFail"> = {}): ExecHandle {
		const { argv, env } = this.command(args, options);
		return this.driver.exec(spec, argv, { cwd, env, isolated: !!options.auth });
	}
}
