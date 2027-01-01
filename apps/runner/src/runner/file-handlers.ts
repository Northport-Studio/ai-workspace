import { existsSync, lstatSync } from "node:fs";
import { dirname } from "node:path";
import type { TestRun } from "@yard/shared/contract";
import type { ConflictActor, ConflictRecord, GitAuthor, RootRef } from "@yard/shared/protocol";
import { runInBox } from "../box/driver.ts";
import { forgetOrigin, originOf, recordOrigin, updateOriginBase } from "../conflicts/bases.ts";
import { decide, digest } from "../conflicts/reconcile.ts";
import { assertChildOfRoot, assertEntryUnderRoot } from "../fs/jail.ts";
import { safeRead, safeWriteStream } from "../fs/safe.ts";
import { ARCHIVED_DIR, archivedSheetPath, layoutVersion, resolveRoot, RUNTIME_DIR, sheetPath, USER_HOME_DIR } from "../fs/layout.ts";
import { readFileStream, writeFileStream } from "../fs/stream.ts";
import { ensureDir, listDir, listFiles, movePath, readFile, removePath, statPath, transferPath, writeFile } from "../fs/ops.ts";
import { isRepoPath } from "../git/blobs.ts";
import { assertBranch, YARD_AUTHOR } from "../git/ops.ts";
import { RpcError } from "../rpc.ts";
import type { Runner } from "../runner.ts";
import { runAtCommit, runSuite } from "../tests/run.ts";

