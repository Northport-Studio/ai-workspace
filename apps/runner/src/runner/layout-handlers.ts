import { dirname, join } from "node:path";
import { mainWorktreeSlug } from "@yard/shared";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import { paths } from "../config.ts";
import { isValidRepoSlug, itemBundles, layoutVersion, repoDir, WORKTREES_DIR } from "../fs/layout.ts";
import { safeList } from "../fs/safe.ts";
import { YARD_AUTHOR } from "../git/ops-util.ts";
import { log } from "../log.ts";
import { entryKind } from "../migrate/backup.ts";
import { interruptedLayoutRun, layoutBackupDir, migrateProjectLayout, projectLayoutStatus, recoverLayout, rollbackProjectLayout } from "../migrate/layout-v2.ts";
import { MigrationError } from "../migrate/index.ts";
import { rehearseProjectLayout } from "../migrate/rehearse.ts";
import { RpcError } from "../rpc.ts";
import type { Runner } from "../runner.ts";

/** Where this runner keeps a workspace's layout backups: its org directory, beside `state/` (as `yard runner layout` reads them). */
const backupDirOf = (runner: Runner, workspaceId: string) => layoutBackupDir(dirname(paths(runner.config).state), workspaceId);

/**
 * `layout.*`: moves a project home to layout v2 (docs as bundles, the canvas as `main.ycanvas`, containers as item
 * bundles), reports how far it got, and puts it back. While it runs the workspace is frozen: agents stop, boxes go and
 * open canvases are written out, so nothing writes into a path that is moving. The moves are recorded for the bucket
 * sync, which copies them server-side instead of uploading again.
 */
export function registerLayoutHandlers(this: Runner): void {
	const r = this.registry;
	r.method("layout.migrate", async (p) => {
		await recovered(p.workspaceId);
		const account = this.account(p.workspaceId);
		const items = p.items.map(({ slug, key, n, title }) => ({ slug, key, n, title }));
		if (p.rehearse) {
			// On a copy in the runner's scratch, never in the home: nothing needs freezing.
			const scratch = join(dirname(paths(this.config).state), "layout-rehearsal", `${p.workspaceId}-${process.pid}-${Date.now()}`);
			const rehearsal = rehearseProjectLayout({ home: account.home, scratch, workspaceId: p.workspaceId, items });
			log.info("layout_rehearsed", { workspaceId: p.workspaceId, ok: rehearsal.ok, entries: rehearsal.entries, moved: rehearsal.moved, missing: rehearsal.missing.length, skipped: rehearsal.skipped });
			return { migrated: false, resumed: false, moved: 0, version: layoutVersion(account.home), bundles: itemBundles(account.home), rehearsal };
		}
		const result = await runFrozen(this, account, () =>
			migrateProjectLayout({
				home: account.home,
				backupDir: backupDirOf(this, p.workspaceId),
				workspaceId: p.workspaceId,
				items,
				chown: (abs) => this.accounts.chownTree(abs, account),
			}),
		);
		// A run that moved files (a fresh one, or one finishing an interrupted run) records them; a home already on v2 has nothing new.
		const moves = Object.entries(result.moved).map(([from, to]) => ({ from, to }));
		if (result.migrated && moves.length) this.sync.recordMoves(p.workspaceId, moves);
		// DM26: one home commit for the whole move, so git sees renames and every doc keeps its history.
		const homeCommit = result.migrated && moves.length ? await commitLayoutMove(this, account).catch((err) => (log.warn("layout_commit_failed", { workspaceId: p.workspaceId, error: String(err) }), null)) : null;
		this.sync.schedule(account);
		// DM22: git's records of the moved worktrees name their old places until repaired, in the box as the user.
		const repaired = await repairWorktrees(this, account);
		log.info("layout_migrated", { workspaceId: p.workspaceId, migrated: result.migrated, resumed: result.resumed, incremental: result.incremental, moves: moves.length, homeCommit, ...repaired });
		return { migrated: result.migrated, resumed: result.resumed, moved: moves.length, version: layoutVersion(account.home), bundles: itemBundles(account.home), incremental: result.incremental, worktrees: repaired };
	});
	r.method("layout.status", async (p) => {
		await recovered(p.workspaceId);
		const account = this.account(p.workspaceId);
		const { state, journal } = projectLayoutStatus({ home: account.home, backupDir: backupDirOf(this, p.workspaceId) });
		return { version: layoutVersion(account.home), state, moves: journal?.applied.length ?? 0 };
	});
	r.method("layout.rollback", async (p) => {
		await recovered(p.workspaceId);
		const account = this.account(p.workspaceId);
		const result = await runFrozen(this, account, () =>
			rollbackProjectLayout({ home: account.home, backupDir: backupDirOf(this, p.workspaceId), chown: (abs) => this.accounts.chownTree(abs, account) }),
		);
		const back = result.journal.applied.map(({ from, to }) => ({ from: to, to: from })).reverse();
		if (back.length) this.sync.recordMoves(p.workspaceId, back);
		this.sync.schedule(account);
		return { reversed: result.reversed, restored: result.restored.length };
	});
}

/**
 * On start, for each workspace: a layout move cut off by a crash or a kill is finished (or, when it cannot be, undone)
 * before the workspace is used, frozen like a move. The moves it made are recorded for the bucket sync, as a move's.
 * The API's next pass makes the rows follow (`resumeInterruptedMoves`, `lib/layout-v2.ts`).
 */
