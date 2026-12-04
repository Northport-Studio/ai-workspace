import { existsSync, mkdirSync, readdirSync, rmSync, rmdirSync } from "node:fs";
import { safeMkdir, safeReadText, safeWrite } from "../fs/safe.ts";
import { basename, dirname, join, parse } from "node:path";
import type { GitAuthor, GitCommit, GitFileChange, GitOperation, GitStatus } from "@yard/shared/protocol";
import type { BoxSpec } from "../box/driver.ts";
import { RpcError } from "../rpc.ts";
import { parseLastCommit, parseLsTree } from "./blobs.ts";
import { hunkPatch } from "./hunk.ts";
import { MigrationRenumber, onlyMigrations, renumberMessage, type Renumbered } from "./migrations.ts";
import type { Git, GitOptions } from "./run.ts";
import { lfsFailure } from "./lfs-failure.ts";

export const YARD_AUTHOR: GitAuthor = { name: "Yard", email: "yard@localhost" };

/** The tree with nothing in it: the same id in every SHA-1 repository. */
export const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const FIELD = "\x1f";
const RECORD = "\x1e";
/** Git processes run at once for one listing: each is a process in the box, so one after another adds up. */
const PARALLEL = 8;

/** `fn` over `items`, at most `PARALLEL` at a time, results in order. */
async function inParallel<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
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

/** The largest file `git.show` hands over: what an editor tab can hold. */
const SHOW_MAX_BYTES = 4 * 1024 * 1024;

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
/** In a primary clone's `.git`: the slug of the project that holds the clone as its own checkout (direct mode). */
export const DIRECT_MARK = "yard-direct";

/**
 * A worktree's checkout leaves Git LFS files as pointers and does not run git-lfs at all: the LFS filter is off for
 * it (an empty `process` and `smudge`, not required), so a git-lfs that is missing, fails to start or cannot download
 * does not fail it. A long-running filter that cannot start is fatal to git whatever `required` says ("the remote end
 * hung up unexpectedly"). `checkoutLfs` brings the files in afterwards with `git lfs pull`, with the repository's
 * credentials and its own time limit, and says plainly what went wrong if it cannot.
 */
const LFS_DEFERRED = ["-c", "filter.lfs.required=false", "-c", "filter.lfs.process=", "-c", "filter.lfs.smudge="];
const CHECKOUT = { timeoutMs: CHECKOUT_TIMEOUT_MS, env: { GIT_LFS_SKIP_SMUDGE: "1" } };


/** What a repository's (or worktree's) LFS download that failed says, as a warning: the checkout keeps pointer files. */
function lfsWarning(result: { stdout: string; stderr: string; timedOut?: boolean }): string {
	if (result.timedOut) return "Git LFS files could not be downloaded: git lfs pull took longer than 30 minutes and was stopped.";
	const failure = lfsFailure(`${result.stderr}\n${result.stdout}`);
	const said = failure?.line ?? (result.stderr || result.stdout).trim().split("\n").pop()?.slice(0, 200) ?? "git lfs pull failed";
	const why = failure?.kind === "auth" ? "GitHub refused the download" : failure?.kind === "not_found" ? "some LFS files are not on GitHub" : failure?.kind === "missing" ? "git-lfs is not installed where git runs" : null;
	return `Git LFS files could not be downloaded${why ? ` (${why})` : ""}: ${said}`;
}

/** What a repository says when it uses Git LFS and the runner has no git-lfs: its LFS files are pointers only. */
export const LFS_MISSING = "Git LFS files were not downloaded: install git-lfs on the runner's machine (git lfs install), then fetch the repository again.";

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
const samePath = (a: string, b: string) => {
	const key = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
	return key(a) === key(b);
};

