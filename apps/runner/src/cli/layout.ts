/** `yard runner layout status|rollback`: the project homes moved to layout v2, and the way back from their backups. */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config.ts";
import { otherInstance } from "../instance-lock.ts";
import { readJournal } from "../migrate/index.ts";
import { LAYOUT_V2_BACKUP, layoutBackupDir, projectLayoutStatus, rollbackProjectLayout } from "../migrate/layout-v2.ts";
import { orgNamespace, validOrgId } from "../orgs.ts";
import { recordSyncMoves } from "../sync/engine.ts";
import { fail, say } from "./runner-shared.ts";
import { arg } from "./util.ts";

const USAGE = "usage: yard runner layout status [<workspace-id>] [--org <id>] | yard runner layout rollback <workspace-id> [--org <id>]";
const WORKSPACE_ID = /^ws_[0-9a-z]{6,40}$/;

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
	if (sub === "rollback" && workspaceId) {
		const running = otherInstance(config.dataDir);
		if (running !== null) {
			fail(`Yard is running on this data directory (pid ${running}). Stop it first.`);
			return 1;
		}
		return rollback(orgDir, workspaceId);
	}
	fail(USAGE);
	return 1;
}

function status(orgDir: string, only: string | undefined): number {
	const root = join(orgDir, LAYOUT_V2_BACKUP);
	const ids = only ? [only] : existsSync(root) ? readdirSync(root).filter((name) => WORKSPACE_ID.test(name)) : [];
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

function rollback(orgDir: string, workspaceId: string): number {
	const backupDir = layoutBackupDir(orgDir, workspaceId);
	const journal = readJournal(backupDir);
	if (!journal) {
		fail(`no layout v2 backup for ${workspaceId} in ${backupDir}`);
		return 1;
	}
	try {
		const result = rollbackProjectLayout({ home: journal.root, backupDir });
		// The backup in the bucket follows the files back on the next sync.
		const back = result.journal.applied.map(({ from, to }) => ({ from: to, to: from })).reverse();
		if (back.length) recordSyncMoves(join(orgDir, "state"), workspaceId, back);
		say(`Restored ${journal.root} to layout v1: ${result.reversed} moves reversed, ${result.restored.length} paths restored from ${backupDir}.`);
		return 0;
	} catch (error) {
		fail(error instanceof Error ? error.message : String(error));
		return 1;
	}
}
