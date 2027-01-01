import { existsSync } from "node:fs";
import { join } from "node:path";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import type { BoxManager } from "../box/manager.ts";
import { ensureDir, type Owner } from "../fs/ops.ts";
import { CANVAS_BUNDLE, forgetLayoutVersion, LAYOUT_FILE, layoutVersion, RUNTIME_DIR, STUDIO_DIRS, workspaceDirs, workspaceExclude } from "../fs/layout.ts";
import { safeWrite } from "../fs/safe.ts";
import type { GitOps } from "../git/ops.ts";
import type { PosixAccounts } from "../posix/accounts.ts";
import { RpcError } from "../rpc.ts";

export interface ProvisionDeps {
	accounts: PosixAccounts;
	boxes: BoxManager;
	gitOps: GitOps;
	owner(account: WorkspaceAccount): Owner;
	/** Make a new home on layout v2 (`RUNNER_LAYOUT_V2_NEW_HOMES`). A home that has files already keeps its layout. */
	layoutV2?: boolean;
}

/** A home with nothing of Yard's in it yet: no history repo and no `.yard/`. */
const isNewHome = (home: string) => !existsSync(join(home, ".git")) && !existsSync(join(home, ".yard"));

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
	// Decided before anything is made: the marker goes in first, so every path below follows v2.
	if (deps.layoutV2 && isNewHome(account.home)) {
		ensureDir(account.home, ".yard", owner);
		safeWrite(account.home, LAYOUT_FILE, `${JSON.stringify({ v: 2, createdAt: new Date().toISOString() })}\n`, 0o664);
		deps.accounts.chownTree(join(account.home, LAYOUT_FILE), account);
		forgetLayoutVersion(account.home);
	}
	const version = layoutVersion(account.home);
	const v2 = version === 2 ? [RUNTIME_DIR, CANVAS_BUNDLE] : [];
	for (const dir of [...workspaceDirs(version), ...STUDIO_DIRS, "repos", ".yard/canvas", ".yard/docs", ".yard/attachments", ...v2]) ensureDir(account.home, dir, owner);
	const spec = await deps.boxes.ensure(deps.boxes.spec(account, null));
	await deps.gitOps.initHistoryRepo(spec, account.home, workspaceExclude(version));
	// The exclude file and anything else the runner wrote as root belongs to the workspace user.
	deps.accounts.chownTree(`${account.home}/.git/info`, account);
	return account;
}