export function recoverLayoutOnStart(runner: Runner, account: WorkspaceAccount): Promise<void> {
	const backupDir = backupDirOf(runner, account.workspaceId);
	if (!interruptedLayoutRun({ home: account.home, backupDir })) return Promise.resolve();
	const run = recover(runner, account, backupDir).finally(() => recovering.delete(account.workspaceId));
	recovering.set(account.workspaceId, run);
	return run;
}

/** Recoveries under way, by workspace: the `layout.*` methods wait for one before they look at the home. */
const recovering = new Map<string, Promise<void>>();
const recovered = (workspaceId: string) => recovering.get(workspaceId)?.catch(() => {});

async function recover(runner: Runner, account: WorkspaceAccount, backupDir: string): Promise<void> {
	const r = await runFrozen(runner, account, () => recoverLayout({ home: account.home, backupDir, workspaceId: account.workspaceId, chown: (abs) => runner.accounts.chownTree(abs, account) }));
	if (r.outcome === "finished") {
		const moves = Object.entries(r.result.moved).map(([from, to]) => ({ from, to }));
		if (r.result.migrated && moves.length) runner.sync.recordMoves(account.workspaceId, moves);
		if (r.result.migrated && moves.length) await commitLayoutMove(runner, account).catch((err) => log.warn("layout_commit_failed", { workspaceId: account.workspaceId, error: String(err) }));
		await repairWorktrees(runner, account).catch(() => {});
	}
	runner.sync.schedule(account);
	log.info("layout_recovered", { workspaceId: account.workspaceId, outcome: r.outcome, ...(r.outcome === "rolled-back" ? { error: r.error, reversed: r.reversed } : {}) });
}

/** The message of the home commit that records a layout v2 move. */
export const LAYOUT_COMMIT = "Move to layout v2";

/**
 * DM26: commits the moved home in one commit, so `git log --follow` walks each doc from its v2 path back to its old
 * one, and announces the new head so history sync and push go on. A home without a history repo has nothing to keep.
 * Returns the new head, or null when nothing was committed.
 */
export async function commitLayoutMove(runner: Pick<Runner, "boxes" | "commitHistory" | "committed">, account: WorkspaceAccount): Promise<string | null> {
	if (entryKind(account.home, ".git") !== "dir") return null;
	const spec = await runner.boxes.ensure(runner.boxes.spec(account, null));
	const sha = await runner.commitHistory(spec, account.home, LAYOUT_COMMIT, YARD_AUTHOR);
	if (sha) runner.committed(account, { workspaceId: account.workspaceId, scope: "workspace" }, sha);
	return sha;
}

/**
 * `git worktree repair` for every worktree at the v2 place (`.yard/worktrees/KEY-n--<repo>`), grouped by the clone it
 * belongs to. Idempotent, so it runs after every `layout.migrate` (a run cut off between the moves and the repair is
 * repaired by the next one). Direct-mode links are left alone: they are the clone itself.
 */
export async function repairWorktrees(runner: Runner, account: WorkspaceAccount): Promise<{ repaired: number; failed: number }> {
	if (layoutVersion(account.home) !== 2 || entryKind(account.home, WORKTREES_DIR) !== "dir") return { repaired: 0, failed: 0 };
	const byPrimary = new Map<string, string[]>();
	for (const name of safeList(account.home, WORKTREES_DIR)) {
		const at = name.indexOf("--");
		const repo = at > 0 ? name.slice(at + 2) : "";
		if (!isValidRepoSlug(repo) || entryKind(account.home, `${WORKTREES_DIR}/${name}`) !== "dir") continue;
		const primary = repoDir(account, mainWorktreeSlug(repo));
		byPrimary.set(primary, [...(byPrimary.get(primary) ?? []), join(account.home, WORKTREES_DIR, name)]);
	}
	if (!byPrimary.size) return { repaired: 0, failed: 0 };
	const spec = await runner.boxes.ensure(runner.boxes.spec(account, null));
	let repaired = 0;
	let failed = 0;
	for (const [primary, trees] of byPrimary) {
		const ok = await runner.gitOps.repairWorktrees(spec, primary, trees.map((t) => runner.driver.boxPath(spec, t))).catch(() => false);
		if (ok) repaired += trees.length;
		else {
			failed += trees.length;
			log.warn("worktree_repair_failed", { workspaceId: account.workspaceId, repo: primary.slice(primary.lastIndexOf("/") + 1), worktrees: trees.length });
		}
	}
	return { repaired, failed };
}

/** Runs a layout step with the workspace frozen (left frozen if a move had frozen it already); its failures come back as RPC errors. */
export async function runFrozen<T>(runner: Runner, account: WorkspaceAccount, fn: () => T): Promise<T> {
	const id = account.workspaceId;
	const already = runner.frozen.has(id);
	runner.frozen.add(id);
	try {
		await runner.removeBoxes(id);
		await runner.docs.closeWorkspace(id);
		return fn();
	} catch (error) {
		if (error instanceof MigrationError) throw new RpcError("layout_migration_failed", error.message);
		throw error;
	} finally {
		if (!already) runner.frozen.delete(id);
	}
}
