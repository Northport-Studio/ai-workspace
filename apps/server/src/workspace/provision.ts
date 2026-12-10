import { existsSync } from "node:fs";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import type { BoxManager } from "../box/manager.ts";
import { ensureDir, type Owner } from "../fs/ops.ts";
import { STUDIO_DIRS, WORKSPACE_DIRS, WORKSPACE_EXCLUDE } from "../fs/layout.ts";
import type { GitOps } from "../git/ops.ts";
import type { PosixAccounts } from "../posix/accounts.ts";
import { RpcError } from "../rpc.ts";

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
export async function provisionWorkspace(
	deps: ProvisionDeps,
	input: { workspaceId: string; orgId: string; gpu?: boolean; kvm?: boolean; docker?: boolean; limits?: { cpus: number | null; memoryMb: number | null; shmMb?: number | null }; projects?: Record<string, { cpus: number | null; memoryMb: number | null; shmMb: number | null }>; hostname?: string },
): Promise<WorkspaceAccount> {
	// Mapped before but its home is gone: recreating it empty would let the next sync replace the bucket's copy with nothing.
	const existing = deps.accounts.lookup(input.workspaceId);
	if (existing && !existsSync(existing.home)) throw new RpcError("home_missing", "This workspace's files are missing on its computer. Restore it from storage or from the computer's archive; it was not recreated empty.");
	const account = await deps.accounts.ensureWorkspace({ workspaceId: input.workspaceId, orgId: input.orgId });
	// A changed GPU setting only takes effect on a fresh box.
	const gpuChanged = input.gpu !== undefined && deps.boxes.setGpu(input.workspaceId, input.gpu);
	// And `/dev/kvm`: a device is given to a container only when it is made.
	const kvmChanged = input.kvm !== undefined && deps.boxes.setKvm(input.workspaceId, input.kvm);
	// So does Docker: a box gains (or loses) the sidecar's socket and network only when it is made.
	const dockerChanged = input.docker !== undefined && deps.boxes.setDocker(input.workspaceId, input.docker);
	// Limits and the hostname are fixed when a box is made, too.
	const shape = deps.boxes.setShape(input.workspaceId, { limits: input.limits, projects: input.projects, hostname: input.hostname });
	if (gpuChanged || kvmChanged || dockerChanged || shape.all) await deps.boxes.stopWorkspace(input.workspaceId);
	// Turned off: the sidecar has no box left to serve. Its images stay until the workspace is removed.
	if (dockerChanged && !input.docker) await deps.boxes.sidecars?.stop(input.workspaceId).catch(() => {});
	else if (shape.projects.length) await deps.boxes.stopProjects(input.workspaceId, shape.projects);
	const owner = deps.owner(account);
	for (const dir of [...WORKSPACE_DIRS, ...STUDIO_DIRS, "repos", ".yard/canvas", ".yard/docs", ".yard/attachments"]) ensureDir(account.home, dir, owner);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	await deps.gitOps.initHistoryRepo(spec, account.home, WORKSPACE_EXCLUDE);
	// The exclude file and anything else the runner wrote as root belongs to the workspace user.
	deps.accounts.chownTree(`${account.home}/.git/info`, account);
	return account;
}