/** Files, conflicts, git, test runs and the canvas documents of a workspace or project. */
export function registerFileHandlers(this: Runner): void {
	const r = this.registry;
	r.method("fs.list", (p) => listDir(this.located(p.root).root, p.path, { recursive: p.recursive, includeHidden: p.includeHidden }));
	r.method("fs.stat", (p) => {
		const entry = statPath(this.located(p.root).root, p.path);
		return { exists: !!entry, entry };
	});
	r.method("fs.read", (p) => readFile(this.located(p.root).root, p.path, p.maxBytes, p.encoding === "base64"));
	r.method("fs.write", async (p) => {
		const { account, root } = this.located(p.root);
		const writerKey = `${p.root.workspaceId}:${p.root.scope}:${p.root.container ?? ""}:${p.root.repo ?? ""}:${p.path}`;
		// Only recent saves matter; the oldest are let go.
		if (this.lastWriters.size > 5000) for (const key of [...this.lastWriters.keys()].slice(0, 1000)) this.lastWriters.delete(key);
		// Written from a known starting point (an editor that loaded the file): merged with whatever changed it since.
		if (p.base !== undefined && p.encoding === "utf8") {
			const incoming = Buffer.from(p.content, "utf8");
			const current = safeRead(root, p.path, 64 * 1024 * 1024);
			const outcome = decide(p.path, Buffer.from(p.base, "utf8"), current, incoming);
			if (outcome.action === "keep") return { size: current?.length ?? 0, merged: 0 };
			if (outcome.action === "conflict" && current) {
				const written = this.lastWriters.get(writerKey);
				const container = p.root.scope === "container" ? (p.root.container ?? null) : null;
				const at = p.root.scope === "workspace" || p.root.scope === "container" ? container : null;
				// Conflicts are kept for a workspace's or a project's own files; a worktree's file has git for that.
				if (at !== null || p.root.scope === "workspace") {
					const record = await this.conflicts.create({
						account,
						container: at,
						path: p.path,
						kind: outcome.kind,
						source: "save",
						blockId: this.docs.blockAt({ workspaceId: account.workspaceId, container: at }, p.path),
						// Whoever saved what is there now, if it is still exactly what they saved; else whatever changed it on disk.
						ours: written && written.digest === digest(current) ? written.actor : this.diskActor(account.workspaceId, at),
						theirs: p.actor ?? { kind: "person", name: "Someone" },
						base: p.base,
						oursData: current,
						theirsData: incoming,
						key: `save:${at ?? ""}:${p.path}:${p.actor?.userId ?? ""}`,
					});
					return { size: 0, merged: 0, conflicts: [record] };
				}
			}
			if (outcome.action === "write") {
				const result = writeFile(root, p.path, outcome.data.toString("utf8"), "utf8", this.owner(account));
				if (p.actor) this.lastWriters.set(writerKey, { actor: p.actor, digest: digest(outcome.data) });
				this.changed(account, p.root, [p.path]);
				return { ...result, merged: outcome.merged ? 1 : 0 };
			}
		}
		const result = writeFile(root, p.path, p.content, p.encoding, this.owner(account));
		if (p.actor) this.lastWriters.set(writerKey, { actor: p.actor, digest: digest(Buffer.from(p.content, p.encoding)) });
		this.changed(account, p.root, [p.path]);
		return result;
	});
	r.method("fs.mkdir", (p) => {
		const { account, root } = this.located(p.root);
		ensureDir(root, p.path, this.owner(account));
		return { ok: true as const };
	});
	r.method("fs.move", (p) => {
		const { account, root } = this.located(p.root);
		movePath(root, p.from, p.to, this.owner(account));
		this.changed(account, p.root, [p.from, p.to]);
		return { ok: true as const };
	});
	r.method("fs.transfer", async (p) => {
		if (p.from.workspaceId !== p.to.workspaceId) throw new RpcError("invalid_params", "both ends must be in one workspace");
		const from = this.located(p.from);
		const to = this.located(p.to);
		const back = await transferBack.call(this, p.from, p.fromPath, p.to, p.toDir, p.move, p.actor);
		if (back) return back;
		const result = transferPath(from.root, p.fromPath, to.root, p.toDir, { move: p.move, owner: this.owner(to.account) });
		this.changed(to.account, p.to, [result.path]);
		if (p.move) this.changed(from.account, p.from, [p.fromPath]);
		// A workspace file copied into a project: where it came from and what it was, so bringing it back can merge.
		if (p.from.scope === "workspace" && p.to.scope === "container" && p.to.container && result.files === 1) {
			const data = safeRead(to.root, result.path, 64 * 1024 * 1024);
			if (data) recordOrigin(to.root, result.path, p.fromPath, data, (abs) => this.accounts.chownTree(abs, to.account));
		}
		return result;
	});
	r.method("conflict.list", (p) => ({ conflicts: this.conflicts.list(this.account(p.workspaceId)) }));
	r.method("conflict.read", (p) => this.conflicts.read(this.account(p.workspaceId), p.id));
	r.method("conflict.blob", (p) => this.conflicts.readBlob(this.account(p.workspaceId), p.id, p.side));
	r.method("conflict.resolve", (p) => this.conflicts.resolve(this.account(p.workspaceId), p.id, p.resolution, p.author));

	r.method("fs.remove", (p) => {
		const { account, root } = this.located(p.root);
		removePath(root, p.path);
		this.changed(account, p.root, [p.path]);
		return { ok: true as const };
	});
	r.method("fs.grep", async (p) => {
		const { root, spec } = await this.rooted(p.root);
		// Fixed-string search. The query is a positional argument (never part of the script), and `--` / `-e`
		// keep one that starts with a dash from being read as a flag. ripgrep where there is one (the box
		// image has it); otherwise git's own grep, which is always there, also honours .gitignore, and
		// behaves the same on every platform (plain `grep` does not: BusyBox lacks half the flags).
		// A workspace's or container's own directory is searched as it is on disk, like `git.files` lists it: its
		// history repo excludes everything but the canvas and the spec (`.git/info/exclude`), which would hide
		// every file an agent or a person put next to them. A workspace's clones are roots of their own.
		const own = p.root.scope === "workspace" || p.root.scope === "container";
		const rgOwn = own ? ` --no-ignore-exclude${p.root.scope === "workspace" ? ` -g '!/repos/' -g '!/${ARCHIVED_DIR}/'` : ""}` : "";
		const gitOwn = own ? " --no-exclude-standard" : "";
		const gitSkip = p.root.scope === "workspace" ? ` ':!repos' ':!${ARCHIVED_DIR}'` : "";
		const script =
			`if command -v rg >/dev/null 2>&1; then exec rg --line-number --no-heading --color never --max-columns 300 --fixed-strings --max-count 50${rgOwn} -- "$1" .; ` +
			`else exec git grep --no-color -nIF --untracked${gitOwn} --max-count 50 -e "$1" -- .${gitSkip}; fi`;
		const res = await runInBox(this.driver, spec, ["sh", "-c", script, "sh", p.query], {
			cwd: root,
			timeoutMs: 20_000,
			maxBytes: 2 * 1024 * 1024,
		});
		const matches: { path: string; line: number; text: string }[] = [];
		for (const line of res.stdout.split("\n")) {
			// ripgrep prefixes paths with `./`; git grep does not.
			const m = line.match(/^(?:\.\/)?(.+?):(\d+):(.*)$/);
			if (m) matches.push({ path: m[1]!, line: Number(m[2]), text: m[3]!.slice(0, 300) });
			if (matches.length >= p.maxResults) break;
		}
		return { matches, truncated: res.truncated || matches.length >= p.maxResults };
	});

	r.method("git.status", async (p) => {
		const { root, spec } = await this.rooted(p.root);
		return this.gitOps.status(spec, root, p.base);
	});
	r.method("git.log", async (p) => {
		const { root, spec } = await this.rooted(p.root);
		return { commits: await this.gitOps.log(spec, root, p.limit, p.range, p.path) };
	});
	r.method("git.files", async (p) => {
		// A workspace's or container's own directory is listed as it is on disk: its history repo tracks only the
		// canvas and the spec, so asking git would hide what an agent or a person put next to them. No box is needed
		// for that either. Clones and worktrees are listed by git, which knows what they ignore.
		if (p.root.scope === "workspace" || p.root.scope === "container") {
			const root = resolveRoot(this.account(p.root.workspaceId), p.root);
			return listFiles(root, { skip: [...(layoutVersion(root) === 2 ? [RUNTIME_DIR, ".yard/repos", ".yard/worktrees"] : [".yard/docs", ".yard/snapshot.json", ".yard/conflicts", USER_HOME_DIR]), ".yard/run", ".yard/bases", ...(p.root.scope === "workspace" ? ["repos", ARCHIVED_DIR] : [])] });
		}
		const { root, spec } = await this.rooted(p.root);
		// A repository whose clone has not landed yet has no files, which is no failure: git could not even start in it.
		if (p.root.scope === "repo" && !existsSync(root)) return { files: [], truncated: false };
		return this.gitOps.files(spec, root);
	});
	r.method("git.rebaseFollowUp", async (p) => {
		const { account, root, spec } = await this.rooted(p.root);
		const result = await this.gitOps.rebaseFollowUp(spec, root, { onto: p.onto, upstream: p.upstream, branch: p.branch, author: p.author, auth: { ...p.auth, url: this.remoteUrl(p.url) }, url: this.remoteUrl(p.url) });
		this.gitMoved(account, p.root);
		return result;
	});
	r.method("git.show", async (p) => {
		const { root, spec } = await this.rooted(p.root);
		return this.gitOps.show(spec, root, p.ref, p.path);
	});
	r.method("git.diffFiles", async (p) => {
		const { root, spec } = await this.rooted(p.root);
		return { files: await this.gitOps.diffFiles(spec, root, p.target) };
	});
	r.method("git.diff", async (p) => {
		const { root, spec } = await this.rooted(p.root);
		return this.gitOps.diff(spec, root, p.target, p.path, p.maxLines);
	});
	r.method("git.commit", async (p) => {
		const { account, root, spec } = await this.rooted(p.root);
		// A half-done merge is not committed from the Git tab by accident: it is finished or aborted on purpose.
		const sha = p.root.scope === "worktree" ? await this.gitOps.commitAll(spec, root, p.message, p.author ?? YARD_AUTHOR, { refuseMidOperation: true }) : await this.commitHistory(spec, root, p.message, p.author ?? YARD_AUTHOR);
		if (sha) this.committed(account, p.root, sha);
		return { sha };
	});
	r.method("git.revert", async (p) => {
		const { account, root, spec } = await this.rooted(p.root);
		const sha = await this.gitOps.revert(spec, root, p.sha, p.author);
		this.committed(account, p.root, sha);
		return { sha };
	});
	r.method("git.discard", async (p) => {
		const { account, root, spec } = await this.rooted(p.root);
		await this.gitOps.discard(spec, root, p.paths);
		this.changed(account, p.root, p.paths);
		return { ok: true as const };
	});
	r.method("git.revertHunk", async (p) => {
		if (p.root.scope === "repo") throw new RpcError("read_only", "Reference clones are read-only.");
		const { account, root, spec } = await this.rooted(p.root);
		if (!isRepoPath(p.path)) throw new RpcError("invalid_path", "invalid path");
		// The folders on the way must stay inside the checkout, and the file itself is a file, not a link out of it.
		const entry = assertEntryUnderRoot(root, p.path);
		if (existsSync(entry) && lstatSync(entry).isSymbolicLink()) throw new RpcError("invalid_path", "That path is a symbolic link.");
		await this.gitOps.revertHunk(spec, root, p.path, p.hunk);
		this.changed(account, p.root, [p.path]);
		return { ok: true as const };
	});
	r.method("git.push", async (p) => {
		const { root, spec } = await this.rooted(p.root);
		return { branch: await this.gitOps.push(spec, root, p.auth, this.remoteUrl(p.url), p.branch) };
	});
	r.method("git.fetch", async (p) => {
		const { account, root, spec } = await this.rooted(p.root);
		await this.gitOps.fetch(spec, root, { auth: this.gitAuth(p.auth) });
		this.gitMoved(account, p.root);
		return { ok: true as const };
	});
	r.method("git.pull", async (p) => {
		const { account, root, spec } = await this.rooted(p.root);
		const result = await this.gitOps.pull(spec, root, { auth: this.gitAuth(p.auth) });
		this.gitMoved(account, p.root);
		return result;
	});
	r.method("git.updateFromBase", async (p) => {
		const { account, root, spec } = await this.rooted(p.root);
		const result = await this.gitOps.updateFromBase(spec, root, p.base, p.author, { auth: this.gitAuth(p.auth), keep: p.keep });
		this.gitMoved(account, p.root);
		return result;
	});
	r.method("git.conflictPreview", async (p) => {
		const { root, spec } = await this.rooted(p.root);
		return this.gitOps.conflictPreview(spec, root, p.base);
	});
	r.method("git.finishMerge", async (p) => {
		const { account, root, spec } = await this.rooted(p.root);
		const sha = await this.gitOps.finishMerge(spec, root, p.author);
		this.committed(account, p.root, sha);
		return { sha };
	});
	r.method("git.abort", async (p) => {
		const { account, root, spec } = await this.rooted(p.root);
		const aborted = await this.gitOps.abort(spec, root);
		this.gitMoved(account, p.root);
		return { aborted };
	});

	r.method("tests.run", async (p) => {
		if (p.checkout) {
			// A baseline: the workspace's clone at a commit, in the workspace's box.
			if (p.root.scope !== "repo" || !p.root.repo) throw new RpcError("invalid_root", "A run at a commit names the repository's clone.");
			const { root, spec } = await this.rooted(p.root);
			const told = { origin: p.origin ?? "baseline", repo: p.root.repo, emit: (run: TestRun) => this.api.emit("tests.progress", { workspaceId: spec.workspaceId, container: spec.container, run }) };
			return runAtCommit({ driver: this.driver, git: this.git, gitOps: this.gitOps }, spec, root, p.root.repo, p.checkout, p.setup, p.commands, told);
		}
		if (p.root.scope !== "worktree") throw new RpcError("invalid_root", "A project's run names its worktree.");
		const { root, spec } = await this.rooted(p.root);
		const status = await this.gitOps.status(spec, root);
		const told = { origin: "compare" as const, repo: p.root.repo ?? "", emit: (run: TestRun) => this.api.emit("tests.progress", { workspaceId: spec.workspaceId, container: spec.container, run }) };
		const ran = await runSuite(this.driver, spec, root, p.setup, p.commands, told);
		return { head: status.head, dirty: status.dirty > 0, conflict: false, ...ran };
	});

	r.method("doc.load", (p) => this.docs.state(p));
	r.method("doc.apply", async (p) => {
		await this.docs.apply(p, p.update, p.author);
		return { ok: true as const };
	});
	r.method("doc.adopt", async (p) => {
		await this.docs.adopt(p, p.state);
		return { ok: true as const };
	});
	r.method("history.save", async (p) => ({ sha: await this.docs.save(p, p.message ?? "", p.author) }));
	r.method("history.restore", async (p) => ({ sha: await this.docs.restore(p, p.sha, p.author) }));
	r.method("history.status", (p) => this.docs.status(p));
	r.method("doc.migrateDocs", async (p) => ({ made: await this.docs.migrateDocs(p, p.tabs) }));
	r.method("doc.archive", async (p) => {
		await archiveSheet.call(this, p.workspaceId, p.sheet, p.author);
		return { ok: true as const };
	});
	r.method("history.push", async (p) => {
		const { root, spec } = await this.rooted({ workspaceId: p.workspaceId, scope: p.container ? "container" : "workspace", container: p.container ?? undefined });
		await this.git.run(spec, root, ["push", "-q", this.remoteUrl(p.url), `HEAD:refs/heads/${assertBranch(p.branch)}`], { auth: p.auth, timeoutMs: 5 * 60_000 });
		return { ok: true as const };
	});

	r.method("storage.pull", async (p) => {
		const { account, root } = this.located(p.root);
		const target = assertChildOfRoot(root, p.path);
		const url = new URL(p.url);
		if (url.protocol !== "https:" && url.protocol !== "http:") throw new RpcError("invalid_url", "invalid url");
		const res = await fetch(url);
		if (!res.ok || !res.body) throw new RpcError("download_failed", `download failed with ${res.status}`);
		ensureDir(root, dirnameRel(root, target), this.owner(account));
		// Written beside the target and renamed through the opened parent: never through a planted symlink.
		const size = await safeWriteStream(root, p.path, res.body);
		this.accounts.chownTree(target, account);
		this.changed(account, p.root, [p.path]);
		return { size };
	});
	r.method("sync.now", async (p) => {
		const result = await this.sync.sync(this.account(p.workspaceId));
		return { uploaded: result.uploaded, bytes: result.bytes };
	});

	// Files too large for one frame: downloads and relayed uploads.
	r.stream("fs.readStream", (p, stream) => readFileStream(this.located(p.root).root, p.path, p.maxBytes, stream));
	r.stream("fs.writeStream", (p, stream) => {
		const { account, root } = this.located(p.root);
		const target = assertChildOfRoot(root, p.path);
		ensureDir(root, dirnameRel(root, target), this.owner(account));
		writeFileStream(root, p.path, p.size, stream, () => {
			this.accounts.chownTree(target, account);
			this.changed(account, p.root, [p.path]);
		});
	});
}

