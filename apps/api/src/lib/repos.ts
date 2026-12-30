import { RequestError, mainWorktreeSlug } from "@yard/shared";
import { docIds, readBlocks } from "@yard/shared/canvas";
import type { Repo } from "@yard/shared/contract";
import { and, count, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { canvasSheet, container, containerRepo, githubInstallation, org, orgMember, repo, workspace, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { readScope } from "./github/app.ts";
import { githubRest } from "./github/rest.ts";

export type RepoRow = typeof repo.$inferSelect;

export const toRepo = (row: RepoRow): Repo => ({
	id: row.id,
	slug: row.slug,
	fullName: row.fullName,
	description: row.description,
	private: row.private,
	defaultBranch: row.defaultBranch,
	parent: row.parent,
	pullsTo: pullsRepo(row),
	createdAt: row.createdAt.toISOString(),
});

/** The repository a connected one's pull requests are opened, read and merged on: a fork's parent when it contributes there. */
export const pullsRepo = (row: Pick<RepoRow, "fullName" | "parent" | "pullsToParent">): string => (row.parent && row.pullsToParent ? row.parent : row.fullName);

/**
 * A branch as a pull request names its head: `<fork owner>:<branch>` when the pull request is on another repository
 * than the one the branch is pushed to, else the branch alone.
 */
export const pullHead = (row: Pick<RepoRow, "fullName" | "parent" | "pullsToParent">, branch: string): string =>
	pullsRepo(row) === row.fullName ? branch : `${row.fullName.split("/")[0]}:${branch}`;

type MountRow = typeof workspaceRepo.$inferSelect;

/**
 * How long the API waits for a runner's `repo.ensure`: the runner's own limits (two hours for the clone or fetch,
 * stopped sooner when it makes no progress, then the checkout and Git LFS files) with room to spare.
 */
export const SYNC_CALL_MS = 3 * 60 * 60_000;
/** A clone or fetch that started longer ago than this did not end in a way anyone saw (the API restarted): it is over. */
const SYNC_STALE_MS = SYNC_CALL_MS + 5 * 60_000;
/** A repository whose last clone or fetch failed is tried again this often while its runner is online. */
export const RETRY_FAILED_MS = 5 * 60_000;

/** What a mounted repository is doing now, as the canvas block and `yard repo list` both say it. */
export type RepoState = "cloning" | "fetching" | "ready" | "error" | "offline";

/**
 * The state of a mounted repository from what is true now: a clone or fetch that is running, the runner being
 * offline, then the outcome of the last attempt. A past error is not the state once a later attempt is running or
 * has succeeded.
 */
export function repoState(row: Pick<MountRow, "status" | "syncingAt">, runnerOnline: boolean, now = Date.now()): RepoState {
	if (!runnerOnline) return "offline";
	if (row.syncingAt && now - row.syncingAt.getTime() < SYNC_STALE_MS) return row.status === "cloning" ? "cloning" : "fetching";
	return row.status;
}

export interface GithubRepoInfo {
	full_name: string;
	description: string | null;
	private: boolean;
	default_branch: string;
	clone_url: string;
	/** Set on a fork: the repository it was forked from. */
	fork?: boolean;
	parent?: { full_name: string } | null;
}

/** Git's own words for a clone that was refused, turned into what to do about it. */
export function cloneError(message: string, fullName: string): string {
	if (/could not read Username|Authentication failed|terminal prompts disabled|Repository not found|returned error: 40[134]/i.test(message)) {
		return `GitHub would not let Yard read ${fullName}. Connect your GitHub account (Account → GitHub), or install the Yard GitHub App for its owner (Settings → Repositories), then try again.`;
	}
	// The lfs filter is required by git's config, but git-lfs is not installed where git runs.
	if (/git-lfs['"]? (was )?not found|git-lfs: command not found|'lfs' is not a git command|smudge filter lfs failed|filter-process: git-lfs/i.test(message)) {
		return `${fullName} uses Git LFS, and git-lfs is not installed on the computer. Install it (git lfs install), then fetch the repository again.`;
	}
	return message;
}

type InstallationRow = typeof githubInstallation.$inferSelect;

/** The org's live App installation for a repo's owner, when there is one. */
const coveredBy = (installations: InstallationRow[], fullName: string): InstallationRow | undefined => {
	const owner = fullName.split("/")[0]!.toLowerCase();
	return installations.find((i) => i.accountLogin.toLowerCase() === owner && !i.suspendedAt);
};

export interface OrphanedRepo {
	row: RepoRow;
	org: { slug: string; name: string };
	workspaces: { id: string; slug: string; name: string; runnerId: string | null }[];
	/** Title of a live project that still uses it. */
	blockedBy: string | null;
}

/** Repository bookkeeping shared by the routes. */
export class Repos {
	readonly #syncing = new Map<string, Promise<void>>();
	readonly #syncedAt = new Map<string, number>();
	/** Called when a clone or fetch moved the workspace's copy of a repository to a new head (test baselines hook in). */
	readonly headChanged: ((ws: { id: string; orgId: string; runnerId: string | null }, row: RepoRow, head: string) => void)[] = [];
	/** Every fetch of the workspace's copy that succeeded, moved or not: other branches than the base may have moved. */
	readonly synced: ((ws: { id: string; orgId: string; runnerId: string | null }, row: RepoRow) => void)[] = [];
	/** A running clone reported how far it is (`repo.progress`): a project being set up says so in its setup step. */
	readonly progressed: ((workspaceId: string, slug: string) => void)[] = [];

	constructor(private readonly deps: AppDeps) {}

	/** A directory-safe, org-unique name: the repo name, with the owner added on a clash. */
	async freeSlug(orgId: string, fullName: string): Promise<string> {
		const [owner, name] = fullName.toLowerCase().split("/");
		const clean = (s: string) => s.replace(/[^a-z0-9._-]/g, "-").replace(/^[.-]+/, "") || "repo";
		for (const candidate of [clean(name!), `${clean(owner!)}-${clean(name!)}`]) {
			const [clash] = await this.deps.db.select({ id: repo.id }).from(repo).where(and(eq(repo.orgId, orgId), eq(repo.slug, candidate)));
			if (!clash) return candidate;
		}
		return `${clean(name!)}-${Date.now().toString(36)}`;
	}

	/** Connects a repository to the org; a new row records the connection or installation it came through (DM37). */
	async connect(orgId: string, userId: string, info: GithubRepoInfo, via: { connectionId?: string | null; installationId?: string | null } = {}): Promise<RepoRow> {
		const parent = info.fork && info.parent?.full_name ? info.parent.full_name : null;
		const [existing] = await this.deps.db.select().from(repo).where(and(eq(repo.orgId, orgId), eq(repo.fullName, info.full_name)));
		if (existing) {
			// A fork connected before Yard knew forks: connecting it again records what it was forked from.
			if (existing.parent || !parent) return existing;
			const [updated] = await this.deps.db.update(repo).set({ parent }).where(eq(repo.id, existing.id)).returning();
			return updated!;
		}
		const [row] = await this.deps.db
			.insert(repo)
			.values({ orgId, slug: await this.freeSlug(orgId, info.full_name), fullName: info.full_name, cloneUrl: info.clone_url, description: info.description, private: info.private, defaultBranch: info.default_branch, parent, createdBy: userId, addedViaConnectionId: via.connectionId ?? null, addedViaInstallationId: via.installationId ?? null })
			.returning();
		return row!;
	}

	/** A repo mounted in a workspace, by its slug. 404 when it is not mounted there. */
	/**
	 * Refuses when the repository is a read-only reference in this workspace: no worktree of it, nothing written to
	 * one made before it was marked, nothing pushed. Unknown slugs pass (other checks say they are not there).
	 */
	async refuseReadOnly(workspaceId: string, by: { slug: string } | { repoId: string }): Promise<void> {
		const [row] = await this.deps.db
			.select({ fullName: repo.fullName, readOnly: workspaceRepo.readOnly })
			.from(workspaceRepo)
			.innerJoin(repo, eq(repo.id, workspaceRepo.repoId))
			.where(and(eq(workspaceRepo.workspaceId, workspaceId), "slug" in by ? eq(repo.slug, by.slug) : eq(repo.id, by.repoId)));
		if (row?.readOnly) throw readOnlyError(row.fullName);
	}

	async mounted(workspaceId: string, slug: string): Promise<RepoRow> {
		const [row] = await this.deps.db
			.select({ repo })
			.from(workspaceRepo)
			.innerJoin(repo, eq(repo.id, workspaceRepo.repoId))
			.where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(repo.slug, slug)));
		if (!row) throw new RequestError(404, "repo_not_found", "That repository is not in this workspace.");
		return row.repo;
	}

	/**
	 * A token for reading a repo (clone, fetch): the person's own when they
	 * have connected GitHub, otherwise the org's App installation for that
	 * owner. Null for public repos reachable without one.
	 */
	async readToken(orgId: string, userId: string | null, fullName: string): Promise<string | null> {
		const own = userId ? await this.deps.githubUsers.token(userId).catch(() => null) : null;
		if (own) return own;
		const installations = await this.deps.db.select().from(githubInstallation).where(eq(githubInstallation.orgId, orgId));
		const match = coveredBy(installations, fullName);
		if (match && this.deps.github.configured) return this.deps.github.installationToken(match.installationId, readScope([fullName])).catch(() => null);
		return null;
	}

	/** Takes a repo out of a workspace: refuses while a project uses it, removes the clone when the runner is online, forgets the mount. */
	async unmount(ws: { id: string; runnerId: string | null }, row: RepoRow): Promise<void> {
		const { db, links } = this.deps;
		for (const guard of this.deps.repoUnmountGuards) await guard(ws.id, row.id);
		if (ws.runnerId && links.isOnline(ws.runnerId)) {
			await links.call(ws.runnerId, "repo.remove", { workspaceId: ws.id, slug: row.slug }).catch(() => {});
		}
		await db.delete(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.repoId, row.id)));
		// Open Files pages and repository lists drop it.
		this.deps.broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: null, repo: row.slug });
	}

	/**
	 * A repository left the workspace's documents: takes the workspace's copy away, unless one still shows it or a
	 * project works in it. Every document is read (its own, every canvas), whoever may open it; a code excerpt shows the
	 * repository as much as its block does. The runner has to be online for that.
	 */
	async release(ws: { id: string; runnerId: string | null }, row: RepoRow): Promise<{ released: boolean; kept: "in_use" | "on_canvas" | null; message: string | null }> {
		const { db, rooms, links } = this.deps;
		if (!ws.runnerId || !links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer for this workspace is offline, so its documents cannot be read.");
		const sheets = await db.select({ id: canvasSheet.id }).from(canvasSheet).where(eq(canvasSheet.workspaceId, ws.id));
		for (const docId of [docIds.workspace(ws.id), ...sheets.map((sheet) => docIds.sheet(ws.id, sheet.id))]) {
			const shown = await rooms.read(docId, ws.runnerId, (doc) => readBlocks(doc).some((block) => (block.type === "repo" || block.type === "code") && block.repoId === row.id));
			if (shown) return { released: false, kept: "on_canvas", message: null };
		}
		try {
			await this.unmount(ws, row);
		} catch (err) {
			if (err instanceof RequestError && err.code === "repo_in_use") return { released: false, kept: "in_use", message: err.message };
			throw err;
		}
		return { released: true, kept: null, message: null };
	}

	/**
	 * Repos a person connected that only their own GitHub token can read: in
	 * orgs they still belong to, with no App installation for the owner.
	 */
	async orphanedBy(userId: string): Promise<OrphanedRepo[]> {
		const { db } = this.deps;
		const rows = await db
			.select({ repo, org: { slug: org.slug, name: org.name } })
			.from(repo)
			.innerJoin(org, eq(org.id, repo.orgId))
			.innerJoin(orgMember, and(eq(orgMember.orgId, repo.orgId), eq(orgMember.userId, userId)))
			.where(eq(repo.createdBy, userId))
			.orderBy(repo.fullName);
		if (!rows.length) return [];
		const installations = await db.select().from(githubInstallation).where(inArray(githubInstallation.orgId, [...new Set(rows.map((r) => r.repo.orgId))]));
		const orphaned = rows.filter((r) => !coveredBy(installations.filter((i) => i.orgId === r.repo.orgId), r.repo.fullName));
		if (!orphaned.length) return [];
		const ids = orphaned.map((r) => r.repo.id);
		const mounts = await db
			.select({ repoId: workspaceRepo.repoId, id: workspace.id, slug: workspace.slug, name: workspace.name, runnerId: workspace.runnerId })
			.from(workspaceRepo)
			.innerJoin(workspace, eq(workspace.id, workspaceRepo.workspaceId))
			.where(inArray(workspaceRepo.repoId, ids));
		const users = await db
			.select({ repoId: containerRepo.repoId, title: container.title })
			.from(containerRepo)
			.innerJoin(container, eq(container.id, containerRepo.containerId))
			.where(and(inArray(containerRepo.repoId, ids), isNull(container.deletedAt)));
		return orphaned.map((r) => ({
			row: r.repo,
			org: r.org,
			workspaces: mounts.filter((m) => m.repoId === r.repo.id).map(({ id, slug, name, runnerId }) => ({ id, slug, name, runnerId })),
			blockedBy: users.find((u) => u.repoId === r.repo.id)?.title ?? null,
		}));
	}

	/** After someone disconnects GitHub: takes out the repos only their token could reach. Ones a live project still uses stay. */
	async removeOrphaned(userId: string): Promise<{ removed: number; kept: string[] }> {
		let removed = 0;
		const kept: string[] = [];
		for (const item of await this.orphanedBy(userId)) {
			if (item.blockedBy) {
				kept.push(item.row.fullName);
				continue;
			}
			try {
				for (const ws of item.workspaces) {
					await this.unmount(ws, item.row);
					this.deps.broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: null, repo: item.row.slug });
				}
				await this.deps.db.delete(repo).where(eq(repo.id, item.row.id));
				removed++;
			} catch {
				kept.push(item.row.fullName);
			}
		}
		return { removed, kept };
	}

	/**
	 * GitHub access for an agent's turn: an installation token that can only read the repositories mounted in the
	 * workspace, or none. Never a person's own token: a turn can be steered by what it reads (a prompt injection), and
	 * pushing goes through Yard with the pusher's token (`git.push`). Handed to the runner with the turn, never stored.
	 */
	async turnGithub(orgId: string, workspaceId: string): Promise<{ token: string } | undefined> {
		if (!this.deps.github.configured) return undefined;
		const mounted = await this.deps.db.select({ fullName: repo.fullName }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, workspaceId));
		if (mounted.length === 0) return undefined;
		const installations = await this.deps.db.select().from(githubInstallation).where(eq(githubInstallation.orgId, orgId));
		// One token reaches one installation: the one covering the most mounted repositories, scoped to those.
		const byInstallation = new Map<number, string[]>();
		for (const { fullName } of mounted) {
			const match = coveredBy(installations, fullName);
			if (match) byInstallation.set(match.installationId, [...(byInstallation.get(match.installationId) ?? []), fullName]);
		}
		for (const [installationId, fullNames] of [...byInstallation].sort((a, b) => b[1].length - a[1].length)) {
			const token = await this.deps.github.installationToken(installationId, readScope(fullNames)).catch(() => null);
			if (token) return { token };
		}
		return undefined;
	}

	/**
	 * A token for git that a box asked for (`yard worktree fetch`, `yard worktree add`, `yard project create`): the
	 * installation's read-only token for that repository, or none. Never the person's own: the git command runs in the
	 * box, where every process shares one uid and can read it, and an agent steered by what it read may have asked.
	 */
	async boxReadToken(orgId: string, fullName: string): Promise<string | null> {
		return this.readToken(orgId, null, fullName);
	}

	/**
	 * An installation token that may write the contents of one repository, for what Yard does on GitHub when a box asks
	 * (`yard goal project add` making a goal's base branch). Null when no live installation of the org covers it.
	 */
	async installationWriteToken(orgId: string, fullName: string): Promise<string | null> {
		if (!this.deps.github.configured) return null;
		const installations = await this.deps.db.select().from(githubInstallation).where(eq(githubInstallation.orgId, orgId));
		const match = coveredBy(installations, fullName);
		if (!match) return null;
		return this.deps.github.installationToken(match.installationId, { repositories: [fullName], permissions: { contents: "write", metadata: "read" } }).catch(() => null);
	}

	/**
	 * GitHub access for a terminal's shell: what a turn gets (the installation's read-only token for the mounted
	 * repositories), never its opener's own. Every process of the workspace runs as one uid and can read a shell's
	 * environment; pushing goes through Yard with the person's token (`yard git push`, `git.push`).
	 */
	async terminalGithub(orgId: string, workspaceId: string): Promise<{ token: string } | undefined> {
		return this.turnGithub(orgId, workspaceId);
	}

	/**
	 * Clones or fetches on the runner and records how it went: while it runs, when it ended, and since when an error
	 * has been the outcome. Each change is announced (`git.changed`), so the canvas follows without reloading. One at a
	 * time per workspace and repo: a second call waits for the first.
	 */
	sync(ws: { id: string; orgId: string; runnerId: string | null }, given: RepoRow, userId: string | null, opts: { /** A box asked: the installation's token only (`boxReadToken`). */ fromBox?: boolean; /** Called once the attempt is recorded as running (`syncingAt`). */ began?: () => void } = {}): Promise<void> {
		// A follow-up's row carries its checkout's directory as its slug: the clone is the repository's.
		const row = { ...given, slug: mainWorktreeSlug(given.slug) };
		const key = `${ws.id}\n${row.id}`;
		const running = this.#syncing.get(key);
		if (running) return running;
		const done = this.#runSync(ws, row, userId, opts.fromBox ?? false, opts.began).finally(() => {
			opts.began?.();
			this.#syncing.delete(key);
			this.#syncedAt.set(key, Date.now());
		});
		this.#syncing.set(key, done);
		return done;
	}

	/**
	 * "Try again" on a repository whose clone failed or looks stuck: starts a clone or fetch now, and answers once it is
	 * recorded as running. False when this API is running one for it already (that one goes on; a git that stops making
	 * progress is stopped by the runner by itself).
	 */
	async restart(ws: { id: string; orgId: string; runnerId: string | null }, row: RepoRow, userId: string): Promise<boolean> {
		if (this.#syncing.has(`${ws.id}\n${row.id}`)) return false;
		await new Promise<void>((began) => void this.sync(ws, row, userId, { began }).catch(() => {}));
		return true;
	}

	/** Whether the workspace's copy of a repo is being fetched, or was in the last `ms`. */
	syncedWithin(workspaceId: string, repoId: string, ms: number): boolean {
		const key = `${workspaceId}\n${repoId}`;
		return this.#syncing.has(key) || (this.#syncedAt.get(key) ?? 0) > Date.now() - ms;
	}

	async #runSync(ws: { id: string; orgId: string; runnerId: string | null }, row: RepoRow, userId: string | null, fromBox: boolean, began?: () => void): Promise<void> {
		const { db, links, broker } = this.deps;
		const where = and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.repoId, row.id));
		const announce = () => broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: null, repo: row.slug });
		const [before] = await db.select({ branch: workspaceRepo.branch, head: workspaceRepo.head }).from(workspaceRepo).where(where);
		await db.update(workspaceRepo).set({ syncingAt: new Date(), ...(userId ? { syncedBy: userId } : {}) }).where(where);
		announce();
		began?.();
		try {
			if (!ws.runnerId) throw new Error("the workspace has no computer");
			const token = fromBox ? await this.boxReadToken(ws.orgId, row.fullName) : await this.readToken(ws.orgId, userId, row.fullName);
			const result = await links.call(ws.runnerId, "repo.ensure", { workspaceId: ws.id, slug: row.slug, url: row.cloneUrl, auth: token ? { token } : undefined, branch: before?.branch ?? undefined }, { timeoutMs: SYNC_CALL_MS });
			// Usable but incomplete (its Git LFS files were not downloaded): ready, with the warning as its error text.
			await db.update(workspaceRepo).set({ status: "ready", error: result.warning ?? null, errorAt: null, head: result.head, syncingAt: null, checkedAt: new Date() }).where(where);
			// A computer that did not say its default branch leaves the one we know.
			const defaultBranch = result.defaultBranch || row.defaultBranch;
			if (defaultBranch !== row.defaultBranch) await db.update(repo).set({ defaultBranch }).where(eq(repo.id, row.id));
			if (result.head && result.head !== before?.head) for (const hook of this.headChanged) hook(ws, { ...row, defaultBranch }, result.head);
			for (const hook of this.synced) hook(ws, { ...row, defaultBranch });
		} catch (err) {
			const error = cloneError(err instanceof Error ? err.message : String(err), row.fullName).slice(0, 300);
			// The same failure again keeps the time it first happened; anything else starts now.
			const errorAt = sql`case when ${workspaceRepo.status} = 'error' and ${workspaceRepo.error} = ${error} then coalesce(${workspaceRepo.errorAt}, now()) else now() end`;
			await db.update(workspaceRepo).set({ status: "error", error, errorAt, syncingAt: null, checkedAt: new Date() }).where(where);
		}
		this.#progress.delete(`${ws.id}\n${row.slug}`);
		// The start was announced, so the end is too: the repository block stops saying `fetching…`.
		announce();
	}

	/** After a push on GitHub: fetches every workspace that reads the repository at that branch. */
	async syncPushed(fullName: string, branch: string): Promise<void> {
		const { db, links } = this.deps;
		const rows = await db
			.select({ ws: { id: workspace.id, orgId: workspace.orgId, runnerId: workspace.runnerId, createdBy: workspace.createdBy }, row: repo, branch: workspaceRepo.branch })
			.from(workspaceRepo)
			.innerJoin(repo, eq(repo.id, workspaceRepo.repoId))
			.innerJoin(workspace, eq(workspace.id, workspaceRepo.workspaceId))
			.where(and(eq(repo.fullName, fullName), eq(workspaceRepo.status, "ready"), eq(workspace.status, "ready")));
		for (const { ws, row, branch: picked } of rows) {
			if ((picked ?? row.defaultBranch) !== branch || !ws.runnerId || !links.isOnline(ws.runnerId)) continue;
			await this.sync(ws, row, ws.createdBy).catch(() => {});
		}
	}

	/**
	 * Tries again the repositories whose last clone or fetch failed, or whose clone nobody is running any more, on the runners that are online (all of them, or
	 * one that just came back), as the person who last synced each. One already being tried is left alone, and with
	 * `checkedBefore` one tried since then.
	 */
	async retryFailed(runnerId?: string, checkedBefore?: Date): Promise<number> {
		const { db, links } = this.deps;
		const stale = new Date(Date.now() - SYNC_STALE_MS);
		const rows = await db
			.select({ mount: workspaceRepo, repo, ws: { id: workspace.id, orgId: workspace.orgId, runnerId: workspace.runnerId } })
			.from(workspaceRepo)
			.innerJoin(repo, eq(repo.id, workspaceRepo.repoId))
			.innerJoin(workspace, eq(workspace.id, workspaceRepo.workspaceId))
			// A clone nobody is running any more (the API restarted under it) is still `cloning`, and would say so for good:
			// one whose attempt started and went stale. A `cloning` row no attempt started for is not this timer's.
			.where(
				and(
					or(and(eq(workspaceRepo.status, "error"), or(isNull(workspaceRepo.syncingAt), lt(workspaceRepo.syncingAt, stale))), and(eq(workspaceRepo.status, "cloning"), lt(workspaceRepo.syncingAt, stale))),
					isNotNull(workspace.runnerId),
					runnerId ? eq(workspace.runnerId, runnerId) : undefined,
					checkedBefore ? or(isNull(workspaceRepo.checkedAt), lt(workspaceRepo.checkedAt, checkedBefore)) : undefined,
				),
			);
		let tried = 0;
		for (const { mount, repo: row, ws } of rows) {
			const who = mount.syncedBy ?? row.createdBy;
			if (!ws.runnerId || !links.isOnline(ws.runnerId) || !who) continue;
			tried++;
			void this.sync(ws, row, who).catch(() => {});
		}
		return tried;
	}

	#retryTimer: (() => void) | null = null;
	#dailyTimer: (() => void) | null = null;

	/** The last progress each running clone reported (`repo.progress`), by workspace and repository slug. Memory only. */
	readonly #progress = new Map<string, { phase: "receiving" | "resolving" | "checkout" | "lfs"; percent: number; at: Date }>();

	/** Keeps a clone's latest progress and tells the workspace's people. */
	noteProgress(workspaceId: string, slug: string, p: { phase: "receiving" | "resolving" | "checkout" | "lfs"; percent: number }): void {
		this.#progress.set(`${workspaceId}\n${slug}`, { ...p, at: new Date() });
		this.deps.broker.publish(`ws:${workspaceId}`, "repo.progress", { workspaceId, repo: slug, ...p });
		for (const hook of this.progressed) hook(workspaceId, slug);
	}

	/** How far a running clone is, as its runner last said, and when it said it; null when it has not said. */
	progressOf(workspaceId: string, slug: string): { phase: "receiving" | "resolving" | "checkout" | "lfs"; percent: number; at: Date } | null {
		return this.#progress.get(`${workspaceId}\n${slug}`) ?? null;
	}

	/**
	 * How a push of a project's work to one of its repositories authenticates (DM37). Refused for a read-only one; when
	 * the repository (or else the project) says edits need the person's own access, only someone whose own GitHub
	 * account can write may push (403 `github_no_access`, which offers to ask for access). Otherwise the project's push
	 * connection, else the person's own, else the org's Yard App. Commits stay the person's (`actor`).
	 */
	async pushAuth(ws: { id: string; orgId: string }, r: Pick<RepoRow, "id" | "fullName">, actor: { id: string; name: string; email: string }): Promise<{ token: string; via: "connection" | "own" | "app" }> {
		const [link] = await this.deps.db
			.select({ mode: workspaceRepo.mode, readOnly: workspaceRepo.readOnly, connectionId: workspaceRepo.connectionId, needOwn: workspaceRepo.editRequiresOwnAccess, projectNeedOwn: workspace.editRequiresOwnAccess })
			.from(workspaceRepo)
			.innerJoin(workspace, eq(workspace.id, workspaceRepo.workspaceId))
			.where(and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.repoId, r.id)));
		if (!link) throw new RequestError(404, "repo_not_found", "That repository is not in this project.");
		if (link.readOnly || link.mode === "read_only") throw readOnlyError(r.fullName);
		const { githubUsers } = this.deps;
		if (link.needOwn ?? link.projectNeedOwn) {
			const own = await githubUsers.actor(actor).catch(() => null);
			if (!own || !(await this.canWrite(own.token, r.fullName))) throw new RequestError(403, "github_no_access", `Only people whose own GitHub account can write to ${r.fullName} may push to it from this project. Ask for access.`, { repoId: r.id });
			return { token: own.token, via: "own" };
		}
		if (link.connectionId) {
			const as = await githubUsers.pushAs(link.connectionId);
			if (!as) throw new RequestError(412, "github_reconnect", `The GitHub connection this project pushes ${r.fullName} as needs to be renewed.`);
			return { token: as.token, via: "connection" };
		}
		const own = await githubUsers.actor(actor).catch((err: unknown) => err as RequestError);
		if (!(own instanceof Error)) return { token: own.token, via: "own" };
		const app = await this.installationWriteToken(ws.orgId, r.fullName);
		if (app) return { token: app, via: "app" };
		throw own;
	}

	/** Whether a token may push to a repository, as GitHub says (`permissions.push`). */
	async canWrite(token: string, fullName: string): Promise<boolean> {
		const info = await githubRest<{ permissions?: { push?: boolean } }>(this.deps.env, `/repos/${fullName}`, { token }).catch(() => null);
		return !!info?.permissions?.push;
	}

	/** Read-only public repositories are fetched once a day; nobody pushes to them, so no webhook says when they move. */
	async pullPublicDaily(): Promise<number> {
		const rows = await this.deps.db
			.select({ ws: { id: workspace.id, orgId: workspace.orgId, runnerId: workspace.runnerId }, repo })
			.from(workspaceRepo)
			.innerJoin(repo, eq(repo.id, workspaceRepo.repoId))
			.innerJoin(workspace, eq(workspace.id, workspaceRepo.workspaceId))
			.where(and(eq(repo.private, false), or(eq(workspaceRepo.readOnly, true), eq(workspaceRepo.mode, "read_only")), isNull(workspace.archivedAt)));
		let n = 0;
		for (const { ws, repo: row } of rows) {
			if (!ws.runnerId || !this.deps.links.isOnline(ws.runnerId)) continue;
			void this.sync(ws, row, null).catch(() => {});
			n++;
		}
		return n;
	}

	install(): void {
		// A clone's progress goes straight to the workspace's people; the repository list reads the last one.
		this.deps.links.on("repo.progress", async (runnerId, p) => {
			if (!(await this.deps.workspaces.hostedBy(runnerId, p.workspaceId))) return;
			this.noteProgress(p.workspaceId, p.repo, { phase: p.phase, percent: p.percent });
		});
		// A push to a branch a workspace reads moves its copy: the repository block, its excerpts and the explorer follow.
		this.deps.githubWebhook.push((event, payload) => {
			if (event !== "push") return;
			const p = payload as { ref?: string; deleted?: boolean; repository?: { full_name?: string } };
			if (p.deleted || !p.ref?.startsWith("refs/heads/") || !p.repository?.full_name) return;
			// Not awaited: a fetch can take minutes, and GitHub gives up on a webhook after ten seconds.
			void this.syncPushed(p.repository.full_name, p.ref.slice("refs/heads/".length)).catch(() => {});
		});
		this.deps.workspaces.counters.push(async (workspaceId) => {
			const [row] = await this.deps.db.select({ n: count() }).from(workspaceRepo).where(eq(workspaceRepo.workspaceId, workspaceId));
			return { repoCount: row?.n ?? 0 };
		});
		// A failure is not the last word: a runner coming back fetches what failed (often because it went away), and
		// what still fails is tried again now and then.
		this.deps.links.onStatus((runnerId, online) => {
			if (online) void this.retryFailed(runnerId).catch((err) => console.error(JSON.stringify({ tag: "repo_retry_failed", runnerId, error: String(err) })));
		});
		if (this.deps.env.NODE_ENV !== "test") {
			// Not one that was just tried (someone pressed fetch a moment ago).
			this.#retryTimer = this.deps.scheduler.every("repo-retry", RETRY_FAILED_MS, () => this.retryFailed(undefined, new Date(Date.now() - 60_000)));
			this.#dailyTimer = this.deps.scheduler.every("repo-daily-pull", 24 * 60 * 60_000, () => this.pullPublicDaily());
		}
	}

	/** Stops trying failed repositories again, at shutdown. */
	shutdown(): void {
		this.#retryTimer?.();
		this.#retryTimer = null;
		this.#dailyTimer?.();
		this.#dailyTimer = null;
	}
}

/** What every refusal for a read-only repository says. */
export const readOnlyError = (fullName: string) => new RequestError(409, "repo_read_only", `${fullName} is read-only in this workspace. Allow edits on its repository block to change it.`);
