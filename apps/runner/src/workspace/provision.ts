import type { WorkspaceAccount } from "@yard/shared/protocol";
import type { BoxManager } from "../box/manager.ts";
import { ensureDir, type Owner } from "../fs/ops.ts";
import { WORKSPACE_DIRS, WORKSPACE_EXCLUDE } from "../fs/layout.ts";
import type { GitOps } from "../git/ops.ts";
import type { PosixAccounts } from "../posix/accounts.ts";

export interface ProvisionDeps {
	accounts: PosixAccounts;
	boxes: BoxManager;
	gitOps: GitOps;
	owner(account: WorkspaceAccount): Owner;
}

/**
 * Idempotent: creates the POSIX account and home, the standard directories,
 * the workspace box, and the history repository. Safe to call again after a
 * runner restart or a half-finished attempt.
 */
export async function provisionWorkspace(deps: ProvisionDeps, input: { workspaceId: string; orgId: string; gpu?: boolean; limits?: { cpus: number | null; memoryMb: number | null }; hostname?: string }): Promise<WorkspaceAccount> {
	const account = await deps.accounts.ensureWorkspace({ workspaceId: input.workspaceId, orgId: input.orgId });
	// A changed GPU setting only takes effect on a fresh box.
	const gpuChanged = input.gpu !== undefined && deps.boxes.setGpu(input.workspaceId, input.gpu);
	// Limits and the hostname are fixed when a box is made, too.
	const shapeChanged = deps.boxes.setShape(input.workspaceId, { limits: input.limits, hostname: input.hostname });
	if (gpuChanged || shapeChanged) await deps.boxes.stopWorkspace(input.workspaceId);
	const owner = deps.owner(account);
	for (const dir of [...WORKSPACE_DIRS, "repos", ".yard/canvas", ".yard/docs", ".yard/attachments"]) ensureDir(account.home, dir, owner);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	await deps.gitOps.initHistoryRepo(spec, account.home, WORKSPACE_EXCLUDE);
	// The exclude file and anything else the runner wrote as root belongs to the workspace user.
	deps.accounts.chownTree(`${account.home}/.git/info`, account);
	return account;
}
