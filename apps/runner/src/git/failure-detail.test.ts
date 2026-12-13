/**
 * A failed git command leaves behind what a person needs to find out why (`GitFailureDetail`): the command, where it
 * ran, how long and how it ended, git's last lines, and in direct mode the PATH, HOME, git and git-lfs it had. Never a
 * token, whether it was registered with `redact` or written into a remote URL.
 */
import { describe, expect, test } from "bun:test";
import type { BoxDriver, BoxSpec, ExecHandle } from "../box/driver.ts";
import { redact, setDebug } from "../log.ts";
import { Git, GitError, gitOutput, lastGitLine } from "./run.ts";

const stream = (text: string) => new Response(text).body as ReadableStream<Uint8Array>;
/** A stream that stays open after its text until `close` is called: a stuck git's stderr, closed when it is killed. */
function openStream(text: string): { stream: ReadableStream<Uint8Array>; close: () => void } {
	let close = () => {};
	const stream = new ReadableStream<Uint8Array>({
		start: (c) => {
			c.enqueue(new TextEncoder().encode(text));
			close = () => c.close();
		},
	});
	return { stream, close: () => close() };
}

/** A driver whose every command ends with `code` and prints `stderr`; `git lfs version` answers `lfs`. */
function fakeDriver(reply: (argv: string[]) => { code: number; stdout?: string; stderr?: string; hang?: boolean; /** stderr stays open after its text, as a stuck git's does. */ open?: boolean }, env?: { path: string; home: string; git: string | null }): BoxDriver {
	return {
		name: "process",
		toolsDir: "/tools",
		runPath: () => "/run",
		describeEnv: env ? () => env : undefined,
		exec: (_spec: BoxSpec, argv: string[]): ExecHandle => {
			const r = reply(argv);
			let kill: () => void = () => {};
			const open = r.open ? openStream(r.stderr ?? "") : null;
			const exited = r.hang ? new Promise<number>((resolve) => (kill = () => (open?.close(), resolve(143)))) : Promise.resolve(r.code);
			return { stdout: stream(r.stdout ?? ""), stderr: open ? open.stream : stream(r.stderr ?? ""), exited, kill: () => kill() };
		},
	} as unknown as BoxDriver;
}

const SPEC = {} as BoxSpec;

