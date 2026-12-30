import { type LoadLevel, RequestError, slugify, type WorkspaceRole } from "@yard/shared";
import { CONTROL_ERRORS } from "@yard/shared/protocol";
import { docIds, parseDocId } from "@yard/shared/canvas";
import type { Workspace } from "@yard/shared/contract";
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import { boxOomKill, container, docPending, githubInstallation, orgMember, runner, user, workspace, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { readQuickStart } from "./quick-start.ts";

import { keys, RUNNER_URL_SECONDS } from "./storage.ts";
import { runnerKind, type WorkspaceRow } from "./workspace-scope.ts";
import { liveSharesOf, revokeShares } from "./doc-share/shares.ts";
import { requestedBy } from "./requested-by.ts";
import { isSyncPeer } from "./sync-peers.ts";

/** How the error of a workspace its runner does not know starts; such a workspace turns ready again once the runner has it back. */
const MISSING_ON_RUNNER = "This workspace's files are not on the computer";
/** What that error said before runners were called computers: stored errors may still start with it. */
const MISSING_ON_RUNNER_OLD = "This workspace's files are not on runner";
/** How long a workspace may stay in setup on an online runner before it is failed with a reason. */
export const SETUP_TIMEOUT_MS = 10 * 60_000;
/** After this long in setup, owners are offered Retry and Reset files (the page says it takes longer than usual). */
export const SETUP_STUCK_MS = 2 * 60_000;

type RunnerRow = typeof runner.$inferSelect;

/** How many times a move copies the home before it gives up, when a runner's link keeps dropping during the copy. */
const MOVE_ATTEMPTS = 3;
/** How long a move whose copy was cut short waits for both runners to be connected again. */
const MOVE_RECONNECT_WAIT_MS = 15 * 60_000;

/** A copy cut short because a runner's link dropped; nothing was wrong with the files. */
class CopyInterrupted extends Error {}

/** The copy or a call around it failed because a runner went away, not because of what it was asked: worth another try. */
const interrupted = (err: unknown) => err instanceof CopyInterrupted || ["runner_offline", "timeout"].includes((err as { code?: string }).code ?? "");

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

const RESERVED = new Set(["settings", "runners", "new"]);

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

/** Everything about workspaces that is not an HTTP handler: DTOs, provisioning, and what runner events mean. */
export class Workspaces {
	/** workspaceId → where it lives. Runner events are frequent, so this avoids a query per event. */
	private readonly placement = new Map<string, { runnerId: string | null; orgId: string }>();
	/** Counts that other features contribute to workspace cards (repos, containers). */
	readonly counters: ((workspaceId: string) => Promise<Partial<Pick<Workspace, "repoCount" | "containerCount" | "agentWorking">>>)[] = [];

	constructor(private readonly deps: AppDeps) {}

	/** The workspaces a runner hosts, and every organization that shows it: news about the runner goes to all of them. */
	private async audienceOf(runnerId: string): Promise<{ hosted: { id: string; orgId: string; status: WorkspaceRow["status"]; error: string | null }[]; orgs: Set<string> }> {
		const { db } = this.deps;
		const [r] = await db.select({ orgId: runner.orgId, scope: runner.scope, ownerId: runner.ownerId }).from(runner).where(eq(runner.id, runnerId));
		const hosted = await db.select({ id: workspace.id, orgId: workspace.orgId, status: workspace.status, error: workspace.error }).from(workspace).where(eq(workspace.runnerId, runnerId));
		const orgs = new Set(hosted.map((w) => w.orgId));
		if (r?.orgId) orgs.add(r.orgId);
		// A personal runner shows in every organization its owner is in.
		if (r?.scope === "personal" && r.ownerId) for (const m of await db.select({ orgId: orgMember.orgId }).from(orgMember).where(eq(orgMember.userId, r.ownerId))) orgs.add(m.orgId);
		return { hosted, orgs };
	}

	/** `documents`: read the workspace's documents for the quick start (one workspace at a time; a list goes without). */
	async toDto(row: WorkspaceRow, role: WorkspaceRole, runnerRow?: RunnerRow | null, opts: { documents?: boolean } = {}): Promise<Workspace> {
		const { db, links } = this.deps;
		const r = runnerRow === undefined ? (row.runnerId ? ((await db.select().from(runner).where(eq(runner.id, row.runnerId)))[0] ?? null) : null) : runnerRow;
		const extra: Partial<Pick<Workspace, "repoCount" | "containerCount" | "agentWorking">> = {};
		for (const counter of this.counters) Object.assign(extra, await counter(row.id));
		const caps = r ? (links.capabilities(r.id) ?? r.capabilities) : null;
		const owner = r?.scope === "personal" && r.ownerId ? ((await db.select({ name: user.name }).from(user).where(eq(user.id, r.ownerId)))[0] ?? null) : null;
		return {
			id: row.id,
			orgId: row.orgId,
			slug: row.slug,
			name: row.name,
			status: row.status,
			error: row.error,
			runner: r
				? {
						id: r.id,
						name: r.name,
						kind: runnerKind(r),
						online: links.isOnline(r.id),
						load: links.load(r.id, row.id)?.level ?? null,
						lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
						gpu: (caps?.gpu.length ?? 0) > 0,
						sandboxedDocker: !!caps?.sandboxedDocker,
						kvm: !!caps?.kvm,
						personal: r.scope === "personal" ? { ownerName: owner?.name ?? "", othersCanEdit: r.othersCanEdit } : null,
						control: caps?.control ? { level: caps.control.level, paused: caps.control.paused } : null,
						// Only an online runner holds an approval open: one that went away asks again when it is back.
						waitingForOwner: links.isOnline(r.id) && !!caps?.control?.waiting?.includes(row.id),
					}
				: null,
			role,
			orgAccess: row.orgAccess,
			defaultAgent: row.defaultAgent,
			defaultModel: row.defaultModel,
			defaultEffort: row.defaultEffort,
			useGpu: row.useGpu,
			useDocker: row.useDocker,
			useKvm: row.useKvm,
			deleteWorktreesWhenDone: row.deleteWorktreesWhenDone,
			checkoutMode: row.checkoutMode,
			closedProjectRetentionDays: row.closedProjectRetentionDays,
			autoApproveSpec: row.autoApproveSpec,
			autoPush: row.autoPush,
			autoOpenPr: row.autoOpenPr,
			prProjectContext: row.prProjectContext,
			autoResume: row.autoResume,
			verificationDepth: row.verificationDepth,
			mergeQueueWaitForChecks: row.mergeQueueWaitForChecks,
			limits: limitsDto(row),
			historyRemote: row.historyRemote,
			logo: row.logo,
			logoSource: row.logoSource,
			logoRef: row.logoRef,
			blockCount: row.blockCount,
			repoCount: extra.repoCount ?? 0,
			containerCount: extra.containerCount ?? 0,
			agentWorking: extra.agentWorking ?? false,
			head: row.head,
			lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
			storageConnected: !!(await this.deps.storage.resolve({ orgId: row.orgId, workspaceId: row.id })),
			quickStart: await readQuickStart(this.deps, row, { docs: !!opts.documents }),
			archivedAt: row.archivedAt?.toISOString() ?? null,
			updatedAt: row.updatedAt.toISOString(),
			createdAt: row.createdAt.toISOString(),
		};
	}

	/** A runner this org may place workspaces on: its own, an official one, or the caller's own personal runner; never a hosting-only one. */
	async usableRunner(orgId: string, runnerId: string, userId: string): Promise<RunnerRow> {
		const { db } = this.deps;
		const [row] = await db
			.select()
			.from(runner)
			.where(and(eq(runner.id, runnerId), or(eq(runner.orgId, orgId), eq(runner.scope, "official"), and(eq(runner.scope, "personal"), eq(runner.ownerId, userId)))));
		if (!row) throw new RequestError(404, "runner_not_found", "That computer is not available to this organization.");
		// A hosting-only runner (set so, or carried over from before hosting was part of runners) and the public edge take no workspaces.
		if (!row.acceptsWorkspaces || row.hostingEdge) throw new RequestError(409, "runner_hosting_only", `${row.name} only hosts apps: it takes no workspaces. Choose another computer.`);

		return row;
	}

	async freeSlug(orgId: string, name: string, exceptId?: string): Promise<string> {
		const base = slugify(name, 40) || "workspace";
		for (let i = 0; i < 100; i++) {
			const candidate = i === 0 ? base : `${base}-${i + 1}`;
			if (RESERVED.has(candidate)) continue;
			const [clash] = await this.deps.db
				.select({ id: workspace.id })
				.from(workspace)
				.where(and(eq(workspace.orgId, orgId), eq(workspace.slug, candidate), exceptId ? ne(workspace.id, exceptId) : undefined));
			if (!clash) return candidate;
		}
		return `${base}-${Date.now().toString(36)}`;
	}

	private remember(row: Pick<WorkspaceRow, "id" | "runnerId" | "orgId">): void {
		this.placement.set(row.id, { runnerId: row.runnerId, orgId: row.orgId });
	}

	/** The runner a workspace is on, when that is already known without asking the database. */
	runnerOfCached(workspaceId: string): string | null {
		return this.placement.get(workspaceId)?.runnerId ?? null;
	}

	forget(workspaceId: string): void {
		this.placement.delete(workspaceId);
	}

	/** Where a workspace lives, or null if it does not exist. */
	async where(workspaceId: string): Promise<{ runnerId: string | null; orgId: string } | null> {
		const cached = this.placement.get(workspaceId);
		if (cached) return cached;
		const [row] = await this.deps.db.select({ id: workspace.id, runnerId: workspace.runnerId, orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, workspaceId));
		if (!row) return null;
		this.remember(row);
		return this.placement.get(workspaceId)!;
	}

	/** True when `runnerId` is the runner hosting this workspace. Everything a runner says about a workspace is checked against this. */
	async hostedBy(runnerId: string, workspaceId: string): Promise<boolean> {
		return (await this.where(workspaceId))?.runnerId === runnerId;
	}

	async set(workspaceId: string, values: Partial<WorkspaceRow>): Promise<WorkspaceRow | null> {
		const [row] = await this.deps.db.update(workspace).set(values).where(eq(workspace.id, workspaceId)).returning();
		if (row) this.remember(row);
		return row ?? null;
	}

	/**
	 * Archives a workspace: agents at work stop first, so their turns end cleanly rather than by losing their box; with the
	 * runner online it uploads a final copy and frees the machine, offline the runtime is cleaned up when it reconnects.
	 */
	async archive(ws: WorkspaceRow): Promise<WorkspaceRow> {
		const { links, rooms, broker } = this.deps;
		this.archiving.add(ws.id);
		try {
			await this.deps.chats.closeWorkspace(ws.id);
			if (ws.runnerId && links.isOnline(ws.runnerId)) {
				await links.call(ws.runnerId, "workspace.archive", { workspaceId: ws.id }, { timeoutMs: 10 * 60_000 }).catch((err) => {
					if ((err as { code?: string }).code !== "workspace_not_provisioned") throw err;
				});
			}
			rooms.closeWorkspace(ws.id);
			const row = await this.set(ws.id, { status: "archived", archivedAt: new Date() });
			// Its docs' public links end with it; recovering the workspace does not bring them back.
			await revokeShares(this.deps.db, this.deps.secrets, await liveSharesOf(this.deps.db, { workspaceId: ws.id }));
			broker.publish(`ws:${ws.id}`, "workspace.status", { workspaceId: ws.id, status: "archived" });
			broker.publish(`org:${ws.orgId}`, "workspace.status", { workspaceId: ws.id, status: "archived" });
			return row ?? ws;
		} finally {
			this.archiving.delete(ws.id);
		}
	}

	/** Why setup failed when the computer's owner did not approve the workspace on it, and what to do next. */
	private async notApproved(runnerId: string, message: string): Promise<string> {
		const [r] = await this.deps.db.select({ name: runner.name }).from(runner).where(eq(runner.id, runnerId));
		const said = message.includes("said no") ? "said no to this workspace" : "did not approve this workspace in time";
		return `The owner of ${r?.name ?? "its computer"} ${said} (Privacy & control in the Yard app there). Retry setup, then approve it on that computer.`;
	}

	/** Workspaces being archived right now: their home leaving the runner is intended, not something to recover from. */
	private readonly archiving = new Set<string>();

	announce(row: WorkspaceRow): void {
		const payload = { workspaceId: row.id, status: row.status, error: row.error, runnerId: row.runnerId };
		this.deps.broker.publish(`org:${row.orgId}`, "workspace.status", payload);
		this.deps.broker.publish(`ws:${row.id}`, "workspace.status", payload);
	}

	/**
	 * Creates the workspace on its runner: POSIX account, home, history repo,
	 * box. Runs in the background; the row's status says how it went.
	 */
	async provision(row: WorkspaceRow, options: { restore?: boolean; restoredBy?: string } = {}): Promise<void> {
		const { links } = this.deps;
		if (!row.runnerId) return;
		this.provisioning.add(row.id);
		try {
			const account = await links.call(row.runnerId, "workspace.provision", await provisionInput(this.deps.db, row), { timeoutMs: 180_000 });
			if (options.restore) {
				await links.call(row.runnerId, "workspace.restore", { workspaceId: row.id }, { timeoutMs: 15 * 60_000 });
				// Files are back; clones, worktrees and container boxes are made again around them.
				if (options.restoredBy) await this.deps.containers.rehydrate(row, options.restoredBy);
			}
			const updated = await this.set(row.id, { status: "ready", error: null, archivedAt: null });
			if (updated) this.announce(updated);
			void account;
		} catch (err) {
			// The runner still has the account but not its files: bring them back instead of reporting an error.
			if ((err as { code?: string }).code === "home_missing") return this.recoverHome(row);
			const message = err instanceof Error ? err.message : String(err);
			// The owner of the computer did not approve it there (no answer, or a no): it no longer waits, so say what to do.
			const error = (err as { code?: string }).code === CONTROL_ERRORS.needsApproval ? await this.notApproved(row.runnerId, message) : message;
			const updated = await this.set(row.id, { status: "error", error: error.slice(0, 300) });
			if (updated) this.announce(updated);
			console.error(JSON.stringify({ tag: "workspace_provision_failed", workspaceId: row.id, error: message }));
		} finally {
			this.provisioning.delete(row.id);
		}
	}

	/** Workspaces whose `workspace.provision` call is under way: the setup sweep leaves them alone. */
	private readonly provisioning = new Set<string>();

	/**
	 * Workspaces stuck in setup: in `provisioning` for longer than `SETUP_TIMEOUT_MS` on an online runner, with nothing
	 * under way for them (no provision call, no recovery). Each is set to `error` with why, so the page shows the
	 * reason and Retry instead of a spinner that never ends. Returns how many it failed.
	 */
	async sweepStuckSetup(now = new Date()): Promise<number> {
		const { db, links } = this.deps;
		const rows = await db.select().from(workspace).where(and(eq(workspace.status, "provisioning"), lt(workspace.updatedAt, new Date(now.getTime() - SETUP_TIMEOUT_MS))));
		let failed = 0;
		for (const row of rows) {
			if (!row.runnerId || !links.isOnline(row.runnerId) || this.provisioning.has(row.id) || this.recovering.has(row.id) || this.archiving.has(row.id)) continue;
			const [r] = await db.select({ name: runner.name }).from(runner).where(eq(runner.id, row.runnerId));
			const status = await links.call(row.runnerId, "workspace.status", { workspaceId: row.id }).catch(() => null);
			const why = status?.homeMissing ? " Its files are missing on the computer: reset the workspace's files to start them again, or check the computer's archive and trash folders." : "";
			const updated = await this.set(row.id, { status: "error", error: `Setup did not finish on ${r?.name ?? "its computer"} within ${SETUP_TIMEOUT_MS / 60_000} minutes.${why}`.slice(0, 300) });
			if (updated) this.announce(updated);
			console.error(JSON.stringify({ tag: "workspace_setup_timed_out", workspaceId: row.id, runnerId: row.runnerId, homeMissing: !!status?.homeMissing }));
			failed++;
		}
		return failed;
	}

	/** Checks for workspaces stuck in setup every minute (on one API instance). */
	startSetupSweep(): void {
		this.deps.scheduler.every("workspace-setup-sweep", 60_000, () => this.sweepStuckSetup());
	}

	/**
	 * Starts a workspace's files again on its runner, keeping everything the database holds (repositories, projects,
	 * canvas, settings): the runner moves what is left of the home to its trash and provisions an empty one, then the
	 * repositories are cloned again and the projects' boxes made again, as after a restore. For a workspace whose files
	 * are gone or broken, stuck in setup or failed.
	 */
	async resetFiles(row: WorkspaceRow, actorId: string): Promise<WorkspaceRow> {
		const { db, links } = this.deps;
		const runnerId = row.runnerId;
		if (!runnerId || !links.isOnline(runnerId)) throw new RequestError(409, "runner_offline", "The computer is offline.");
		const started = await this.set(row.id, { status: "provisioning", error: null });
		if (started) this.announce(started);
		this.provisioning.add(row.id);
		try {
			const { trashed } = await links.call(runnerId, "workspace.resetFiles", { workspaceId: row.id, orgId: row.orgId }, { timeoutMs: 10 * 60_000 });
			// Every repository is cloned again, and says so while it does.
			await db.update(workspaceRepo).set({ status: "cloning", error: null, head: null }).where(eq(workspaceRepo.workspaceId, row.id));
			await this.deps.rooms.resync(runnerId);
			const notice = `Its files were started again${trashed ? " (the old ones are in the computer's trash for a day)" : ""}. Repositories are being cloned again.`;
			const updated = await this.set(row.id, { status: "ready", error: notice.slice(0, 300), archivedAt: null });
			if (updated) this.announce(updated);
			console.error(JSON.stringify({ tag: "workspace_files_reset", workspaceId: row.id, runnerId, trashed }));
			// Not awaited: clones can take a long time; each repository shows its own state.
			const [fresh] = await db.select().from(workspace).where(eq(workspace.id, row.id));
			if (fresh) void this.deps.containers.rehydrate(fresh, actorId).catch((err) => console.error(JSON.stringify({ tag: "workspace_reset_rehydrate_failed", workspaceId: row.id, error: String(err) })));
			return updated ?? row;
		} catch (err) {
			const message = (err as { code?: string }).code === "unknown_method" ? "The computer is too old to reset a workspace's files; update it." : err instanceof Error ? err.message : String(err);
			const updated = await this.set(row.id, { status: "error", error: `Resetting its files failed: ${message}`.slice(0, 300) });
			if (updated) this.announce(updated);
			throw new RequestError(409, "reset_failed", `Resetting its files failed: ${message}`);
		} finally {
			this.provisioning.delete(row.id);
		}
	}

	private readonly recovering = new Map<string, Promise<void>>();

	/** A workspace's home vanished on its runner. Brought back from the runner's archive, else from storage, else empty; the canvas returns from the live replica either way. */
	async recoverHome(row: WorkspaceRow): Promise<void> {
		const running = this.recovering.get(row.id);
		if (running) return running;
		const run = this.doRecoverHome(row).finally(() => this.recovering.delete(row.id));
		this.recovering.set(row.id, run);
		return run;
	}

	private async doRecoverHome(row: WorkspaceRow): Promise<void> {
		const { db, links, storage, rooms } = this.deps;
		const runnerId = row.runnerId;
		if (!runnerId || !links.isOnline(runnerId)) return;
		// The row may have moved on since it was read: only a workspace still ready (or still being set up) on this runner
		// is brought back. One in setup whose files went missing would otherwise wait in `provisioning` forever.
		const [fresh] = await db.select({ status: workspace.status, runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, row.id));
		if (!fresh || (fresh.status !== "ready" && fresh.status !== "provisioning") || fresh.runnerId !== runnerId || this.archiving.has(row.id)) return;
		const settingUp = fresh.status === "provisioning";
		try {
			const backupExpected = !!(await storage.resolve({ orgId: row.orgId, workspaceId: row.id })) && !!row.lastSyncedAt;
			const { source } = await links.call(runnerId, "workspace.recover", { workspaceId: row.id, orgId: row.orgId, backupExpected }, { timeoutMs: 10 * 60_000 });
			if (source === "present" && !settingUp) return;
			let notice: string;
			if (source === "archive") {
				notice = "Its files went missing on the computer and were brought back from the computer's archive.";
			} else if (backupExpected) {
				await links.call(runnerId, "workspace.restore", { workspaceId: row.id }, { timeoutMs: 15 * 60_000 });
				notice = `Its files went missing on the computer and were restored from storage (last synced ${row.lastSyncedAt!.toISOString()}). Repositories need to be synced again.`;
			} else if (source === "present") {
				notice = "";
			} else {
				notice = "Its files went missing on the computer and no copy was found, so it was started again empty. The canvas was kept.";
			}
			// In setup: the provisioning the missing files cut short is finished now (the home is there again).
			if (settingUp) await links.call(runnerId, "workspace.provision", await provisionInput(db, row), { timeoutMs: 180_000 });
			// The runner's canvas is rebuilt from files; the live replica replaces it where it came back empty.
			await rooms.resync(runnerId);
			const updated = await this.set(row.id, { status: "ready", error: notice ? notice.slice(0, 300) : null });
			if (updated) this.announce(updated);
		} catch (err) {
			// An older runner has no `workspace.recover`: the workspace stays as it was, with the reason.
			const message = (err as { code?: string }).code === "unknown_method" ? "The computer is too old to recover missing files; update it." : err instanceof Error ? err.message : String(err);
			const updated = await this.set(row.id, { status: "error", error: `Recovering its files failed: ${message}`.slice(0, 300) });
			if (updated) this.announce(updated);
			console.error(JSON.stringify({ tag: "workspace_recover_failed", workspaceId: row.id, error: message }));
		}
	}

	/**
	 * Moves a workspace to another runner while its current one is online. Nothing may change the files while they are
	 * copied: running agents pause (each carries on where it left off on the new runner, and what was queued waits),
	 * and the old runner freezes the workspace (its boxes stop and every write is refused). The home is then copied
	 * straight across (no bucket involved), and both runners list what they hold, file by file with content hashes,
	 * and every project's worktrees: only when the two match does the workspace switch over. Until then it stays where
	 * it is, so a failed copy loses nothing, and the old copy is thawed again. A copy cut short by either runner's link
	 * dropping starts again once both are back, a few times at most. Runs in the background; the row's status says how
	 * it went.
	 */
	async move(row: WorkspaceRow, target: Pick<RunnerRow, "id" | "name">): Promise<void> {
		const { links, chats } = this.deps;
		const sourceId = row.runnerId;
		if (!sourceId) return;
		let attempt = 1;
		let frozen = false;
		try {
			await chats.pauseWorkspace(row.id);
			frozen = await this.freeze(sourceId, row.id, true);
			for (;; attempt++) {
				try {
					await links.call(target.id, "workspace.provision", { ...(await provisionInput(this.deps.db, row)), gpu: row.useGpu && (links.capabilities(target.id)?.gpu.length ?? 0) > 0, docker: row.useDocker && !!links.capabilities(target.id)?.sandboxedDocker, kvm: row.useKvm && !!links.capabilities(target.id)?.kvm }, { timeoutMs: 180_000 });
					await this.copy(row.id, sourceId, target.id);
					await this.verify(row.id, sourceId, target.id);
					break;
				} catch (err) {
					if (!interrupted(err) || attempt >= MOVE_ATTEMPTS || this.archiving.has(row.id)) throw err;
					const message = err instanceof Error ? err.message : String(err);
					console.warn(JSON.stringify({ tag: "workspace_move_interrupted", workspaceId: row.id, from: sourceId, to: target.id, attempt, error: message }));
					if (!(await this.online([sourceId, target.id], this.deps.env.NODE_ENV === "test" ? 3_000 : MOVE_RECONNECT_WAIT_MS))) throw err;
					// A runner that restarted has forgotten the freeze.
					if (frozen) await this.freeze(sourceId, row.id, true);
					// The partial copy goes to the target's archive directory; the next try unpacks into a fresh home.
					await links.call(target.id, "workspace.remove", { workspaceId: row.id }, { timeoutMs: 10 * 60_000 });
				}
			}
			const updated = await this.set(row.id, { runnerId: target.id, status: "ready", error: null, archivedAt: null });
			if (updated) this.announce(updated);
			// Paused agents and waiting messages run on the new runner.
			await chats.resume([row.id]);
			// The old machine lets go last. Its copy stays in that runner's archive directory for a while.
			await links.call(sourceId, "workspace.archive", { workspaceId: row.id, moved: true }, { timeoutMs: 10 * 60_000 }).catch((err) => {
				console.error(JSON.stringify({ tag: "workspace_move_cleanup_failed", workspaceId: row.id, runnerId: sourceId, error: String(err instanceof Error ? err.message : err) }));
			});
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			console.error(JSON.stringify({ tag: "workspace_move_failed", workspaceId: row.id, from: sourceId, to: target.id, attempts: attempt, error: message }));
			// The target's partial copy goes to that runner's archive directory (workspace.remove never deletes on the spot).
			await links.call(target.id, "workspace.remove", { workspaceId: row.id }).catch(() => {});
			// Still on its old runner, untouched, and writable again. A runner that is away has forgotten the freeze by the time it is back.
			if (frozen) await this.freeze(sourceId, row.id, false).catch(() => {});
			const tries = attempt > 1 ? ` (tried ${attempt} times)` : "";
			const updated = await this.set(row.id, { status: "ready", error: `Moving to ${target.name} did not work${tries}; the workspace is still on its old computer. ${message}`.slice(0, 300) });
			if (updated) this.announce(updated);
			await chats.resume([row.id]).catch(() => {});
		}
	}

	/** Freezes a workspace on its runner for a move, or thaws it. False when the runner is too old to know how. */
	private async freeze(runnerId: string, workspaceId: string, frozen: boolean): Promise<boolean> {
		try {
			await this.deps.links.call(runnerId, "workspace.freeze", { workspaceId, frozen }, { timeoutMs: 120_000 });
			return true;
		} catch (err) {
			if ((err as { code?: string }).code !== "unknown_method") throw err;
			console.warn(JSON.stringify({ tag: "workspace_move_not_frozen", workspaceId, runnerId, note: "the runner is too old to freeze a workspace; it is copied while it can still change" }));
			return false;
		}
	}

	/**
	 * Checks that the target holds what the source does: the same files with the same contents, symlinks and
	 * directories, and every open project's worktrees on the same branches. Throws, naming what differs, when not.
	 * Skipped (and logged) when either runner is too old to list its files.
	 */
	private async verify(workspaceId: string, sourceId: string, targetId: string): Promise<void> {
		const { links } = this.deps;
		const manifest = (runnerId: string, list = false) => links.call(runnerId, "workspace.manifest", { workspaceId, list }, { timeoutMs: 35 * 60_000 });
		let source: Awaited<ReturnType<typeof manifest>>;
		let target: Awaited<ReturnType<typeof manifest>>;
		try {
			[source, target] = await Promise.all([manifest(sourceId), manifest(targetId)]);
		} catch (err) {
			if ((err as { code?: string }).code !== "unknown_method") throw err;
			console.warn(JSON.stringify({ tag: "workspace_move_unverified", workspaceId, from: sourceId, to: targetId, note: "a runner is too old to list its files" }));
			return;
		}
		if (source.digest !== target.digest) {
			const [a, b] = await Promise.all([manifest(sourceId, true), manifest(targetId, true)]).catch(() => [null, null] as const);
			const differs = a?.entries && b?.entries ? manifestDiff(a.entries, b.entries) : [];
			const files = (n: number) => `${n} file${n === 1 ? "" : "s"}`;
			throw new Error(
				`The copy does not match the original (${files(source.files)} there, ${files(target.files)} here)${differs.length ? `; differs at ${differs.slice(0, 3).join(", ")}${differs.length > 3 ? ` and ${differs.length - 3} more` : ""}` : ""}.`,
			);
		}
		for (const ctr of await this.deps.containers.list(workspaceId)) {
			const worktrees = (runnerId: string) =>
				links.call(runnerId, "container.worktrees", { workspaceId, slug: ctr.slug }).then(
					// Nested stray checkouts (an agent's `git worktree add` under `.yard/scratch`, say) are not compared.
					(r) => r.worktrees.filter((w) => !w.dir.includes("/")).map((w) => `${w.repo}@${w.branch ?? "?"}`).sort().join(","),
					() => null,
				);
			const [before, after] = await Promise.all([worktrees(sourceId), worktrees(targetId)]);
			if (before !== null && before !== after) throw new Error(`Project ${ctr.slug} did not come across whole: its worktrees are ${after ?? "unreadable"} on the new computer, ${before} on the old one.`);
		}
		console.log(JSON.stringify({ tag: "workspace_move_verified", workspaceId, from: sourceId, to: targetId, files: source.files, dirs: source.dirs, symlinks: source.symlinks, bytes: source.bytes, digest: source.digest }));
	}

	/** Resolves true once every one of these runners is connected, false when they are not all back within `ms`. */
	private async online(runnerIds: string[], ms: number): Promise<boolean> {
		const deadline = Date.now() + ms;
		while (!runnerIds.every((id) => this.deps.links.isOnline(id))) {
			if (Date.now() >= deadline) return false;
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
		return true;
	}

	/**
	 * A runner that was offline while one of its workspaces was moved away
	 * (restored elsewhere from the bucket) or archived still has the old copy.
	 * When it is back it is told to let go; the copy goes to that runner's
	 * archive directory. Only workspaces this API knows and has placed
	 * elsewhere are touched: a home it has never heard of is left alone.
	 */
	private async releaseMoved(runnerId: string): Promise<void> {
		const { links, db } = this.deps;
		try {
			const held = await links.call(runnerId, "workspace.list", {});
			if (!held.workspaceIds.length) return;
			const rows = await db.select({ id: workspace.id, runnerId: workspace.runnerId, status: workspace.status }).from(workspace).where(inArray(workspace.id, held.workspaceIds));
			for (const row of rows) {
				// Still being moved here by a copy in flight: that is not stale.
				if (row.runnerId === runnerId || row.status === "provisioning") continue;
				if (row.runnerId === null && row.status !== "archived") continue;
				// A Primary machine that keeps the project holds a sync v2 copy on purpose: never released.
				if (row.status !== "archived" && (await isSyncPeer(this.deps, runnerId, row.id))) continue;
				// Let go of this copy only when the runner the workspace is placed on holds a healthy one: a runner that
				// lost its mapping (a data directory changed or shared by mistake) would otherwise leave no copy anywhere.
				if (row.runnerId !== null) {
					const owner = await links.call(row.runnerId, "workspace.status", { workspaceId: row.id }).catch(() => null);
					if (!owner?.provisioned || owner.homeMissing) {
						console.warn(JSON.stringify({ tag: "workspace_release_deferred", workspaceId: row.id, holder: runnerId, owner: row.runnerId, note: "the runner it is placed on has no healthy copy; this one is kept" }));
						continue;
					}
				}
				await links.call(runnerId, "workspace.archive", { workspaceId: row.id, moved: true }, { timeoutMs: 10 * 60_000 }).catch((err) => {
					console.error(JSON.stringify({ tag: "workspace_release_failed", workspaceId: row.id, runnerId, error: String(err instanceof Error ? err.message : err) }));
				});
			}
		} catch (err) {
			// An older runner does not know `workspace.list`; its stale copies stay until it is updated.
			if ((err as { code?: string }).code !== "unknown_method") console.error(JSON.stringify({ tag: "workspace_release_failed", runnerId, error: String(err instanceof Error ? err.message : err) }));
		}
	}

	/** Relays the export stream of one runner into the import stream of another. Resolves with the bytes copied. */
	private async copy(workspaceId: string, sourceId: string, targetId: string): Promise<number> {
		const { links } = this.deps;
		const out = await links.openStream(sourceId, "workspace.export", { workspaceId }, { timeoutMs: 180_000 });
		const into = await links.openStream(targetId, "workspace.import", { workspaceId }, { timeoutMs: 180_000 }).catch((err) => {
			out.close();
			throw err;
		});
		return new Promise<number>((resolve, reject) => {
			let settled = false;
			const settle = (error: Error | null, bytes = 0) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				out.close();
				into.close();
				if (error) reject(error);
				else resolve(bytes);
			};
			const timer = setTimeout(() => settle(new Error("the copy took longer than an hour")), 60 * 60_000);
			timer.unref?.();
			out.onData((chunk) => {
				const c = chunk as { type?: string; message?: string };
				if (c.type === "data") into.write(chunk);
				else if (c.type === "end") into.write({ type: "end" });
				else if (c.type === "error") settle(new Error(c.message ?? "the current computer could not pack the workspace"));
			});
			into.onData((chunk) => {
				const c = chunk as { type?: string; message?: string; bytes?: number };
				if (c.type === "ack") out.write(chunk);
				else if (c.type === "done") settle(null, c.bytes ?? 0);
				else if (c.type === "error") settle(new Error(c.message ?? "the new computer could not unpack the workspace"));
			});
			// A stream that ends without its last word means the runner went away.
			out.onEnd((info) => {
				if (info.error) settle(new CopyInterrupted("the current computer disconnected during the copy"));
			});
			into.onEnd((info) => {
				// The final chunk and the end arrive together; let the chunk win.
				setTimeout(() => settle(info.error ? new CopyInterrupted("the new computer disconnected during the copy") : new Error("the copy ended early")), 50);
			});
		});
	}

	private readonly mirroring = new Map<string, ReturnType<typeof setTimeout>>();

	/**
	 * When the organization has a "workspace history remote", every canvas
	 * commit is pushed there, to `yard/<workspace>` (and
	 * `yard/<workspace>--<container>`). Bursts of commits become one push.
	 */
	private mirrorSoon(runnerId: string, workspaceId: string, containerSlug: string | null): void {
		const key = `${workspaceId}:${containerSlug ?? ""}`;
		if (this.mirroring.has(key)) return;
		const timer = setTimeout(() => {
			this.mirroring.delete(key);
			void this.mirror(runnerId, workspaceId, containerSlug).catch((err) => console.error(JSON.stringify({ tag: "history_mirror_failed", workspaceId, error: String(err instanceof Error ? err.message : err) })));
		}, this.deps.env.NODE_ENV === "test" ? 50 : 15_000);
		timer.unref?.();
		this.mirroring.set(key, timer);
	}

	async mirror(runnerId: string, workspaceId: string, containerSlug: string | null): Promise<boolean> {
		const { db, links, github, env } = this.deps;
		const [row] = await db.select({ slug: workspace.slug, orgId: workspace.orgId, remote: workspace.historyRemote }).from(workspace).where(eq(workspace.id, workspaceId));
		if (!row?.remote || !links.isOnline(runnerId)) return false;
		// A remote on GitHub is pushed to as the organization's App installation for that owner.
		let auth: { token: string } | undefined;
		try {
			const url = new URL(row.remote);
			if (url.host === new URL(env.GITHUB_WEB_URL).host && github.configured) {
				const owner = url.pathname.split("/").filter(Boolean)[0]?.toLowerCase();
				const installations = await db.select().from(githubInstallation).where(eq(githubInstallation.orgId, row.orgId));
				const match = installations.find((i) => i.accountLogin.toLowerCase() === owner && !i.suspendedAt);
				// Writing the code of that one repository, nothing else the installation may do.
				const fullName = url.pathname.replace(/^\/+|\.git$|\/+$/g, "");
				if (match) auth = { token: await github.installationToken(match.installationId, { repositories: [fullName], permissions: { contents: "write", metadata: "read" } }) };
			}
		} catch {
			return false;
		}
		await links.call(runnerId, "history.push", { workspaceId, container: containerSlug, url: row.remote, branch: `yard/${row.slug}${containerSlug ? `--${containerSlug}` : ""}`, auth }, { timeoutMs: 5 * 60_000 });
		return true;
	}

	async runnerWorkspaceCount(runnerId: string): Promise<number> {
		const [row] = await this.deps.db.select({ n: count() }).from(workspace).where(and(eq(workspace.runnerId, runnerId), ne(workspace.status, "archived")));
		return row?.n ?? 0;
	}

	/**
	 * Puts an archived workspace back. The runner's own archived copy is the
	 * freshest one when it still has it; otherwise the last synced copy in the
	 * bucket is restored (and clones and project worktrees are made again).
	 */
	async unarchive(row: WorkspaceRow, actorId: string): Promise<void> {
		const { links, storage } = this.deps;
		try {
			const local = await links.call(row.runnerId!, "workspace.unarchive", { workspaceId: row.id, orgId: row.orgId }, { timeoutMs: 10 * 60_000 });
			if (local.restored) {
				await links.call(row.runnerId!, "workspace.provision", await provisionInput(this.deps.db, row), { timeoutMs: 180_000 });
				await this.deps.containers.rehydrate(row, actorId);
			} else if ((await storage.resolve({ orgId: row.orgId, workspaceId: row.id })) && row.lastSyncedAt) {
				await this.provision(row, { restore: true, restoredBy: actorId });
				return;
			} else {
				throw new Error("No copy of this workspace was found: the computer no longer has its archive and nothing was synced to storage.");
			}
			const updated = await this.set(row.id, { status: "ready", error: null, archivedAt: null });
			if (updated) this.announce(updated);
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			const updated = await this.set(row.id, { status: "archived", error: message.slice(0, 300) });
			if (updated) this.announce(updated);
		}
	}

	/** For each document with edits waiting for this runner, a history commit of how the runner has it now. */
	private async snapshotBeforePending(runnerId: string, workspaceIds: string[]): Promise<Map<string, string | null>> {
		const { db, links } = this.deps;
		const points = new Map<string, string | null>();
		if (!workspaceIds.length) return points;
		const docs = [...new Set((await db.select({ docId: docPending.docId }).from(docPending).where(inArray(docPending.workspaceId, workspaceIds))).map((r) => r.docId))];
		for (const docId of docs) {
			const ref = parseDocId(docId);
			if (!ref) continue;
			const saved = await links
				.call(runnerId, "history.save", { ...ref, message: "Before changes made while the computer was away", author: { name: "Yard", email: "yard@localhost" } }, { timeoutMs: 60_000 })
				.catch(() => ({ sha: null }));
			// Nothing to commit means the runner's files already are that state: the current head is the point to go back to.
			points.set(docId, saved.sha ?? (await links.call(runnerId, "history.status", ref).then((s) => s.head ?? null).catch(() => null)));
		}
		return points;
	}

	/** Hands over the edits that waited, in the order they were made, and tells the people watching. */
	private async deliverPending(runnerId: string, restorePoints: Map<string, string | null>): Promise<void> {
		const { db, links, broker } = this.deps;
		for (const [docId, restoreSha] of restorePoints) {
			const ref = parseDocId(docId);
			if (!ref) continue;
			const rows = await db.select().from(docPending).where(eq(docPending.docId, docId)).orderBy(docPending.createdAt);
			let applied = 0;
			for (const row of rows) {
				try {
					await links.call(runnerId, "doc.apply", { ...ref, update: row.update, author: row.authorName && row.authorEmail ? { name: row.authorName, email: row.authorEmail } : undefined });
					await db.delete(docPending).where(eq(docPending.id, row.id));
					applied++;
				} catch (err) {
					// Kept for the next reconnect.
					console.error(JSON.stringify({ tag: "doc_pending_failed", docId, error: String(err) }));
					break;
				}
			}
			if (applied) broker.publish(`ws:${ref.workspaceId}`, "doc.offline", { docId, applied, restoreSha });
		}
	}

	/** Wires runner events and runner-initiated calls. Called once at boot. */
	install(): void {
		const { links, broker, rooms, db, storage } = this.deps;
		rooms.pending = {
			add: async (docId, workspaceId, update, author) => {
				await db.insert(docPending).values({ docId, workspaceId, update, authorName: author?.name ?? null, authorEmail: author?.email ?? null });
			},
		};
		this.deps.runnerWorkspaceCount = (runnerId) => this.runnerWorkspaceCount(runnerId);

		// A runner may only get signed URLs for workspaces it hosts, and the API builds every key.
		links.handle("storage.sign", async (runnerId, params) => {
			const place = await this.where(params.workspaceId);
			if (!place || place.runnerId !== runnerId) throw new RequestError(403, "forbidden", "This computer does not host that workspace.");
			const bad = (path: string) => path.includes("..") || path.startsWith("/");
			for (const item of params.items) {
				if (bad(item.path) || (item.from !== undefined && bad(item.from))) throw new RequestError(400, "invalid_path");
				if (item.op === "copy" && !item.from) throw new RequestError(400, "invalid_request", "A copy names the key it copies from.");
			}
			if (!params.items.length) return { urls: [], configured: !!(await storage.resolve({ orgId: place.orgId, workspaceId: params.workspaceId })) };
			// All at once: a bucket whose key is sealed is signed on a runner holding the vault, in one round trip. A copy
			// and its source are both keys of this workspace: a runner can never copy another workspace's files in.
			const method = { put: "PUT", copy: "PUT", get: "GET", delete: "DELETE" } as const;
			const signed = await storage.signRequests(
				{ orgId: place.orgId, workspaceId: params.workspaceId },
				params.items.map((item) => ({
					method: method[item.op],
					key: keys.workspace(place.orgId, params.workspaceId, item.path),
					...(item.op === "copy" ? { copyFrom: keys.workspace(place.orgId, params.workspaceId, item.from!) } : {}),
				})),
				RUNNER_URL_SECONDS,
			);
			if (!signed) return { urls: [], configured: false };
			return { urls: params.items.map((item, i) => ({ path: item.path, ...signed[i]! })), configured: true };
		});

		links.on("doc.update", async (runnerId, p) => {
			if (!(await this.hostedBy(runnerId, p.workspaceId))) return;
			rooms.applyFromRunner(p.container ? docIds.container(p.workspaceId, p.container) : docIds.sheet(p.workspaceId, p.sheet), p.update);
		});

		links.on("canvas.dirty", async (runnerId, p) => {
			if (!(await this.hostedBy(runnerId, p.workspaceId))) return;
			// The workspace's block count is its first sheet's.
			if (!p.container && !p.sheet) await db.update(workspace).set({ blockCount: p.blocks }).where(eq(workspace.id, p.workspaceId));
			broker.publish(`ws:${p.workspaceId}`, "canvas.dirty", p);
		});

		links.on("history.changed", async (runnerId, p) => {
			if (!(await this.hostedBy(runnerId, p.workspaceId))) return;
			if (!p.container) await db.update(workspace).set({ head: p.head }).where(eq(workspace.id, p.workspaceId));
			broker.publish(`ws:${p.workspaceId}`, "history.changed", p);
			this.mirrorSoon(runnerId, p.workspaceId, p.container);
		});

		links.on("fs.changed", async (runnerId, p) => {
			if (await this.hostedBy(runnerId, p.workspaceId)) broker.publish(`ws:${p.workspaceId}`, "fs.changed", p);
		});
		links.on("git.changed", async (runnerId, p) => {
			if (await this.hostedBy(runnerId, p.workspaceId)) broker.publish(`ws:${p.workspaceId}`, "git.changed", p);
		});
		links.on("workspace.homeMissing", async (runnerId, p) => {
			if (this.archiving.has(p.workspaceId) || !(await this.hostedBy(runnerId, p.workspaceId))) return;
			const [row] = await db.select().from(workspace).where(eq(workspace.id, p.workspaceId));
			if (row && (row.status === "ready" || row.status === "provisioning")) void this.recoverHome(row);
		});
		links.on("sync.done", async (runnerId, p) => {
			if (!(await this.hostedBy(runnerId, p.workspaceId))) return;
			await db.update(workspace).set({ lastSyncedAt: new Date(p.at) }).where(eq(workspace.id, p.workspaceId));
			broker.publish(`ws:${p.workspaceId}`, "workspace.status", { workspaceId: p.workspaceId, lastSyncedAt: p.at });
		});

		// The level last published per workspace: a machine change that leaves a workspace where it was is not news.
		const publishedLoad = new Map<string, LoadLevel>();
		links.onLoad(async ({ runnerId, workspaceId }) => {
			const { hosted } = await this.audienceOf(runnerId);
			for (const w of hosted) {
				if (workspaceId !== null && w.id !== workspaceId) continue;
				const level = links.load(runnerId, w.id)?.level ?? "normal";
				if ((publishedLoad.get(w.id) ?? "normal") === level) continue;
				if (level === "normal") publishedLoad.delete(w.id);
				else publishedLoad.set(w.id, level);
				broker.publish(`org:${w.orgId}`, "workspace.load", { workspaceId: w.id, level });
				broker.publish(`ws:${w.id}`, "workspace.load", { workspaceId: w.id, level });
			}
		});

		// New numbers for a workspace's boxes: its usage, process and computer views read again instead of polling.
		links.onBoxes(async (runnerId, workspaceIds) => {
			const rows = await db.select({ id: workspace.id, orgId: workspace.orgId }).from(workspace).where(and(eq(workspace.runnerId, runnerId), inArray(workspace.id, workspaceIds))).catch(() => []);
			for (const w of rows) {
				broker.publish(`ws:${w.id}`, "workspace.usage", { workspaceId: w.id });
				broker.publish(`org:${w.orgId}`, "workspace.usage", { workspaceId: w.id });
			}
		});

		links.onStatus(async (runnerId, online) => {
			const { hosted, orgs } = await this.audienceOf(runnerId);
			if (!online) for (const w of hosted) publishedLoad.delete(w.id);
			for (const orgId of orgs) broker.publish(`org:${orgId}`, "runner.status", { runnerId, online });
			for (const w of hosted) broker.publish(`ws:${w.id}`, "runner.status", { runnerId, online });
			if (!online) return;
			void this.releaseMoved(runnerId);
			// Before anything else reaches the runner, its own state is saved: that is what "Undo" goes back to if
			// the edits that waited for it turn out not to be wanted.
			const restorePoints = await this.snapshotBeforePending(runnerId, hosted.map((w) => w.id));
			await rooms.resync(runnerId);
			await this.deliverPending(runnerId, restorePoints);
			// A home that vanished while the runner was away (or before it noticed) is brought back.
			for (const w of hosted.filter((h) => h.status === "ready")) {
				const status = await links.call(runnerId, "workspace.status", { workspaceId: w.id }).catch(() => null);
				if (status && !status.provisioned) {
					// The runner does not know this workspace at all: its data directory was changed or reset. Nothing is
					// provisioned again by itself (that would put an empty workspace over files that may still be on the machine).
					const [r] = await db.select({ name: runner.name }).from(runner).where(eq(runner.id, runnerId));
					console.error(JSON.stringify({ tag: "workspace_missing_on_runner", workspaceId: w.id, runnerId, note: "the runner has no account for this workspace; see docs/runner.md → Recovering a workspace" }));
					const updated = await this.set(w.id, { status: "error", error: `${MISSING_ON_RUNNER} ${r?.name ?? runnerId}. Its data directory may have changed; see Computers → Recovering a workspace.` });
					if (updated) this.announce(updated);
					continue;
				}
				if (!status?.homeMissing) continue;
				const [row] = await db.select().from(workspace).where(eq(workspace.id, w.id));
				if (row) void this.recoverHome(row);
			}
			// Marked missing earlier and found again (the data directory was put back): ready again.
			for (const w of hosted.filter((h) => h.status === "error" && (h.error?.startsWith(MISSING_ON_RUNNER) || h.error?.startsWith(MISSING_ON_RUNNER_OLD)))) {
				const status = await links.call(runnerId, "workspace.status", { workspaceId: w.id }).catch(() => null);
				if (!status?.provisioned || status.homeMissing) continue;
				const updated = await this.set(w.id, { status: "ready", error: null });
				if (updated) this.announce(updated);
			}
			// Workspaces whose provisioning was cut short by a disconnect get another go.
			for (const w of hosted.filter((h) => h.status === "provisioning")) {
				const [row] = await db.select().from(workspace).where(eq(workspace.id, w.id));
				if (row) void this.provision(row);
			}
		});
	}
}

/**
 * Memory kills of the last day per box (`box_oom_kill`), to merge into what the runner measured: the count, and the
 * newest one's command. Keyed by project slug, `""` for the workspace's own box.
 */
export async function recentOomKills(db: AppDeps["db"], workspaceId: string, projects: { id: string; slug: string }[], now = Date.now()): Promise<Map<string, { count: number; last: { command: string | null; at: string } }>> {
	const rows = await db
		.select({ containerId: boxOomKill.containerId, command: boxOomKill.command, at: boxOomKill.at })
		.from(boxOomKill)
		.where(and(eq(boxOomKill.workspaceId, workspaceId), gte(boxOomKill.at, new Date(now - 24 * 3600_000))))
		.orderBy(desc(boxOomKill.at));
	const slugOf = new Map(projects.map((p) => [p.id, p.slug]));
	const out = new Map<string, { count: number; last: { command: string | null; at: string } }>();
	for (const row of rows) {
		const key = row.containerId ? slugOf.get(row.containerId) : "";
		if (key === undefined) continue;
		const seen = out.get(key);
		if (seen) seen.count++;
		else out.set(key, { count: 1, last: { command: row.command, at: row.at.toISOString() } });
	}
	return out;
}

/** The runner's boxes with the day's memory kills merged in. */
export function withOomKills<B extends { container: string | null }>(boxes: B[], kills: Map<string, { count: number; last: { command: string | null; at: string } }>) {
	return boxes.map((box) => {
		const k = kills.get(box.container ?? "");
		return { ...box, oomKills24h: k?.count ?? 0, lastOomKill: k?.last ?? null };
	});
}
