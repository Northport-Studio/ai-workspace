/** What a runner is told when it sets a workspace up, and the timings of setup and of moving a workspace (`Workspaces`, workspaces.ts). */
import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import { container } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { WorkspaceRow } from "./workspace-scope.ts";
import { requestedBy } from "./requested-by.ts";

/** How long a workspace may stay in setup on an online runner before it is failed with a reason. */
export const SETUP_TIMEOUT_MS = 10 * 60_000;
/** After this long in setup, owners are offered Retry and Reset files (the page says it takes longer than usual). */
export const SETUP_STUCK_MS = 2 * 60_000;

/** How many times a move copies the home before it gives up, when a runner's link keeps dropping during the copy. */
export const MOVE_ATTEMPTS = 3;
/** How long a move whose copy was cut short waits for both runners to be connected again. */
export const MOVE_RECONNECT_WAIT_MS = 15 * 60_000;

/** A copy cut short because a runner's link dropped; nothing was wrong with the files. */
export class CopyInterrupted extends Error {}

/** The copy or a call around it failed because a runner went away, not because of what it was asked: worth another try. */
export const interrupted = (err: unknown) => err instanceof CopyInterrupted || ["runner_offline", "timeout"].includes((err as { code?: string }).code ?? "");

/** The paths whose entries differ between two manifests (see `workspace.manifest`), sorted, at most `limit`. */
export function manifestDiff(source: string[], target: string[], limit = 50): string[] {
	const pathOf = (entry: string) => {
		const m = /^[dfl] ("(?:[^"\\]|\\.)*")/.exec(entry);
		try {
			return m ? (JSON.parse(m[1]!) as string) : entry;
		} catch {
			return entry;
		}
	};
	const theirs = new Set(target);
	const ours = new Set(source);
	const paths = new Set<string>();
	for (const e of source) if (!theirs.has(e)) paths.add(pathOf(e));
	for (const e of target) if (!ours.has(e)) paths.add(pathOf(e));
	return [...paths].sort().slice(0, limit);
}

export const limitsOf = (row: Pick<WorkspaceRow, "limitCpus" | "limitMemoryMb" | "shmMb">) => ({ cpus: row.limitCpus, memoryMb: row.limitMemoryMb, shmMb: row.shmMb });
/** The limits as people see and set them: the runner's ceilings, and what check runs may borrow on top. */
export const limitsDto = (row: Pick<WorkspaceRow, "limitCpus" | "limitMemoryMb" | "checkMemoryMb" | "shmMb">) => ({ ...limitsOf(row), checkMemoryMb: row.checkMemoryMb });

/** What a runner is told about a workspace: who it is for, whether it gets the GPU and Docker, its ceilings, and what its boxes call themselves. */
export const provisionParams = (row: WorkspaceRow) => ({ workspaceId: row.id, orgId: row.orgId, gpu: row.useGpu, kvm: row.useKvm, docker: row.useDocker, limits: limitsOf(row), hostname: row.slug.slice(0, 63) });

/** A project's own limits for its box, as the contract shows them (null fields: the workspace's). */
export const containerLimitsOf = (row: { limitCpus: number | null; limitMemoryMb: number | null; shmMb: number | null }) => ({ cpus: row.limitCpus, memoryMb: row.limitMemoryMb, shmMb: row.shmMb });

/** The open projects of a workspace whose box has limits of its own, by slug: what `workspace.provision` sends as `projects`. */
export async function projectLimits(db: AppDeps["db"], workspaceId: string): Promise<Record<string, { cpus: number | null; memoryMb: number | null; shmMb: number | null }>> {
	const rows = await db
		.select({ slug: container.slug, limitCpus: container.limitCpus, limitMemoryMb: container.limitMemoryMb, shmMb: container.shmMb })
		.from(container)
		.where(and(eq(container.workspaceId, workspaceId), isNull(container.deletedAt), or(isNotNull(container.limitCpus), isNotNull(container.limitMemoryMb), isNotNull(container.shmMb))));
	return Object.fromEntries(rows.map((r) => [r.slug, containerLimitsOf(r)]));
}

/** `provisionParams` with the projects' own limits, read from the database. */
export async function provisionInput(db: AppDeps["db"], row: WorkspaceRow) {
	// Who made the workspace: a runner whose owner approves new workspaces on the machine shows the name.
	return { ...provisionParams(row), projects: await projectLimits(db, row.id), ...(row.createdBy ? { requestedBy: await requestedBy(db, row.createdBy) } : {}) };
}
