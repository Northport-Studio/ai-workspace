import { readdirSync, rmdirSync } from "node:fs";
import { dirname, parse } from "node:path";
import type { GitAuthor } from "@yard/shared/protocol";
import { RpcError } from "../rpc.ts";
import { lfsFailure } from "./lfs-failure.ts";
import type { GitOptions } from "./run.ts";

export const YARD_AUTHOR: GitAuthor = { name: "Yard", email: "yard@localhost" };

/** The tree with nothing in it: the same id in every SHA-1 repository. */
export const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
export const FIELD = "\x1f";
export const RECORD = "\x1e";
/** Git processes run at once for one listing: each is a process in the box, so one after another adds up. */
const PARALLEL = 8;

/** `fn` over `items`, at most `PARALLEL` at a time, results in order. */
export async function inParallel<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
	const out = new Array<R>(items.length);
	let next = 0;
	const work = async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await fn(items[i]!);
		}
	};
	await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, work));
	return out;
}

/** Serialises operations per repository so two commits or worktree changes never interleave. */
const locks = new Map<string, Promise<unknown>>();
export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
	const previous = locks.get(key) ?? Promise.resolve();
	const next = previous.then(fn, fn);
	locks.set(
		key,
		next.catch(() => {}),
	);
	return next;
}

const SHA = /^[0-9a-f]{7,64}$/;
export function assertSha(value: string): string {
	if (!SHA.test(value)) throw new RpcError("invalid_ref", "invalid commit id");
	return value;
}

/** Branch names the runner will create or push. No leading dash, no refspec tricks. */
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/;
export function assertBranch(value: string): string {
	if (!BRANCH.test(value) || value.includes("..") || value.endsWith("/") || value.endsWith(".lock")) throw new RpcError("invalid_ref", "invalid branch name");
	return value;
}

export function assertBranchOrSha(value: string): string {
	return SHA.test(value) ? value : assertBranch(value);
}

export type CloneProgress = { phase: "receiving" | "resolving" | "checkout" | "lfs"; percent: number };

const PROGRESS_PHASES: [RegExp, CloneProgress["phase"]][] = [
	[/Receiving objects:\s+(\d{1,3})%/g, "receiving"],
	[/Resolving deltas:\s+(\d{1,3})%/g, "resolving"],
	[/(?:Updating files|Checking out files):\s+(\d{1,3})%/g, "checkout"],
	[/(?:Downloading LFS objects|Filtering content):\s+(\d{1,3})%/g, "lfs"],
];

/**
 * The last progress git printed in a chunk of `--progress` stderr (lines end in `\r` while they update), or null. A
 * later phase wins over an earlier one in the same chunk.
 */
export function parseCloneProgress(text: string): CloneProgress | null {
	let found: CloneProgress | null = null;
	let at = -1;
	for (const [re, phase] of PROGRESS_PHASES) {
		for (const m of text.matchAll(re)) {
			if ((m.index ?? 0) < at) continue;
			at = m.index ?? 0;
			found = { phase, percent: Math.min(100, Number(m[1])) };
		}
	}
	return found;
}

/** Hands on progress at most every `everyMs`, and always a phase's first report. */
export function throttleProgress(report: (p: CloneProgress) => void, everyMs = 2_000, now = () => Date.now()): (text: string) => void {
	let last = 0;
	let phase: string | null = null;
	return (text) => {
		const p = parseCloneProgress(text);
		if (!p) return;
		if (p.phase === phase && now() - last < everyMs) return;
		last = now();
		phase = p.phase;
		report(p);
	};
}

/**
 * How long a checkout (`worktree add`, `switch`, `checkout`) may take: it writes every file of the tree, LFS ones
 * through their filter, which for a repository of large assets on Windows takes minutes, not the 2 of other commands.
 */
export const CHECKOUT_TIMEOUT_MS = 30 * 60_000;

/**
 * How long the clone (or fetch) of a workspace's own copy of a repository may take. A large repository on a slow
 * connection, or on Windows with its virus scanner reading every file, takes well over the quarter of an hour it once
 * had: stopped there, it failed every time it was tried again and showed "Cloning…" for good. What stops a clone that is
 * stuck is `PRIMARY_SYNC_IDLE_MS`; this only bounds the rest. The API waits longer than this (`repo.ensure`'s call).
 */
export const PRIMARY_SYNC_TIMEOUT_MS = 2 * 60 * 60_000;
/** A clone or fetch run with `--progress` that has printed nothing for this long is stuck: stopped, and said so. */
export const PRIMARY_SYNC_IDLE_MS = 10 * 60_000;

/** `fetchArgs` with git's progress on stderr in place of `-q`: a fetch that stands in for a clone says how far it is. */
export const withProgress = (args: string[]): string[] => args.map((arg) => (arg === "-q" ? "--progress" : arg));
/** In a primary clone's `.git`: the slug of the project that holds the clone as its own checkout (direct mode). */
export const DIRECT_MARK = "yard-direct";

/**
 * A worktree's checkout leaves Git LFS files as pointers and does not run git-lfs at all: the LFS filter is off for
 * it (an empty `process` and `smudge`, not required), so a git-lfs that is missing, fails to start or cannot download
 * does not fail it. A long-running filter that cannot start is fatal to git whatever `required` says ("the remote end
 * hung up unexpectedly"). `checkoutLfs` brings the files in afterwards with `git lfs pull`, with the repository's
 * credentials and its own time limit, and says plainly what went wrong if it cannot.
 */
export const LFS_DEFERRED = ["-c", "filter.lfs.required=false", "-c", "filter.lfs.process=", "-c", "filter.lfs.smudge="];
export const CHECKOUT = { timeoutMs: CHECKOUT_TIMEOUT_MS, env: { GIT_LFS_SKIP_SMUDGE: "1" } };