/** A deleted sheet: its document is closed and its directory moved under `.yard/archive/sheets/`, then committed. */
async function archiveSheet(this: Runner, workspaceId: string, sheet: string, author: GitAuthor): Promise<void> {
	const account = this.account(workspaceId);
	await this.docs.closeSheet(workspaceId, sheet);
	const from = sheetPath(sheet);
	if (statPath(account.home, from) === null) return;
	// What only the live document needed is not kept: the files are what the history holds.
	for (const rel of [".yard/docs", ".yard/run", ".yard/snapshot.json", ".yard/conflicts"]) removePath(account.home, `${from}/${rel}`);
	const to = archivedSheetPath(sheet);
	if (statPath(account.home, to) !== null) removePath(account.home, to);
	movePath(account.home, from, to, this.owner(account));
	const head = await this.commitHistory(await this.boxFor({ workspaceId, container: null }), account.home, "Delete sheet", author);
	if (head) this.committed(account, { workspaceId, scope: "workspace" }, head);
}

/**
 * A project's file that was copied in from the workspace, copied (or moved) back into the folder it came from:
 * it goes back to its own name, merged with what the workspace did to it meanwhile, instead of landing beside
 * it as a numbered copy. What cannot be merged is kept as a conflict. Null when this is not such a transfer.
 */
