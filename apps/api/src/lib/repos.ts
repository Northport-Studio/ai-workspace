import { RequestError } from "@yard/shared";
import type { Repo } from "@yard/shared/contract";
import { and, count, eq } from "drizzle-orm";
import { githubInstallation, repo, workspaceRepo } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";

export type RepoRow = typeof repo.$inferSelect;

export const toRepo = (row: RepoRow): Repo => ({
	id: row.id,
	slug: row.slug,
	fullName: row.fullName,
	description: row.description,
	private: row.private,
	defaultBranch: row.defaultBranch,
	createdAt: row.createdAt.toISOString(),
});

export interface GithubRepoInfo {
	full_name: string;
	description: string | null;
	private: boolean;
	default_branch: string;
	clone_url: string;
}

/** Repository bookkeeping shared by the routes. */
/** Git's own words for a clone that was refused, turned into what to do about it. */
export function cloneError(message: string, fullName: string): string {
	if (/could not read Username|Authentication failed|terminal prompts disabled|Repository not found|returned error: 40[134]/i.test(message)) {
		return `GitHub would not let Yard read ${fullName}. Connect your GitHub account (Account → GitHub), or install the Yard GitHub App for its owner (Settings → Repositories), then try again.`;
	}
	return message;
}

export class Repos {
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

	async connect(orgId: string, userId: string, info: GithubRepoInfo): Promise<RepoRow> {
		const [existing] = await this.deps.db.select().from(repo).where(and(eq(repo.orgId, orgId), eq(repo.fullName, info.full_name)));
		if (existing) return existing;
		const [row] = await this.deps.db
			.insert(repo)
			.values({ orgId, slug: await this.freeSlug(orgId, info.full_name), fullName: info.full_name, cloneUrl: info.clone_url, description: info.description, private: info.private, defaultBranch: info.default_branch, createdBy: userId })
			.returning();
		return row!;
	}

	/** A repo mounted in a workspace, by its slug. 404 when it is not mounted there. */
	async mounted(workspaceId: string, slug: string): Promise<RepoRow> {
		const [row] = await this.deps.db
			.select({ repo })
			.from(workspaceRepo)
			.innerJoin(repo, eq(repo.id, workspaceRepo.repoId))
			.where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(repo.slug, slug)));
		if (!row) throw new RequestError(404, "repo_not_found", "That repository is not mounted in this workspace.");
		return row.repo;
	}

	/**
	 * A token for reading a repo (clone, fetch): the person's own when they
	 * have connected GitHub, otherwise the org's App installation for that
	 * owner. Null for public repos reachable without one.
	 */
	async readToken(orgId: string, userId: string, fullName: string): Promise<string | null> {
		const own = await this.deps.githubUsers.token(userId).catch(() => null);
		if (own) return own;
		const owner = fullName.split("/")[0]!.toLowerCase();
		const installations = await this.deps.db.select().from(githubInstallation).where(eq(githubInstallation.orgId, orgId));
		const match = installations.find((i) => i.accountLogin.toLowerCase() === owner && !i.suspendedAt);
		if (match && this.deps.github.configured) return this.deps.github.installationToken(match.installationId).catch(() => null);
		return null;
	}

	/** Clones or fetches on the runner, in the background, and records how it went. */
	async sync(ws: { id: string; orgId: string; runnerId: string | null }, row: RepoRow, userId: string): Promise<void> {
		const { db, links, broker } = this.deps;
		const where = and(eq(workspaceRepo.workspaceId, ws.id), eq(workspaceRepo.repoId, row.id));
		try {
			if (!ws.runnerId) throw new Error("the workspace has no runner");
			const token = await this.readToken(ws.orgId, userId, row.fullName);
			const [mounted] = await db.select({ branch: workspaceRepo.branch }).from(workspaceRepo).where(where);
			const result = await links.call(ws.runnerId, "repo.ensure", { workspaceId: ws.id, slug: row.slug, url: row.cloneUrl, auth: token ? { token } : undefined, branch: mounted?.branch ?? undefined }, { timeoutMs: 20 * 60_000 });
			await db.update(workspaceRepo).set({ status: "ready", error: null, head: result.head }).where(where);
			if (result.defaultBranch !== row.defaultBranch) await db.update(repo).set({ defaultBranch: result.defaultBranch }).where(eq(repo.id, row.id));
		} catch (err) {
			await db.update(workspaceRepo).set({ status: "error", error: cloneError(err instanceof Error ? err.message : String(err), row.fullName).slice(0, 300) }).where(where);
		}
		broker.publish(`ws:${ws.id}`, "git.changed", { workspaceId: ws.id, container: null, repo: row.slug });
	}

	install(): void {
		this.deps.workspaces.counters.push(async (workspaceId) => {
			const [row] = await this.deps.db.select({ n: count() }).from(workspaceRepo).where(eq(workspaceRepo.workspaceId, workspaceId));
			return { repoCount: row?.n ?? 0 };
		});
	}
}