describe("GitError detail", () => {
	test("carries the command, folder, exit code, duration and git's last lines", async () => {
		const stderr = ["Updating files:  10% (1/10)\rUpdating files: 100% (10/10)", "Downloading big.blend (12 MB)", "Error downloading object: big.blend (abc): Smudge error", "error: external filter 'git-lfs filter-process' failed", "fatal: big.blend: smudge filter lfs failed"].join("\n");
		const driver = fakeDriver((argv) => (argv.includes("version") ? { code: 0, stdout: "git-lfs/3.8.1 (GitHub; windows amd64)\n" } : { code: 128, stderr }), { path: "C:\\Program Files\\Git\\bin;C:\\Windows", home: "C:\\Users\\h\\yard\\ws", git: "C:\\Program Files\\Git\\bin\\git.exe" });
		const err = await new Git(driver).run(SPEC, "/ws/repos/game", ["worktree", "add", "-q", "/ws/p/game", "main"]).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(GitError);
		const detail = (err as GitError).failure!;
		expect(detail.args).toContain("worktree");
		expect(detail.args[0]).toBe("git");
		expect(detail.cwd).toBe("/ws/repos/game");
		expect(detail.code).toBe(128);
		expect(detail.timedOut).toBe(false);
		expect(typeof detail.durationMs).toBe("number");
		// Progress lines collapse to what they ended as.
		expect(detail.output).toContain("Updating files: 100% (10/10)");
		expect(detail.output).not.toContain("10% (1/10)");
		expect(detail.output).toContain("fatal: big.blend: smudge filter lfs failed");
		expect(detail.git).toBe("C:\\Program Files\\Git\\bin\\git.exe");
		expect(detail.gitLfs).toBe("git-lfs/3.8.1 (GitHub; windows amd64)");
		expect(detail.path).toContain("Git\\bin");
		expect(detail.home).toBe("C:\\Users\\h\\yard\\ws");
	});

	test("a git-lfs that does not run says how it failed", async () => {
		const driver = fakeDriver((argv) => (argv.includes("version") ? { code: 1, stderr: "git: 'lfs' is not a git command. See 'git --help'." } : { code: 1, stderr: "fatal: nope" }), { path: "/usr/bin", home: "/home/w", git: "/usr/bin/git" });
		const err = (await new Git(driver).run(SPEC, "/x", ["status"]).catch((e: unknown) => e)) as GitError;
		expect(err.failure!.gitLfs).toContain("'lfs' is not a git command");
	});

	test("keeps at most 60 lines of output", () => {
		const many = Array.from({ length: 200 }, (_, i) => `line ${i}`).join("\n");
		const out = gitOutput({ stdout: "", stderr: many }).split("\n");
		expect(out).toHaveLength(60);
		expect(out.at(-1)).toBe("line 199");
	});

	test("never carries a token: registered secrets and credentials in a URL are redacted", async () => {
		const token = "ghs_fakeToken1234567890abcdef";
		redact(token);
		const driver = fakeDriver(() => ({ code: 128, stderr: `fatal: unable to access 'https://x-access-token:${token}@github.com/acme/game.git/': 403\nremote: token ${token} refused` }), { path: "/usr/bin", home: "/home/w", git: "/usr/bin/git" });
		const err = (await new Git(driver).run(SPEC, "/x", ["fetch", `https://x-access-token:${token}@github.com/acme/game.git`]).catch((e: unknown) => e)) as GitError;
		const all = JSON.stringify(err.detail);
		expect(all).not.toContain(token);
		expect(all).toContain("[redacted]");
	});

	test("a Docker box (no describeEnv) leaves the direct-mode fields out", async () => {
		const driver = fakeDriver(() => ({ code: 1, stderr: "fatal: no" }));
		const err = (await new Git(driver).run(SPEC, "/x", ["status"]).catch((e: unknown) => e)) as GitError;
		expect(err.failure!.path).toBeUndefined();
		expect(err.failure!.gitLfs).toBeUndefined();
	});
});

describe("lastGitLine", () => {
	test("the last fatal/error line, else the last line", () => {
		expect(lastGitLine("a\nerror: one\nfatal: two\nhint: three")).toBe("fatal: two");
		expect(lastGitLine("a\nb")).toBe("b");
		expect(lastGitLine("")).toBeNull();
	});
});

