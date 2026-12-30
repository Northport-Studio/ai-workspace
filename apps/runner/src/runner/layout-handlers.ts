import { dirname } from "node:path";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import { paths } from "../config.ts";
import { itemBundles, layoutVersion } from "../fs/layout.ts";
import { log } from "../log.ts";
import { layoutBackupDir, migrateProjectLayout, projectLayoutStatus, rollbackProjectLayout } from "../migrate/layout-v2.ts";
import { MigrationError } from "../migrate/index.ts";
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
		const account = this.account(p.workspaceId);
		const result = await runFrozen(this, account, () =>
			migrateProjectLayout({
				home: account.home,
				backupDir: backupDirOf(this, p.workspaceId),
				workspaceId: p.workspaceId,
				items: p.items.map(({ slug, key, n, title }) => ({ slug, key, n, title })),
				chown: (abs) => this.accounts.chownTree(abs, account),
			}),
		);
		// A run that moved files (a fresh one, or one finishing an interrupted run) records them; a home already on v2 has nothing new.
		const moves = Object.entries(result.moved).map(([from, to]) => ({ from, to }));
		if (result.migrated && moves.length) this.sync.recordMoves(p.workspaceId, moves);
		this.sync.schedule(account);
		log.info("layout_migrated", { workspaceId: p.workspaceId, migrated: result.migrated, resumed: result.resumed, moves: moves.length });
		return { migrated: result.migrated, resumed: result.resumed, moved: moves.length, version: layoutVersion(account.home), bundles: itemBundles(account.home) };
	});
	r.method("layout.status", (p) => {
		const account = this.account(p.workspaceId);
		const { state, journal } = projectLayoutStatus({ home: account.home, backupDir: backupDirOf(this, p.workspaceId) });
		return { version: layoutVersion(account.home), state, moves: journal?.applied.length ?? 0 };
	});
	r.method("layout.rollback", async (p) => {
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