async function transferBack(this: Runner, fromRef: RootRef, fromPath: string, toRef: RootRef, toDir: string, move: boolean, actor?: ConflictActor): Promise<{ path: string; files: number; merged: number; conflicts: ConflictRecord[] } | null> {
	if (fromRef.scope !== "container" || !fromRef.container || toRef.scope !== "workspace") return null;
	const slug = fromRef.container;
	const from = this.located(fromRef);
	const to = this.located(toRef);
	const source = fromPath.replace(/^\/+|\/+$/g, "");
	const origin = originOf(from.root, source);
	if (!origin) return null;
	const dir = toDir.replace(/^\/+|\/+$/g, "");
	if (dir !== (origin.path.includes("/") ? origin.path.slice(0, origin.path.lastIndexOf("/")) : "")) return null;
	const incoming = safeRead(from.root, source, 64 * 1024 * 1024);
	if (!incoming) return null;
	const current = safeRead(to.root, origin.path, 64 * 1024 * 1024);
	const outcome = decide(origin.path, origin.base, current, incoming);
	if (outcome.action === "unknown") return null;
	const chown = (abs: string) => this.accounts.chownTree(abs, to.account);
	const conflicts: ConflictRecord[] = [];
	let merged = 0;
	if (outcome.action === "conflict" && current) {
		conflicts.push(
			await this.conflicts.create({
				account: to.account,
				container: null,
				path: origin.path,
				kind: outcome.kind,
				source: "transfer",
				blockId: this.docs.blockAt({ workspaceId: to.account.workspaceId, container: null }, origin.path),
				ours: { kind: "person", name: "The workspace" },
				theirs: actor ?? { kind: "project", name: slug, container: slug },
				base: origin.base,
				oursData: current,
				theirsData: incoming,
				key: `transfer:${slug}:${origin.path}`,
				followUp: { originBase: { container: slug, path: source } },
			}),
		);
	} else {
		if (outcome.action === "write") {
			writeFile(to.root, origin.path, outcome.data.toString("base64"), "base64", this.owner(to.account));
			if (outcome.merged) merged++;
		}
		// The two agree now: what the project changes next is measured from here.
		updateOriginBase(from.root, source, incoming, chown);
	}
	if (move) {
		removePath(from.root, source);
		if (conflicts.length === 0) forgetOrigin(from.root, source, chown);
		this.changed(from.account, fromRef, [source]);
	}
	this.changed(to.account, toRef, [origin.path]);
	return { path: origin.path, files: 1, merged, conflicts };
}

/** The directory of `abs` relative to `root` ("" for the root itself). */
export const dirnameRel = (root: string, abs: string): string => {
	const dir = dirname(abs);
	return dir.length > root.length ? dir.slice(root.length + 1) : "";
};