/** Removes `dir` and its parents while they are empty, never past the first folder under the root (`C:\c`). */
function removeEmptyParents(dir: string): void {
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

export interface GitOpsOptions {
	/** Where an earlier, mis-mapped `worktree add` may have put a checkout (`misMappedPath` on Windows, nothing elsewhere). */
	strayPath?: ((target: string) => string | null) | null;
}

export class GitOps {
	private readonly migrations: MigrationRenumber;
	private readonly strayPath: ((target: string) => string | null) | null;

	constructor(
		private readonly git: Git,
		options: GitOpsOptions = {},
	) {
		this.migrations = new MigrationRenumber(git);
		this.strayPath = options.strayPath !== undefined ? options.strayPath : process.platform === "win32" ? misMappedPath : null;
	}

	/**
	 * A checkout an earlier `worktree add` made in the wrong place (`strayPath`) is moved to `target`, where Yard
	 * keeps it, with its branch and anything in it; the empty folders it leaves are removed. Called under the clone's lock.
	 */
	private async recoverStrayWorktree(spec: BoxSpec, primary: string, target: string): Promise<void> {
		const stray = this.strayPath?.(target);
		if (!stray || existsSync(join(target, ".git"))) return;
		const found = (await this.listWorktrees(spec, primary)).find((w) => samePath(w.path, stray));
		if (!found || !existsSync(stray)) return;
		// `worktree move` into a folder that exists would put it inside: an empty one is removed first, anything else stays as it is.
		if (existsSync(target)) {
			if (readdirSync(target).length) return;
			rmdirSync(target);
		}
		mkdirSync(dirname(target), { recursive: true });
		await this.git.run(spec, primary, ["worktree", "move", found.path, target]);
		removeEmptyParents(dirname(stray));
	}

	/** A history repo: created once, with an exclude file that controls what is tracked. */
	async initHistoryRepo(spec: BoxSpec, dir: string, exclude: string): Promise<void> {
		if (!existsSync(join(dir, ".git"))) {
			await this.git.run(spec, dir, ["init", "-q", "-b", "main"]);
		}
		// Hooks never run for history repos, whatever ends up in the tree.
		await this.git.run(spec, dir, ["config", "core.hooksPath", "/dev/null"]);
		// `.git` is the workspace user's: a planted `info` symlink must not turn this into a write as root elsewhere.
		safeMkdir(dir, ".git/info");
		safeWrite(dir, ".git/info/exclude", `${exclude}\n`);
		const head = await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", "HEAD"], { allowFail: true });
		if (head.code !== 0) {
			await this.git.run(spec, dir, ["commit", "-q", "--allow-empty", "-m", "Workspace created"], { author: YARD_AUTHOR });
		}
	}

	/**
	 * A history repo made before `node_modules/` was excluded learns to leave it out, and what it already tracks there
	 * leaves the index (`git add -A` would keep staging it whatever the exclude says). Only the index: the files stay.
	 */
	excludeDependencies(spec: BoxSpec, dir: string): Promise<void> {
		return withLock(dir, async () => {
			const current = safeReadText(dir, ".git/info/exclude");
			if (current !== null && !current.split("\n").includes("node_modules/")) safeWrite(dir, ".git/info/exclude", `${current.replace(/\n*$/, "")}\nnode_modules/\n`);
			await this.git.run(spec, dir, ["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--", ":(glob)**/node_modules/**"], { allowFail: true });
		});
	}

	async head(spec: BoxSpec, dir: string): Promise<string | null> {
		const res = await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", "HEAD"], { allowFail: true });
		return res.code === 0 ? res.stdout.trim() : null;
	}

	/** Stages everything the repo tracks and commits. Returns null when there was nothing to commit. */
	commitAll(spec: BoxSpec, dir: string, message: string, author: GitAuthor, options: { refuseMidOperation?: boolean } = {}): Promise<string | null> {
		return withLock(dir, async () => {
			if (options.refuseMidOperation) await this.assertNoOperation(spec, dir);
			await this.git.run(spec, dir, ["add", "-A"]);
			const staged = await this.git.run(spec, dir, ["diff", "--cached", "--quiet"], { allowFail: true });
			if (staged.code === 0) return null;
			await this.git.run(spec, dir, ["commit", "-q", "-m", message || "Update"], { author });
			return this.head(spec, dir);
		});
	}

	/** A file as it is at a ref. What is not text, or past the cap, comes back without its text. */
	async show(spec: BoxSpec, dir: string, ref: string, path: string): Promise<{ exists: boolean; text: string | null; size: number; truncated: boolean; sha: string | null }> {
		const safeRef = assertBranchOrSha(ref);
		const sha = await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", `${safeRef}^{commit}`], { allowFail: true });
		if (sha.code !== 0) return { exists: false, text: null, size: 0, truncated: false, sha: null };
		const commit = sha.stdout.trim();
		const size = await this.git.run(spec, dir, ["cat-file", "-s", `${commit}:${path}`], { allowFail: true });
		if (size.code !== 0) return { exists: false, text: null, size: 0, truncated: false, sha: commit };
		const bytes = Number(size.stdout.trim()) || 0;
		if (bytes > SHOW_MAX_BYTES) return { exists: true, text: null, size: bytes, truncated: true, sha: commit };
		const shown = await this.git.run(spec, dir, ["show", `${commit}:${path}`], { allowFail: true, maxBytes: SHOW_MAX_BYTES + 1024 });
		if (shown.code !== 0) return { exists: false, text: null, size: 0, truncated: false, sha: commit };
		return { exists: true, text: shown.stdout.includes("\0") ? null : shown.stdout, size: bytes, truncated: false, sha: commit };
	}

	async log(spec: BoxSpec, dir: string, limit: number, range?: string): Promise<GitCommit[]> {
		const args = ["log", `-n${Math.min(Math.max(limit, 1), 500)}`, `--format=%H${FIELD}%h${FIELD}%s${FIELD}%an${FIELD}%ae${FIELD}%aI${RECORD}`];
		if (range) args.push(range, "--");
		const res = await this.git.run(spec, dir, args, { allowFail: true });
		if (res.code !== 0) return [];
		return res.stdout
			.split(RECORD)
			.map((r) => r.trim())
			.filter(Boolean)
			.map((r) => {
				const [sha, short, message, author, email, date] = r.split(FIELD);
				return { sha: sha!, short: short!, message: message ?? "", author: author ?? "", email: email ?? "", date: date ?? "" };
			});
	}

	/** `base`: also count the branch against it (`origin/main`), as it stands locally: nothing is fetched. */
	async status(spec: BoxSpec, dir: string, base?: string): Promise<GitStatus> {
		const res = await this.git.run(spec, dir, ["status", "--porcelain=v2", "--branch", "--untracked-files=all"]);
		let branch: string | null = null;
		let head: string | null = null;
		let upstream: string | null = null;
		let ahead = 0;
		let behind = 0;
		let dirty = 0;
		const conflicted: string[] = [];
		for (const line of res.stdout.split("\n")) {
			if (line.startsWith("# branch.oid ")) head = line.slice(13) === "(initial)" ? null : line.slice(13);
			else if (line.startsWith("# branch.head ")) branch = line.slice(14) === "(detached)" ? null : line.slice(14);
			else if (line.startsWith("# branch.upstream ")) upstream = line.slice(18);
			else if (line.startsWith("# branch.ab ")) {
				const m = line.match(/\+(\d+) -(\d+)/);
				if (m) {
					ahead = Number(m[1]);
					behind = Number(m[2]);
				}
			} else if (line && !line.startsWith("#")) {
				dirty++;
				// `u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>`: an unmerged file.
				if (line.startsWith("u ")) conflicted.push(line.split(" ").slice(10).join(" "));
			}
		}
		const stat = await this.git.run(spec, dir, ["diff", "--shortstat", "HEAD"], { allowFail: true });
		const additions = Number(stat.stdout.match(/(\d+) insertion/)?.[1] ?? 0);
		const deletions = Number(stat.stdout.match(/(\d+) deletion/)?.[1] ?? 0);
		let aheadBase = 0;
		let behindBase = 0;
		if (base && head) {
			const counts = await this.git.run(spec, dir, ["rev-list", "--left-right", "--count", `${assertBranchOrSha(base)}...HEAD`], { allowFail: true });
			const m = counts.code === 0 ? counts.stdout.trim().match(/^(\d+)\s+(\d+)$/) : null;
			if (m) {
				behindBase = Number(m[1]);
				aheadBase = Number(m[2]);
			} else if (!(await this.resolves(spec, dir, base))) {
				// The repository had no commit when the branch started: everything on it is ahead.
				aheadBase = Number((await this.git.run(spec, dir, ["rev-list", "--count", "HEAD"], { allowFail: true })).stdout.trim() || 0);
			}
		}
		return { branch, head, dirty, ahead, behind, upstream, additions, deletions, aheadBase, behindBase, operation: await this.operation(spec, dir), conflicted };
	}

	/** The merge, rebase, cherry-pick or revert a checkout is in the middle of, by the files git keeps for it. */
	async operation(spec: BoxSpec, dir: string): Promise<GitOperation | null> {
		const gitDir = await this.git.run(spec, dir, ["rev-parse", "--absolute-git-dir"], { allowFail: true });
		if (gitDir.code !== 0) return null;
		// The directory is an argument, never part of the script.
		const res = await this.git.exec(spec, dir, [
			"sh",
			"-c",
			'if [ -d "$1/rebase-merge" ] || [ -d "$1/rebase-apply" ]; then echo rebase; elif [ -f "$1/MERGE_HEAD" ]; then echo merge; elif [ -f "$1/CHERRY_PICK_HEAD" ]; then echo cherry_pick; elif [ -f "$1/REVERT_HEAD" ]; then echo revert; fi',
			"sh",
			gitDir.stdout.trim(),
		]);
		const found = res.stdout.trim();
		return found === "rebase" || found === "merge" || found === "cherry_pick" || found === "revert" ? found : null;
	}

	private async assertNoOperation(spec: BoxSpec, dir: string): Promise<void> {
		const operation = await this.operation(spec, dir);
		if (operation) throw new RpcError("git_operation_in_progress", `A ${operation.replace("_", "-")} is half done in this checkout. Finish or abort it first.`);
	}

	/** Refreshes `origin/*`. A worktree shares its clone's remote refs, so this is what every count against the base reads. */
	async fetch(spec: BoxSpec, dir: string, options: Pick<GitOptions, "auth"> = {}): Promise<void> {
		await this.git.run(spec, dir, fetchArgs(options), { ...options, timeoutMs: 10 * 60_000 });
	}

	/** Fetch, then fast-forward to the branch's upstream. Never merges: a branch that has diverged is left exactly as it was. */
	pull(spec: BoxSpec, dir: string, options: Pick<GitOptions, "auth"> = {}): Promise<{ updated: boolean; head: string | null }> {
		return withLock(dir, async () => {
			await this.assertNoOperation(spec, dir);
			await this.fetch(spec, dir, options);
			const status = await this.status(spec, dir);
			if (!status.branch) throw new RpcError("detached_head", "This checkout is not on a branch.");
			if (!status.upstream) throw new RpcError("no_upstream", "This branch is not on GitHub yet, so there is nothing to pull.");
			if (status.behind === 0) return { updated: false, head: status.head };
			if (status.ahead > 0) throw new RpcError("upstream_diverged", `The branch and GitHub have diverged: ${status.ahead} commit(s) here are not on GitHub and ${status.behind} on GitHub are not here. Nothing was changed.`);
			await this.git.run(spec, dir, ["merge", "-q", "--ff-only", "@{upstream}"]);
			return { updated: true, head: await this.head(spec, dir) };
		});
	}

	/**
	 * Fetch, then merge `base` into the branch. A merge and not a rebase: the branch may have an open pull request and
	 * is never force-pushed. On a conflict the merge is aborted, so the tree is as it was, and the files are answered.
	 * Drizzle migrations both sides numbered the same are renumbered (`renumbered`): when they are all that conflicts,
	 * the merge is finished without anyone, and after a clean merge the renumbering is a commit of its own.
	 */
	updateFromBase(spec: BoxSpec, dir: string, base: string, author: GitAuthor, options: Pick<GitOptions, "auth"> = {}): Promise<{ result: "merged" | "up_to_date" | "conflict"; head: string | null; files: string[]; renumbered?: Renumbered[] }> {
		return withLock(dir, async () => {
			assertBranchOrSha(base);
			await this.assertNoOperation(spec, dir);
			const before = await this.status(spec, dir);
			if (!before.branch) throw new RpcError("detached_head", "This checkout is not on a branch.");
			if (before.dirty > 0) throw new RpcError("uncommitted_changes", "Commit or discard the changed files first: the update merges into a clean tree.");
			await this.fetch(spec, dir, options);
			const res = await this.git.run(spec, dir, ["merge", "--no-edit", base], { author, allowFail: true, timeoutMs: 5 * 60_000 });
			if (res.code !== 0) {
				const files = (await this.git.run(spec, dir, ["diff", "--name-only", "--diff-filter=U", "-z"], { allowFail: true })).stdout.split("\0").filter(Boolean);
				if ((await this.operation(spec, dir)) !== "merge") throw new RpcError("git_failed", `git merge failed: ${(res.stderr || res.stdout).trim().split("\n").slice(-3).join(" ").slice(0, 400)}`);
				// Only the journal and snapshots of migrations both sides numbered the same: renumbered, and the merge finished.
				if (onlyMigrations(files) && before.head) {
					const renumbered = await this.migrations.renumber(spec, dir, before.head, base).catch(() => []);
					const left = (await this.git.run(spec, dir, ["diff", "--name-only", "--diff-filter=U", "-z"], { allowFail: true })).stdout.split("\0").filter(Boolean);
					if (renumbered.length && !left.length) {
						await this.git.run(spec, dir, ["commit", "-q", "--no-edit"], { author });
						return { result: "merged" as const, head: await this.head(spec, dir), files: [], renumbered };
					}
				}
				await this.git.run(spec, dir, ["merge", "--abort"]);
				return { result: "conflict" as const, head: before.head, files };
			}
			const head = await this.head(spec, dir);
			// Merged cleanly, yet both sides may have used the same migration numbers: ours move up after base's.
			if (head !== before.head && before.head) {
				const renumbered = await this.migrations.renumber(spec, dir, before.head, base).catch(async () => {
					await this.git.run(spec, dir, ["reset", "-q", "--hard", "HEAD"], { allowFail: true });
					return [];
				});
				if (renumbered.length) {
					await this.git.run(spec, dir, ["commit", "-q", "-m", renumberMessage(renumbered)], { author });
					return { result: "merged" as const, head: await this.head(spec, dir), files: [], renumbered };
				}
			}
			return { result: head === before.head ? ("up_to_date" as const) : ("merged" as const), head, files: [] };
		});
	}

	/**
	 * A follow-up branch moves: the commits after `upstream` go onto `onto`. Pushed with a lease on what the remote had,
	 * and only ever to `branch`, which must be what is checked out here. A conflict is aborted and answered, for the same
	 * resolve flow a merge's conflict goes to.
	 */
	rebaseFollowUp(spec: BoxSpec, dir: string, input: { onto: string; upstream: string; branch: string; author: GitAuthor; auth: NonNullable<GitOptions["auth"]>; url: string }): Promise<{ result: "rebased" | "up_to_date" | "conflict" | "busy"; head: string | null; files: string[]; pushed: boolean }> {
		return withLock(dir, async () => {
			const branch = assertBranch(input.branch);
			const onto = assertBranchOrSha(input.onto);
			const upstream = assertSha(input.upstream);
			const before = await this.status(spec, dir);
			if (before.branch !== branch) throw new RpcError("wrong_branch", `This checkout is on ${before.branch ?? "no branch"}, not ${branch}.`);
			// Never under someone's hands: the next measure tries again.
			if (before.dirty > 0 || before.operation) return { result: "busy", head: before.head, files: [], pushed: false };
			await this.fetch(spec, dir, { auth: { ...input.auth, url: input.auth.url ?? input.url } });
			const target = (await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", `${onto}^{commit}`])).stdout.trim();
			const merged = await this.git.run(spec, dir, ["merge-base", "--is-ancestor", target, "HEAD"], { allowFail: true });
			if (merged.code === 0) return { result: "up_to_date", head: before.head, files: [], pushed: false };
			const lease = (await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", `refs/remotes/origin/${branch}`], { allowFail: true })).stdout.trim();
			const rebase = await this.git.run(spec, dir, ["rebase", "-q", "--onto", target, upstream, branch], { allowFail: true, author: input.author });
			if (rebase.code !== 0) {
				const files = (await this.git.run(spec, dir, ["diff", "--name-only", "--diff-filter=U"], { allowFail: true })).stdout.split("\n").filter(Boolean);
				await this.git.run(spec, dir, ["rebase", "--abort"], { allowFail: true });
				return { result: "conflict", head: before.head, files, pushed: false };
			}
			const head = await this.head(spec, dir);
			if (!lease || !head) return { result: "rebased", head, files: [], pushed: false };
			await this.git.run(spec, dir, ["push", "-q", `--force-with-lease=refs/heads/${branch}:${lease}`, "--", input.url, `${head}:refs/heads/${branch}`], { auth: input.auth, timeoutMs: 10 * 60_000 });
			await this.git.run(spec, dir, ["update-ref", `refs/remotes/origin/${branch}`, head]);
			return { result: "rebased", head, files: [], pushed: true };
		});
	}

	/** What merging `base` would conflict on, computed in git's object store: the tree and the index are not touched. */
	async conflictPreview(spec: BoxSpec, dir: string, base: string): Promise<{ conflicts: boolean; files: string[] }> {
		const res = await this.git.run(spec, dir, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "HEAD", assertBranchOrSha(base)], { allowFail: true });
		// 0: merges cleanly. 1: conflicts; the output is the tree id, then the conflicted paths. Anything else: git could not tell.
		if (res.code === 0) return { conflicts: false, files: [] };
		if (res.code !== 1) throw new RpcError("git_failed", `git merge-tree failed: ${(res.stderr || res.stdout).trim().slice(0, 300)}`);
		const files = [...new Set(res.stdout.split("\0").slice(1).filter(Boolean))];
		return { conflicts: true, files };
	}

	/** Aborts whatever is half done; the tree goes back to where it was before the operation. */
	abort(spec: BoxSpec, dir: string): Promise<GitOperation> {
		return withLock(dir, async () => {
			const operation = await this.operation(spec, dir);
			if (!operation) throw new RpcError("nothing_to_abort", "No merge or rebase is in progress in this checkout.");
			await this.git.run(spec, dir, [operation === "cherry_pick" ? "cherry-pick" : operation, "--abort"]);
			return operation;
		});
	}

	/** Tracked plus untracked-but-not-ignored files. */
	async files(spec: BoxSpec, dir: string, cap = 20_000): Promise<{ files: string[]; truncated: boolean }> {
		const res = await this.git.run(spec, dir, ["ls-files", "-co", "--exclude-standard", "-z"], { maxBytes: 16 * 1024 * 1024 });
		const all = res.stdout.split("\0").filter(Boolean);
		return { files: all.slice(0, cap), truncated: all.length > cap || res.truncated };
	}

	/**
	 * What a diff view means:
	 *  - `uncommitted`  working tree (including untracked files) against HEAD
	 *  - `<sha>`        that one commit
	 *  - `base:<ref>`   everything on this branch since it left `<ref>`, plus uncommitted changes
	 *  - `range:<A>..<B>` the commits from `A` to `B` together: from before `A` (the empty tree when `A` is the
	 *    first commit) to `B`
	 *  - `committed:<ref>` everything committed on this branch since it left `<ref>`, nothing uncommitted
	 *  - `between:<A>..<B>` exactly `git diff A B`: the review digest's merge base and head, nothing uncommitted
	 */
	private diffArgs(target: string): { args: string[]; untracked: boolean } {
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

	/** What `git diff` compares for a target: the working tree's base, or a range whose first commit may be the root. */
	private async diffBase(spec: BoxSpec, dir: string, args: string[]): Promise<string[]> {
		if (args[0] === "HEAD" || args[0]!.endsWith("...")) return this.workingTreeBase(spec, dir, args[0]!);
		if (args.length === 2 && args[0]!.endsWith("^")) {
			const parent = await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", `${args[0]}^{commit}`], { allowFail: true });
			if (parent.code !== 0) {
				// The range starts at the first commit: everything it added counts, against the empty tree.
				const empty = await this.git.run(spec, dir, ["hash-object", "-t", "tree", "/dev/null"]);
				return [empty.stdout.trim(), args[1]!];
			}
		}
		return args;
	}

	async diffFiles(spec: BoxSpec, dir: string, target: string): Promise<GitFileChange[]> {
		const { args, untracked } = this.diffArgs(target);
		const base = await this.diffBase(spec, dir, args);
		const [numstat, names, others] = await Promise.all([
			this.git.run(spec, dir, ["diff", "--numstat", "-z", "--no-renames", ...base], { allowFail: true }),
			this.git.run(spec, dir, ["diff", "--name-status", "-z", "--no-renames", ...base], { allowFail: true }),
			untracked ? this.git.run(spec, dir, ["ls-files", "-o", "--exclude-standard", "-z"], { allowFail: true }) : null,
		]);
		const status = new Map<string, GitFileChange["status"]>();
		const nameParts = names.stdout.split("\0").filter(Boolean);
		for (let i = 0; i + 1 < nameParts.length; i += 2) status.set(nameParts[i + 1]!, (nameParts[i]![0] as GitFileChange["status"]) ?? "M");
		const files: GitFileChange[] = [];
		for (const row of numstat.stdout.split("\0").filter(Boolean)) {
			const [add, del, ...rest] = row.split("\t");
			const path = rest.join("\t");
			files.push({ path, status: status.get(path) ?? "M", additions: add === "-" ? 0 : Number(add), deletions: del === "-" ? 0 : Number(del), binary: add === "-" });
		}
		if (others) {
			const paths = others.stdout.split("\0").filter(Boolean);
			const counts = await inParallel(paths, (path) => this.git.run(spec, dir, ["diff", "--no-index", "--numstat", "/dev/null", path], { allowFail: true }));
			paths.forEach((path, i) => {
				const add = counts[i]!.stdout.split("\t")[0] ?? "0";
				files.push({ path, status: "A", additions: add === "-" ? 0 : Number(add), deletions: 0, binary: add === "-" });
			});
		}
		return files.sort((a, b) => a.path.localeCompare(b.path));
	}

	/** `HEAD` → working tree vs HEAD; `<ref>...` → working tree vs the merge base with `<ref>`. */
	private async workingTreeBase(spec: BoxSpec, dir: string, arg: string): Promise<string[]> {
		if (arg === "HEAD") return ["HEAD"];
		const ref = arg.slice(0, -3);
		const base = await this.git.run(spec, dir, ["merge-base", ref, "HEAD"], { allowFail: true });
		return [base.code === 0 ? base.stdout.trim() : ref];
	}

	async diff(spec: BoxSpec, dir: string, target: string, path: string | undefined, maxLines: number): Promise<{ diff: string; truncated: boolean }> {
		const { args, untracked } = this.diffArgs(target);
		const base = await this.diffBase(spec, dir, args);
		const gitArgs = ["diff", "--no-color", "--no-renames", ...base];
		if (path) gitArgs.push("--", path);
		const [tracked, others] = await Promise.all([
			this.git.run(spec, dir, gitArgs, { allowFail: true, maxBytes: 4 * 1024 * 1024 }),
			untracked ? this.git.run(spec, dir, ["ls-files", "-o", "--exclude-standard", "-z", ...(path ? ["--", path] : [])], { allowFail: true }) : null,
		]);
		let out = tracked.stdout;
		if (others) {
			const files = others.stdout.split("\0").filter(Boolean).slice(0, 200);
			const added = await inParallel(files, (file) => this.git.run(spec, dir, ["diff", "--no-color", "--no-index", "/dev/null", file], { allowFail: true, maxBytes: 1024 * 1024 }));
			out += added.map((res) => res.stdout).join("");
		}
		const lines = out.split("\n");
		const truncated = lines.length > maxLines;
		return { diff: truncated ? lines.slice(0, maxLines).join("\n") : out, truncated };
	}

	revert(spec: BoxSpec, dir: string, sha: string, author: GitAuthor): Promise<string> {
		return withLock(dir, async () => {
			const res = await this.git.run(spec, dir, ["revert", "--no-edit", assertSha(sha)], { author, allowFail: true });
			if (res.code !== 0) {
				await this.git.run(spec, dir, ["revert", "--abort"], { allowFail: true });
				throw new RpcError("revert_conflict", "That change conflicts with later edits and cannot be reverted automatically.");
			}
			return (await this.head(spec, dir))!;
		});
	}

	/** Restores the tracked files to a past commit as one new commit, without rewriting history. */
	restoreTo(spec: BoxSpec, dir: string, sha: string, author: GitAuthor): Promise<string> {
		return withLock(dir, async () => {
			const target = assertSha(sha);
			await this.git.run(spec, dir, ["read-tree", "--reset", "-u", target]);
			const staged = await this.git.run(spec, dir, ["diff", "--cached", "--quiet"], { allowFail: true });
			if (staged.code !== 0) await this.git.run(spec, dir, ["commit", "-q", "-m", `Revert to ${target.slice(0, 7)}`], { author });
			return (await this.head(spec, dir))!;
		});
	}

	/**
	 * Like `restoreTo`, for one directory of the repo only (a sheet of the workspace canvas): its files become what
	 * they were at `sha`, files added since are removed, and everything else in the repo stays as it is.
	 */
	restorePathTo(spec: BoxSpec, dir: string, sha: string, path: string, author: GitAuthor): Promise<string> {
		return withLock(dir, async () => {
			const target = assertSha(sha);
			if (path.startsWith("-") || path.startsWith("/") || path.includes("\0") || path.split("/").includes("..")) throw new RpcError("invalid_path", "invalid path");
			// Files tracked now go first, so what did not exist at `sha` is gone afterwards; then the old ones come back.
			await this.git.run(spec, dir, ["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--", path]);
			await this.git.run(spec, dir, ["checkout", "-q", target, "--", path], { allowFail: true });
			// Whatever is left in the directory that the commit did not have is removed from the tree as well.
			await this.git.run(spec, dir, ["clean", "-qfd", "--", path], { allowFail: true });
			await this.git.run(spec, dir, ["add", "-A", "--", path]);
			const staged = await this.git.run(spec, dir, ["diff", "--cached", "--quiet"], { allowFail: true });
			if (staged.code !== 0) await this.git.run(spec, dir, ["commit", "-q", "-m", `Revert sheet to ${target.slice(0, 7)}`], { author });
			return (await this.head(spec, dir))!;
		});
	}

	/**
	 * Takes one hunk back out of the working tree (`git apply -R`), nothing staged or committed. Checked first, so a
	 * hunk the file no longer has (the diff moved on) changes nothing and says so.
	 */
	revertHunk(spec: BoxSpec, dir: string, path: string, hunk: string): Promise<void> {
		const patch = hunkPatch(path, hunk);
		return withLock(dir, async () => {
			const check = await this.git.run(spec, dir, ["apply", "-R", "--check", "-"], { stdin: patch, allowFail: true });
			if (check.code !== 0) throw new RpcError("hunk_stale", `${path} no longer has this change as shown: the diff has moved on. Look at it again before reverting.`);
			await this.git.run(spec, dir, ["apply", "-R", "-"], { stdin: patch });
		});
	}

	async discard(spec: BoxSpec, dir: string, paths: string[]): Promise<void> {
		if (paths.length === 0) {
			await this.git.run(spec, dir, ["reset", "-q", "--hard", "HEAD"]);
			await this.git.run(spec, dir, ["clean", "-qfd"]);
			return;
		}
		for (const path of paths) {
			if (path.startsWith("-") || path.includes("\0")) throw new RpcError("invalid_path", "invalid path");
			const tracked = await this.git.run(spec, dir, ["ls-files", "--error-unmatch", "--", path], { allowFail: true });
			if (tracked.code === 0) await this.git.run(spec, dir, ["checkout", "-q", "HEAD", "--", path]);
			else await this.git.run(spec, dir, ["clean", "-qfd", "--", path]);
		}
	}

	/** Clones (or fetches) a primary repository under `~/repos`. */
	/**
	 * A reference clone is for reading. Its files are made read-only (everything
	 * but `.git`, which worktrees write to), so an edit in a terminal fails
	 * with "Permission denied" instead of quietly changing what every project
	 * branches from. The files belong to the workspace user, who could change
	 * the mode back on purpose: this stops accidents, it is not a wall.
	 */
	private async lockPrimary(spec: BoxSpec, dir: string, locked: boolean): Promise<void> {
		// Windows (direct mode): a read-only attribute would stop git itself (worktrees, fetches) from writing there.
		if (process.platform === "win32") return;
		const mode = locked ? "a-w" : "u+w";
		await this.git.exec(spec, dir, ["sh", "-c", `find . -path ./.git -prune -o -exec chmod ${mode} {} + 2>/dev/null; exit 0`]);
	}

	/**
	 * The blob id of each path at HEAD (null: not a file there), and for a path whose blob is not the `known` one the
	 * last commit that touched it. Paths are checked by the caller (`isRepoPath`) and never read as pathspecs.
	 */
	async blobs(spec: BoxSpec, dir: string, paths: { path: string; known?: string | null }[]): Promise<{ head: string | null; files: { path: string; blob: string | null; commit: { sha: string; author: string; at: string } | null }[] }> {
		const head = await this.head(spec, dir);
		if (!head || !paths.length) return { head, files: paths.map((p) => ({ path: p.path, blob: null, commit: null })) };
		const found = new Map<string, string>();
		// In batches: a command line has a length limit.
		for (let i = 0; i < paths.length; i += 100) {
			const res = await this.git.run(spec, dir, ["--literal-pathspecs", "ls-tree", "-z", head, "--", ...paths.slice(i, i + 100).map((p) => p.path)], { allowFail: true });
			if (res.code === 0) for (const [path, sha] of parseLsTree(res.stdout)) found.set(path, sha);
		}
		const files = await inParallel(paths, async (p) => {
			const blob = found.get(p.path) ?? null;
			if (p.known === undefined || p.known === blob) return { path: p.path, blob, commit: null };
			const log = await this.git.run(spec, dir, ["--literal-pathspecs", "log", "-1", `--format=%H${FIELD}%an${FIELD}%aI`, head, "--", p.path], { allowFail: true });
			return { path: p.path, blob, commit: log.code === 0 ? parseLastCommit(log.stdout) : null };
		});
		return { head, files };
	}

	/** Remote branches of a primary clone, asked from the remote now (refs only: the checkout does not move). */
	async remoteBranches(spec: BoxSpec, dir: string, options: Pick<GitOptions, "auth"> = {}): Promise<string[]> {
		return (await this.remoteBranchDetails(spec, dir, options)).map((b) => b.name).sort();
	}

	/** The remote's branches after a fetch, each with its last commit: newest first. */
	async remoteBranchDetails(spec: BoxSpec, dir: string, options: Pick<GitOptions, "auth"> = {}): Promise<RemoteBranch[]> {
		await this.git.run(spec, dir, fetchArgs(options), { ...options, allowFail: true, timeoutMs: 5 * 60_000 });
		const res = await this.git.run(spec, dir, ["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)%09%(objectname:short)%09%(committerdate:iso-strict)%09%(subject)", "refs/remotes/origin"], { allowFail: true });
		return parseRemoteBranches(res.stdout);
	}

	/** Fetches and puts a primary clone on `branch` of its remote. Refuses a branch the remote does not have. */
	checkoutPrimary(spec: BoxSpec, dir: string, branch: string, options: Pick<GitOptions, "auth">): Promise<{ head: string | null }> {
		return withLock(dir, async () => {
			assertBranch(branch);
			const holder = this.directHolder(dir);
			if (holder) throw new RpcError("repo_held", `This repository is checked out directly by ${holder}: its branch changes once that project is closed.`);
			await this.git.run(spec, dir, fetchArgs(options), { ...options, timeoutMs: 15 * 60_000 });
			const known = await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", `refs/remotes/origin/${branch}`], { allowFail: true });
			if (known.code !== 0) throw new RpcError("unknown_branch", `The repository has no branch called ${branch}.`);
			await this.lockPrimary(spec, dir, false);
			try {
				await this.git.run(spec, dir, ["checkout", "-q", "-f", "-B", branch, `origin/${branch}`], { timeoutMs: CHECKOUT_TIMEOUT_MS });
			} finally {
				await this.lockPrimary(spec, dir, true);
			}
			return { head: await this.head(spec, dir) };
		});
	}

	/** Makes a primary clone writable again so the runner can remove it. */
	unlockPrimary(spec: BoxSpec, dir: string): Promise<void> {
		return this.lockPrimary(spec, dir, false);
	}

	/** The project (slug) holding a primary clone directly (`checkout_mode = direct`), or null. */
	directHolder(dir: string): string | null {
		return safeReadText(join(dir, ".git"), DIRECT_MARK)?.trim() || null;
	}

	/**
	 * A project takes a primary clone as its own checkout: no worktree. The clone is unlocked for it and marked held
	 * (`.git/yard-direct`), so a fetch (`ensurePrimary`) no longer moves its checkout. With `branch` not the one it is
	 * on, that branch is made (or switched to) in the same checkout, keeping what is uncommitted. Taking it again for
	 * the same project changes nothing; another project's hold is refused.
	 */
	holdPrimary(spec: BoxSpec, dir: string, slug: string, branch: string): Promise<void> {
		return withLock(dir, async () => {
			assertBranch(branch);
			const holder = this.directHolder(dir);
			if (holder && holder !== slug) throw new RpcError("repo_held", `This repository is checked out directly by ${holder}.`);
			await this.lockPrimary(spec, dir, false);
			safeWrite(join(dir, ".git"), DIRECT_MARK, `${slug}\n`);
			const current = (await this.status(spec, dir)).branch;
			if (current === branch) return;
			const exists = await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`], { allowFail: true });
			await this.git.run(spec, dir, exists.code === 0 ? ["switch", "-q", branch] : ["switch", "-q", "--no-track", "-c", branch], { timeoutMs: CHECKOUT_TIMEOUT_MS });
		});
	}

	/**
	 * The holding project lets the clone go: the mark is removed and the files are locked again. What it left in the
	 * checkout (commits, uncommitted files, a branch of its own) stays: the next fetch puts the checkout back on the
	 * workspace branch only when nothing is uncommitted.
	 */
	releasePrimary(spec: BoxSpec, dir: string, slug: string): Promise<void> {
		return withLock(dir, async () => {
			if (this.directHolder(dir) !== slug) return;
			const mark = join(dir, ".git", DIRECT_MARK);
			if (existsSync(mark)) rmSync(mark, { force: true });
			await this.lockPrimary(spec, dir, true);
		});
	}

	/**
	 * A project that held the clone directly moves to a worktree (`lifecycle.switchToWorktree`): the commits of its
	 * checkout go on `branch` (`ctr/<slug>`), made at the clone's HEAD unless the checkout is on it already, and the
	 * clone goes back to `workspaceBranch` at `origin/<workspaceBranch>`, let go and locked like any reference clone.
	 * Refused while the checkout has uncommitted changes: they would stay behind in the clone, or be thrown away.
	 * The worktree itself is made afterwards with `addWorktree`.
	 */
	releaseToBranch(spec: BoxSpec, dir: string, slug: string, branch: string, workspaceBranch: string): Promise<void> {
		return withLock(dir, async () => {
			assertBranch(branch);
			assertBranch(workspaceBranch);
			const holder = this.directHolder(dir);
			if (holder && holder !== slug) throw new RpcError("repo_held", `This repository is checked out directly by ${holder}.`);
			const dirty = await this.git.run(spec, dir, ["status", "--porcelain", "--untracked-files=normal"]);
			if (dirty.stdout.trim()) throw new RpcError("checkout_dirty", `Commit or discard the changes in repos/${basename(dir)} first: they would stay behind in the repository's own checkout.`);
			const current = (await this.status(spec, dir)).branch;
			if (current !== branch) {
				const head = (await this.git.run(spec, dir, ["rev-parse", "HEAD"])).stdout.trim();
				const existing = await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`], { allowFail: true });
				// A branch of that name with other work on it is not written over.
				if (existing.code === 0 && (await this.git.run(spec, dir, ["merge-base", "--is-ancestor", existing.stdout.trim(), head], { allowFail: true })).code !== 0) {
					throw new RpcError("branch_exists", `The branch ${branch} exists already with other commits: rename or delete it first.`);
				}
				await this.git.run(spec, dir, ["branch", "-f", "--no-track", branch, head]);
			}
			const remote = await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", `refs/remotes/origin/${workspaceBranch}`], { allowFail: true });
			const local = remote.code === 0 ? null : await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", `refs/heads/${workspaceBranch}`], { allowFail: true });
			if (remote.code !== 0 && local?.code !== 0) throw new RpcError("unknown_branch", `The repository has no branch called ${workspaceBranch}.`);
			await this.git.run(spec, dir, remote.code === 0 ? ["checkout", "-q", "-f", "-B", workspaceBranch, `origin/${workspaceBranch}`] : ["checkout", "-q", "-f", workspaceBranch], { timeoutMs: CHECKOUT_TIMEOUT_MS });
			rmSync(join(dir, ".git", DIRECT_MARK), { force: true });
			await this.lockPrimary(spec, dir, true);
		});
	}

	/**
	 * Git LFS files of a primary clone: when the checked-out tree uses LFS (`filter=lfs` in a `.gitattributes`) they are
	 * downloaded with `git lfs pull`. Null when there is nothing to say; otherwise the plain-language warning for the
	 * repository: git-lfs is missing where git runs, or the download failed. The clone itself stays usable either way.
	 */
	async pullLfs(spec: BoxSpec, dir: string, options: Pick<GitOptions, "auth" | "onStderr">): Promise<string | null> {
		const uses = await this.git.run(spec, dir, ["grep", "-q", "-I", "filter=lfs", "HEAD", "--", ".gitattributes", ":(glob)**/.gitattributes"], { allowFail: true });
		if (uses.code !== 0) return null;
		const lfs = await this.git.run(spec, dir, ["lfs", "version"], { allowFail: true });
		if (lfs.code !== 0) return LFS_MISSING;
		// Hooks off (core.hooksPath) and the filters set for this clone only: the box image's git has no global ones.
		await this.git.run(spec, dir, ["lfs", "install", "--local", "--skip-repo"], { allowFail: true });
		const pull = await this.git.run(spec, dir, ["lfs", "pull"], { ...options, allowFail: true, timeoutMs: 30 * 60_000 });
		if (pull.code !== 0 || pull.timedOut) return lfsWarning(pull);
		return null;
	}

	/**
	 * The Git LFS files of a worktree that was checked out with them left as pointers (`CHECKOUT`): `git lfs pull` with
	 * the repository's credentials. Objects the primary clone has already (the shared `.git/lfs/objects`) are not
	 * downloaded again. Null when there is nothing to say (no LFS, or every file came in); otherwise the warning. The
	 * worktree is usable either way, with pointer files where the download failed.
	 */
	async checkoutLfs(spec: BoxSpec, dir: string, options: Pick<GitOptions, "auth" | "onStderr"> = {}): Promise<string | null> {
		const uses = await this.git.run(spec, dir, ["grep", "-q", "-I", "filter=lfs", "HEAD", "--", ".gitattributes", ":(glob)**/.gitattributes"], { allowFail: true });
		if (uses.code !== 0) return null;
		const lfs = await this.git.run(spec, dir, ["lfs", "version"], { allowFail: true });
		if (lfs.code !== 0) return LFS_MISSING;
		const pull = await this.git.run(spec, dir, ["lfs", "pull"], { ...options, allowFail: true, timeoutMs: CHECKOUT_TIMEOUT_MS });
		if (pull.code !== 0 || pull.timedOut) return lfsWarning(pull);
		return null;
	}

	ensurePrimary(spec: BoxSpec, dir: string, url: string, options: Pick<GitOptions, "auth"> & { branch?: string; onProgress?: (p: CloneProgress) => void }): Promise<{ defaultBranch: string; head: string | null; warning: string | null }> {
		const onStderr = options.onProgress ? throttleProgress(options.onProgress) : undefined;
		return withLock(dir, async () => {
			if (existsSync(join(dir, ".git"))) await this.lockPrimary(spec, dir, false);
			if (!existsSync(join(dir, ".git"))) {
				mkdirSync(join(dir, ".."), { recursive: true });
				// --progress: git prints how far it is (on stderr) even when that is not a terminal; -q would hide it.
				await this.git.run(spec, join(dir, ".."), ["clone", "--progress", "--", url, dir], { auth: options.auth, onStderr, timeoutMs: 15 * 60_000 });
				await this.git.run(spec, dir, ["config", "core.hooksPath", "/dev/null"]);
			} else {
				await this.git.run(spec, dir, ["remote", "set-url", "origin", url]);
				await this.git.run(spec, dir, fetchArgs({ auth: options.auth ? { ...options.auth, url } : undefined }, url), { ...options, timeoutMs: 15 * 60_000 });
			}
			const symbolic = await this.git.run(spec, dir, ["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"], { allowFail: true });
			const defaultBranch = symbolic.code === 0 ? symbolic.stdout.trim().replace(/^origin\//, "") : ((await this.status(spec, dir)).branch ?? "main");
			// A project works in this checkout (direct mode): the fetch is all; a `checkout -f` would throw its work away.
			if (this.directHolder(dir)) return { defaultBranch, head: await this.head(spec, dir), warning: null };
			// Keep the reference checkout at the remote's tip, on the branch this workspace reads it at; nobody edits it.
			const wanted = options.branch && (await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", `refs/remotes/origin/${assertBranch(options.branch)}`], { allowFail: true })).code === 0 ? options.branch : defaultBranch;
			await this.git.run(spec, dir, ["checkout", "-q", "-f", "-B", wanted, `origin/${wanted}`], { allowFail: true });
			const warning = await this.pullLfs(spec, dir, { auth: options.auth, onStderr });
			await this.lockPrimary(spec, dir, true);
			return { defaultBranch, head: await this.head(spec, dir), warning };
		});
	}

	/** Makes (or keeps) the worktree, then brings in its Git LFS files (`checkoutLfs`): the warning when that failed, else null. */
	addWorktree(spec: BoxSpec, primary: string, target: string, branch: string, base: string, options: Pick<GitOptions, "auth"> = {}): Promise<string | null> {
		return withLock(primary, async () => {
			assertBranch(branch);
			await this.recoverStrayWorktree(spec, primary, target);
			await this.git.run(spec, primary, ["worktree", "prune"]);
			if (existsSync(join(target, ".git"))) {
				await this.git.run(spec, target, ["config", "core.hooksPath", "/dev/null"], { allowFail: true });
				return null;
			}
			// --no-track: the new branch must not count origin/<default> as its upstream, or "pushed" would look true before any push.
			const exists = await this.git.run(spec, primary, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`], { allowFail: true });
			// The local branch may have been deleted with a finished container while its work lives on the remote: pick it up from there.
			const remote = exists.code === 0 ? null : await this.git.run(spec, primary, ["rev-parse", "--verify", "-q", `refs/remotes/origin/${branch}`], { allowFail: true });
			if (exists.code !== 0 && remote?.code !== 0 && !(await this.resolves(spec, primary, base))) {
				// A repository without a commit yet: the branch starts unborn, and its first commit is the repository's first.
				await this.git.run(spec, primary, [...LFS_DEFERRED, "worktree", "add", "-q", "--detach", target, await this.emptyCommit(spec, primary)], CHECKOUT);
				await this.git.run(spec, target, [...LFS_DEFERRED, "switch", "-q", "--orphan", branch], CHECKOUT);
			} else {
				const args =
					exists.code === 0
						? ["worktree", "add", "-q", target, branch]
						: remote?.code === 0
							? ["worktree", "add", "-q", "--track", "-b", branch, target, `origin/${branch}`]
							: ["worktree", "add", "-q", "--no-track", "-b", branch, target, base];
				await this.git.run(spec, primary, [...LFS_DEFERRED, ...args], CHECKOUT);
			}
			await this.git.run(spec, target, ["config", "core.hooksPath", "/dev/null"], { allowFail: true });
			return this.checkoutLfs(spec, target, options);
		});
	}

	private async resolves(spec: BoxSpec, dir: string, rev: string): Promise<boolean> {
		return (await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", `${rev}^{commit}`], { allowFail: true })).code === 0;
	}

	/**
	 * A commit of the empty tree, on no branch: what `git worktree add` (before git 2.42's `--orphan`) needs to make a
	 * checkout of a repository that has no commit yet. Nothing points at it, so it never reaches a branch or a push.
	 */
	private async emptyCommit(spec: BoxSpec, dir: string): Promise<string> {
		const tree = (await this.git.run(spec, dir, ["hash-object", "-w", "-t", "tree", "/dev/null"])).stdout.trim();
		const res = await this.git.run(spec, dir, ["commit-tree", tree, "-m", "Empty repository"], { author: YARD_AUTHOR });
		return res.stdout.trim();
	}

	/** True when HEAD is the commit `emptyCommit` makes: a checkout of a repository that had no commit. */
	private async onEmptyCommit(spec: BoxSpec, dir: string): Promise<boolean> {
		const res = await this.git.run(spec, dir, ["log", "-1", "--format=%P %T", "HEAD"], { allowFail: true });
		return res.code === 0 && res.stdout.trim() === EMPTY_TREE;
	}

	/**
	 * Renames the branch a worktree is on (`git branch -m`), only while nothing of it is on the remote: a pushed
	 * branch (an upstream, or `origin/<from>`) keeps its name, and so does one when `to` is taken.
	 */
	renameBranch(spec: BoxSpec, primary: string, target: string, from: string, to: string): Promise<{ renamed: boolean; reason?: string }> {
		return withLock(primary, async () => {
			assertBranch(from);
			assertBranch(to);
			if (from === to) return { renamed: false, reason: "unchanged" };
			if ((await this.status(spec, target)).branch !== from) return { renamed: false, reason: "not_on_branch" };
			const has = async (ref: string) => (await this.git.run(spec, primary, ["rev-parse", "--verify", "-q", ref], { allowFail: true })).code === 0;
			const upstream = await this.git.run(spec, primary, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", `${from}@{upstream}`], { allowFail: true });
			if (upstream.code === 0 && upstream.stdout.trim()) return { renamed: false, reason: "pushed" };
			if (await has(`refs/remotes/origin/${from}`)) return { renamed: false, reason: "pushed" };
			if ((await has(`refs/heads/${to}`)) || (await has(`refs/remotes/origin/${to}`))) return { renamed: false, reason: "exists" };
			await this.git.run(spec, primary, ["branch", "-m", from, to]);
			return { renamed: true };
		});
	}

	/** A read-only checkout: detached at the default branch, so nothing can be committed to a branch from it. Returns `checkoutLfs`'s warning. */
	addDetachedWorktree(spec: BoxSpec, primary: string, target: string, base: string, options: Pick<GitOptions, "auth"> = {}): Promise<string | null> {
		return withLock(primary, async () => {
			await this.recoverStrayWorktree(spec, primary, target);
			await this.git.run(spec, primary, ["worktree", "prune"]);
			if (existsSync(join(target, ".git"))) return null;
			const at = (await this.resolves(spec, primary, base)) ? base : await this.emptyCommit(spec, primary);
			await this.git.run(spec, primary, [...LFS_DEFERRED, "worktree", "add", "-q", "--detach", target, at], CHECKOUT);
			return this.checkoutLfs(spec, target, options);
		});
	}

	/** Puts a read-only (detached) checkout on its own branch, keeping whatever is in it. A checkout already on a branch is left alone. */
	promoteWorktree(spec: BoxSpec, primary: string, target: string, branch: string): Promise<void> {
		return withLock(primary, async () => {
			assertBranch(branch);
			if ((await this.status(spec, target)).branch) return;
			const exists = await this.git.run(spec, primary, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`], { allowFail: true });
			// A checkout of a repository that had no commit gets an unborn branch: the placeholder commit stays out of it.
			const args = exists.code === 0 ? ["switch", "-q", branch] : (await this.onEmptyCommit(spec, target)) ? ["switch", "-q", "--orphan", branch] : ["switch", "-q", "--no-track", "-c", branch];
			// A switch keeps the files that are the same on both sides: LFS files that change come in through their filter.
			await this.git.run(spec, target, args, { timeoutMs: CHECKOUT_TIMEOUT_MS });
			await this.git.run(spec, target, ["config", "core.hooksPath", "/dev/null"], { allowFail: true });
		});
	}

	/** The checkouts of a clone other than the clone itself, with the branch each is on (null when detached), as git records them. */
	async listWorktrees(spec: BoxSpec, primary: string): Promise<{ path: string; branch: string | null }[]> {
		const res = await this.git.run(spec, primary, ["worktree", "list", "--porcelain"], { allowFail: true });
		const out: { path: string; branch: string | null }[] = [];
		for (const block of res.stdout.split("\n\n").slice(1)) {
			const path = block.match(/^worktree (.+)$/m)?.[1];
			if (!path || /^prunable/m.test(block)) continue;
			out.push({ path, branch: block.match(/^branch refs\/heads\/(.+)$/m)?.[1] ?? null });
		}
		return out;
	}

	/** Moves a checkout to where Yard keeps it; git updates its own records. */
	moveWorktree(spec: BoxSpec, primary: string, from: string, to: string): Promise<void> {
		return withLock(primary, async () => {
			await this.git.run(spec, primary, ["worktree", "move", from, to]);
		});
	}

	removeWorktree(spec: BoxSpec, primary: string, target: string, options: { deleteBranch?: string } = {}): Promise<void> {
		return withLock(primary, async () => {
			await this.git.run(spec, primary, ["worktree", "remove", "--force", target], { allowFail: true });
			await this.git.run(spec, primary, ["worktree", "prune"], { allowFail: true });
			if (options.deleteBranch) await this.git.run(spec, primary, ["branch", "-D", assertBranch(options.deleteBranch)], { allowFail: true });
		});
	}

	/**
	 * Pushes a branch to `url`, the repository's URL as the API knows it, never to `origin`: the box can rewrite
	 * `origin` (or its `pushurl`) in the repository's config. What `-u origin` used to do is done by hand: the branch
	 * tracks `origin/<branch>`, and that ref is moved to what was pushed.
	 */
	async push(spec: BoxSpec, dir: string, auth: NonNullable<GitOptions["auth"]>, url: string, branch?: string): Promise<string> {
		const current = branch ?? (await this.status(spec, dir)).branch;
		if (!current) throw new RpcError("detached_head", "This checkout is not on a branch.");
		assertBranch(current);
		const sha = (await this.git.run(spec, dir, ["rev-parse", "--verify", "-q", `refs/heads/${current}`])).stdout.trim();
		await this.git.run(spec, dir, ["push", "-q", "--", url, `${sha}:refs/heads/${current}`], { auth, timeoutMs: 10 * 60_000 });
		await this.git.run(spec, dir, ["update-ref", `refs/remotes/origin/${current}`, sha]);
		await this.git.run(spec, dir, ["config", `branch.${current}.remote`, "origin"]);
		await this.git.run(spec, dir, ["config", `branch.${current}.merge`, `refs/heads/${current}`]);
		return current;
	}

	/** One bundle file holding every ref, for backup to the bucket. */
	async bundle(spec: BoxSpec, dir: string, outFile: string): Promise<boolean> {
		const res = await this.git.run(spec, dir, ["bundle", "create", "-q", outFile, "--all"], { allowFail: true, timeoutMs: 10 * 60_000 });
		return res.code === 0;
	}
}

function assertBranchOrSha(value: string): string {
	return SHA.test(value) ? value : assertBranch(value);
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
