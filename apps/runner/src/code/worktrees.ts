/**
 * A project's worktrees for the Code app (plan A18): for each checkout the API names (from its rows), its branch, how
 * many files are uncommitted and how far it is from the base it started from, as last fetched. A checkout that is not
 * on this machine (not made yet, or dropped) is left out rather than failing the whole list.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CodeWorktreeDto } from "@yard/shared/contract";
import type { BoxSpec } from "../box/driver.ts";
import type { GitOps } from "../git/ops.ts";
import { log } from "../log.ts";

export interface WorktreeTarget {
	repo: string;
	base: string | null;
	spec: BoxSpec;
	root: string;
}

export async function worktreeStates(gitOps: Pick<GitOps, "status">, targets: readonly WorktreeTarget[]): Promise<CodeWorktreeDto[]> {
	const out: CodeWorktreeDto[] = [];
	for (const target of targets) {
		if (!existsSync(join(target.root, ".git"))) continue;
		try {
			const status = await gitOps.status(target.spec, target.root, target.base ?? undefined);
			out.push({ repo: target.repo, branch: status.branch, changed: status.dirty, aheadBase: target.base ? status.aheadBase : null, behindBase: target.base ? status.behindBase : null });
		} catch (err) {
			log.warn("code_worktree_status_failed", { repo: target.repo, error: String(err).slice(0, 300) });
		}
	}
	return out;
}
