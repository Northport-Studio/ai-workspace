/**
 * `yard runner layout status|rollback|prune-backups`: the project homes moved to layout v2, the way back from their
 * backups, and (after the soak, DM44) the removal of the backups no project needs any more.
 */
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config.ts";
import { otherInstance } from "../instance-lock.ts";
import { readJournal } from "../migrate/index.ts";
import { incrementalDirs, LAYOUT_V2_BACKUP, layoutBackupDir, projectLayoutStatus, rollbackProjectLayout } from "../migrate/layout-v2.ts";
import { orgNamespace, validOrgId } from "../orgs.ts";
import { recordSyncMoves } from "../sync/engine.ts";
import { fail, say } from "./runner-shared.ts";
import { arg, has } from "./util.ts";

const USAGE =
	"usage: yard runner layout status [<workspace-id>] [--org <id>] | yard runner layout rollback <workspace-id> [--org <id>] | yard runner layout prune-backups [--confirm] [--org <id>]";
const WORKSPACE_ID = /^ws_[0-9a-z]{6,40}$/;
/** A backup is kept at least this long after its move finished (the soak of DM44). */
export const BACKUP_KEEP_DAYS = 30;

export function layoutCommand(): number {
	const config = loadConfig();
	const org = arg("org");
	if (org !== undefined && !validOrgId(org)) {
		fail(`not an organization id: ${org}`);
		return 1;
	}
	const orgDir = org ? orgNamespace(config.dataDir, org).dir : (config.orgDir ?? config.dataDir);
	const [sub, workspaceId] = [process.argv[3], process.argv[4]?.startsWith("--") ? undefined : process.argv[4]];
	if (workspaceId !== undefined && !WORKSPACE_ID.test(workspaceId)) {
		fail(`not a workspace id: ${workspaceId}`);
		return 1;
	}
	if (sub === "status") return status(orgDir, workspaceId);
	if ((sub === "rollback" && workspaceId) || sub === "prune-backups") {
		const running = otherInstance(config.dataDir);
		if (running !== null) {
			fail(`Yard is running on this data directory (pid ${running}). Stop it first.`);
			return 1;
		}
		if (sub === "prune-backups") return prune(orgDir, has("confirm"));
		return rollback(orgDir, workspaceId!);
	}
	fail(USAGE);
	return 1;
}

function status(orgDir: string, only: string | undefined): number {
	const ids = only ? [only] : backedUp(orgDir);
	if (!ids.length) say("No project home has been moved to layout v2 here.");
	for (const id of ids) {
		const backupDir = layoutBackupDir(orgDir, id);
		const journal = readJournal(backupDir);
		if (!journal) {
			say(`${id}: no layout v2 migration`);
			continue;
		}
		const { done, state } = projectLayoutStatus({ home: journal.root, backupDir });
		say(`${id}: ${done ? "layout v2" : "layout v1"} (${state}), ${journal.applied.length} moves, home ${journal.root}, backup ${backupDir}`);
	}
	return 0;
}

const backedUp = (orgDir: string) => {
	const root = join(orgDir, LAYOUT_V2_BACKUP);
	return existsSync(root) ? readdirSync(root).filter((name) => WORKSPACE_ID.test(name)) : [];
};

/** Puts one project home back to layout v1 from its backup, and queues the reverse moves for the bucket sync. */
export function rollbackLayout(orgDir: string, workspaceId: string): { home: string; reversed: number; restored: number; backupDir: string } {
	const backupDir = layoutBackupDir(orgDir, workspaceId);
	const journal = readJournal(backupDir);
	if (!journal) throw new Error(`no layout v2 backup for ${workspaceId} in ${backupDir}`);
	const result = rollbackProjectLayout({ home: journal.root, backupDir });
	// The backup in the bucket follows the files back on the next sync.
	const back = result.journal.applied.map(({ from, to }) => ({ from: to, to: from })).reverse();
	if (back.length) recordSyncMoves(join(orgDir, "state"), workspaceId, back);
	return { home: journal.root, reversed: result.reversed, restored: result.restored.length, backupDir };
}

function rollback(orgDir: string, workspaceId: string): number {
	try {
		const r = rollbackLayout(orgDir, workspaceId);
		say(`Restored ${r.home} to layout v1: ${r.reversed} moves reversed, ${r.restored} paths restored from ${r.backupDir}.`);
		say("Tell Yard too: once this computer is back online, an instance admin rolls the org back (POST /v1/admin/migrations/orgs/<org>/rollback), which records the rollback and restarts the soak.");
		return 0;
	} catch (error) {
		fail(error instanceof Error ? error.message : String(error));
		return 1;
	}
}

export interface PruneDecision {
	id: string;
	/** The backup directories that go: the first run's and its incremental runs'. Empty when it is kept. */
	remove: string[];
	/** Why it is kept, or null when it goes. */
	keep: string | null;
}

/**
 * Which layout v2 backups may go: only those of a home still on layout v2 whose move finished at least
 * `BACKUP_KEEP_DAYS` ago. A backup of a home rolled back, mid-move, or without a journal is always kept.
 */
export function planPrune(orgDir: string, now = new Date()): PruneDecision[] {
	return backedUp(orgDir).map((id): PruneDecision => {
		const backupDir = layoutBackupDir(orgDir, id);
		const journal = readJournal(backupDir);
		const kept = (keep: string): PruneDecision => ({ id, remove: [], keep });
		if (!journal) return kept("no journal");
		const { done, state } = projectLayoutStatus({ home: journal.root, backupDir });
		if (!done) return kept(`not on layout v2 (${state ?? "no state"})`);
		const finished = Date.parse(journal.finishedAt ?? journal.startedAt);
		const dirs = [backupDir, ...incrementalDirs(backupDir)];
		// The newest run counts: an incremental run moved files more recently than the first one.
		const last = Math.max(finished, ...dirs.slice(1).map((d) => Date.parse(readJournal(d)?.finishedAt ?? readJournal(d)?.startedAt ?? "") || 0));
		const days = (now.getTime() - last) / 86_400_000;
		if (!(days >= BACKUP_KEEP_DAYS)) return kept(`moved ${Math.floor(days)} days ago (kept ${BACKUP_KEEP_DAYS})`);
		return { id, remove: dirs, keep: null };
	});
}

/** Removes the backups `planPrune` lets go. Without `confirm` it only says what it would remove. */
export function pruneLayoutBackups(orgDir: string, confirm: boolean, now = new Date()): PruneDecision[] {
	const plan = planPrune(orgDir, now);
	if (confirm) for (const d of plan) for (const dir of d.remove) rmSync(dir, { recursive: true, force: true });
	return plan;
}

function prune(orgDir: string, confirm: boolean): number {
	const plan = pruneLayoutBackups(orgDir, confirm);
	if (!plan.length) say("No layout v2 backup here.");
	for (const d of plan) say(d.keep ? `${d.id}: kept, ${d.keep}` : `${d.id}: ${confirm ? "removed" : "would remove"} ${d.remove.join(", ")}`);
	if (!confirm && plan.some((d) => !d.keep)) say("Nothing was removed. Run again with --confirm once the soak gate allows the layout-backups cleanup.");
	return 0;
}