/** What a repository's (or worktree's) LFS download that failed says, as a warning: the checkout keeps pointer files. */
export function lfsWarning(result: { stdout: string; stderr: string; timedOut?: boolean }): string {
	if (result.timedOut) return "Git LFS files could not be downloaded: git lfs pull took longer than 30 minutes and was stopped.";
	const failure = lfsFailure(`${result.stderr}\n${result.stdout}`);
	const said = failure?.line ?? (result.stderr || result.stdout).trim().split("\n").pop()?.slice(0, 200) ?? "git lfs pull failed";
	const why = failure?.kind === "auth" ? "GitHub refused the download" : failure?.kind === "not_found" ? "some LFS files are not on GitHub" : failure?.kind === "missing" ? "git-lfs is not installed where git runs" : null;
	return `Git LFS files could not be downloaded${why ? ` (${why})` : ""}: ${said}`;
}

/** What a repository says when it uses Git LFS and the runner has no git-lfs: its LFS files are pointers only. */
export const LFS_MISSING = "Git LFS files were not downloaded: install git-lfs on the computer (git lfs install), then fetch the repository again.";

/**
 * Windows: where `git worktree add` put a checkout when an older runner handed git.exe `/c/…` for `C:\…`
 * (`windowsCommand`): native git reads `/c/Users/…` as `C:\c\Users\…`. Null for anything but a drive path.
 */
export function misMappedPath(target: string): string | null {
	const m = /^([A-Za-z]):[\\/]+(.+)$/.exec(target);
	if (!m) return null;
	return `${m[1]}:\\${m[1]!.toLowerCase()}\\${m[2]!.replace(/\//g, "\\").replace(/\\+$/, "")}`;
}

/** A path as git and Windows compare it: `/` for `\`, no trailing separator, any case. */
export const samePath = (a: string, b: string) => {
	const key = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
	return key(a) === key(b);
};

/** Removes `dir` and its parents while they are empty, never past the first folder under the root (`C:\c`). */
export function removeEmptyParents(dir: string): void {
	const { root } = parse(dir);
	for (let at = dir; at !== root && dirname(at) !== at; at = dirname(at)) {
		try {
			if (readdirSync(at).length) return;
			rmdirSync(at);
		} catch {
			return;
		}
		if (dirname(at) === root) return;
	}
}

/**
 * What a diff view means:
 *  - `uncommitted`  working tree (including untracked files) against HEAD
 *  - `<sha>`        that one commit
 *  - `base:<ref>`   everything on this branch since it left `<ref>`, plus uncommitted changes
 *  - `range:<A>..<B>` the commits from `A` to `B` together: from before `A` (the empty tree when `A` is the
 *    first commit) to `B`
 *  - `committed:<ref>` everything committed on this branch since it left `<ref>`, nothing uncommitted
 *  - `between:<A>..<B>` exactly `git diff A B`: between two commits, nothing uncommitted
 */
export function diffArgs(target: string): { args: string[]; untracked: boolean } {
	if (target === "uncommitted") return { args: ["HEAD"], untracked: true };
	if (target.startsWith("base:")) return { args: [`${assertBranchOrSha(target.slice(5))}...`], untracked: true };
	if (target.startsWith("committed:")) return { args: [`${assertBranchOrSha(target.slice(10))}...HEAD`], untracked: false };
	if (target.startsWith("between:")) {
		const [from, to] = target.slice(8).split("..");
		return { args: [assertSha(from ?? ""), assertSha(to ?? "")], untracked: false };
	}
	if (target.startsWith("range:")) {
		const [from, to] = target.slice(6).split("..");
		return { args: [`${assertSha(from ?? "")}^`, assertSha(to ?? "")], untracked: false };
	}
	const sha = assertSha(target);
	return { args: [`${sha}^!`], untracked: false };
}

/** A branch of the remote with its last commit, as `git for-each-ref` reports it. */
export interface RemoteBranch {
	name: string;
	commit: string;
	/** ISO 8601, the committer's date. */
	date: string;
	subject: string;
}

/**
 * Parses `git for-each-ref --format=%(refname:short)%09%(objectname:short)%09%(committerdate:iso-strict)%09%(subject)
 * refs/remotes/origin` (fixture: `__fixtures__/remote-branches.txt`). `origin/HEAD` and the bare `origin` (a symbolic ref
 * git sometimes shortens so) are not branches.
 */
export function parseRemoteBranches(stdout: string): RemoteBranch[] {
	return stdout
		.split("\n")
		.map((line) => line.split("\t"))
		.filter((parts) => parts.length >= 3)
		.map(([ref, commit, date, ...subject]) => ({ name: ref!.trim().replace(/^origin\//, ""), commit: commit!.trim(), date: date!.trim(), subject: subject.join("\t").trim() }))
		.filter((b) => b.name && b.name !== "HEAD" && b.name !== "origin");
}

/**
 * The arguments of a fetch that refreshes `origin/*`. With a token it goes to the repository's URL as the API stores it
 * (`auth.url`), with an explicit refspec, never to `origin`: the box owns `.git/config` and can point `origin` (or an
 * `insteadOf`, or an included file) anywhere, and the token would follow. Without a token nothing can leak, so a
 * public repository is still read from `origin` (or from `url` when the caller has it).
 */
export function fetchArgs(options: Pick<GitOptions, "auth">, url?: string): string[] {
	const target = options.auth?.url ?? url;
	if (options.auth && !target) throw new RpcError("remote_url_required", "An authenticated fetch needs the repository's URL; it never goes to origin.");
	if (!target) return ["fetch", "-q", "--prune", "origin"];
	return ["fetch", "-q", "--prune", "--", target, "+refs/heads/*:refs/remotes/origin/*"];
}