describe("time limits", () => {
	test("a command stopped by its time limit says it timed out and names the command, never git's last words", async () => {
		const driver = fakeDriver((argv) => (argv.includes("version") ? { code: 0, stdout: "git-lfs/3.8.1" } : { code: 0, hang: true, stderr: "error: external filter 'git-lfs filter-process' failed\nfatal: x.blend: smudge filter lfs failed" }), { path: "/usr/bin", home: "/h", git: "/usr/bin/git" });
		const err = (await new Git(driver).run(SPEC, "/x", ["worktree", "add", "/t", "main"], { timeoutMs: 50 }).catch((e: unknown) => e)) as GitError;
		expect(err.code).toBe("git_timeout");
		expect(err.message).toBe("git worktree took longer than 50 ms and was stopped.");
		expect(err.message).not.toContain("lfs");
		expect((err.detail as { timedOut: boolean; code: number | null }).timedOut).toBe(true);
		expect((err.detail as { code: number | null }).code).toBeNull();
	});

	test("a command stopped for making no progress says where it was", async () => {
		const driver = fakeDriver((argv) => (argv.includes("version") ? { code: 0, stdout: "git-lfs/3.8.1" } : { code: 0, hang: true, open: true, stderr: "Cloning into 'game'...\nReceiving objects:  10% (1/10)\rReceiving objects:  45% (5/10), 1.20 GiB | 2.00 MiB/s" }), { path: "/usr/bin", home: "/h", git: "/usr/bin/git" });
		const err = (await new Git(driver).run(SPEC, "/x", ["clone", "--progress", "u", "game"], { timeoutMs: 60_000, idleMs: 50 }).catch((e: unknown) => e)) as GitError;
		expect(err.code).toBe("git_timeout");
		expect(err.message).toBe("git clone made no progress for 50 ms and was stopped. Its last output: Receiving objects:  45% (5/10), 1.20 GiB | 2.00 MiB/s");
	});

	test("a worktree checkout gets 30 minutes, not the 2 of other commands", async () => {
		const { CHECKOUT_TIMEOUT_MS, GitOps } = await import("./ops.ts");
		const seen: { args: string[]; timeoutMs?: number }[] = [];
		// A checkout that takes 3 minutes: past the old limit, inside the new one.
		const git = {
			run: async (_s: unknown, _c: string, args: string[], options: { timeoutMs?: number } = {}) => {
				seen.push({ args, timeoutMs: options.timeoutMs });
				const limit = options.timeoutMs ?? 120_000;
				if (args.includes("worktree") && args.includes("add") && limit < 180_000) throw new Error("stopped by the time limit");
				if (args[0] === "rev-parse") return { code: args.includes("refs/heads/project/x") ? 1 : 0, stdout: "abc\n", stderr: "", truncated: false };
				return { code: 0, stdout: "", stderr: "", truncated: false };
			},
		};
		await new GitOps(git as never).addWorktree(SPEC, "/nonexistent/primary", "/nonexistent/target", "project/x", "main");
		const add = seen.find((s) => s.args.includes("worktree") && s.args.includes("add"));
		expect(add?.timeoutMs).toBe(CHECKOUT_TIMEOUT_MS);
	});
});

describe("--debug", () => {
	/** Runs `git status` in /repo with git's debug log on or off: the lines logged and the env git ran with. */
	async function status(debug: boolean): Promise<{ lines: string[]; env: Record<string, string> }> {
		const lines: string[] = [];
		const envs: Record<string, string>[] = [];
		const original = console.log;
		console.log = (line: string) => void lines.push(String(line));
		const driver = {
			...fakeDriver(() => ({ code: 0 })),
			exec: (_s: BoxSpec, _argv: string[], options: { env?: Record<string, string> } = {}) => {
				envs.push(options.env ?? {});
				return { stdout: stream(""), stderr: stream("12:00:00.000 trace: built-in: git status\n"), exited: Promise.resolve(0), kill: () => {} };
			},
		} as unknown as BoxDriver;
		try {
			if (debug) setDebug("git");
			await new Git(driver).run(SPEC, "/repo", ["status"]);
		} finally {
			setDebug(undefined);
			console.log = original;
		}
		return { lines, env: envs[0]! };
	}

	test("each git command is logged with its arguments, folder, duration and exit code, and git runs with its trace on", async () => {
		const { lines, env } = await status(true);
		expect(env).toMatchObject({ GIT_TRACE: "1", GIT_TRACE_SETUP: "1", GIT_TRACE_PERFORMANCE: "1" });
		const entry = JSON.parse(lines.find((line) => line.includes('"tag":"git"'))!) as { args: string[]; cwd: string; code: number; durationMs: number; stderr: string };
		expect(entry.args).toContain("status");
		expect(entry.cwd).toBe("/repo");
		expect(entry.code).toBe(0);
		expect(typeof entry.durationMs).toBe("number");
		expect(entry.stderr).toContain("trace: built-in: git status");
	});

	test("without it, nothing is logged and git runs without a trace", async () => {
		const { lines, env } = await status(false);
		expect(env.GIT_TRACE).toBeUndefined();
		expect(lines.some((line) => line.includes('"tag":"git"'))).toBe(false);
	});
});
