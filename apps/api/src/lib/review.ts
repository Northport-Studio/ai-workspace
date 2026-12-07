/**
 * Review digests of a project's repositories, cached per head. The API never computes one: it asks the runner
 * (`review.digest`, in the box) once per `(base, headSha)` and keeps the result. While that runs the row is `pending`
 * and the page polls. Read ticks are per user and hold only while the change's `contentHash` is the one ticked.
 */
import { compareVersions, RequestError } from "@yard/shared";
import type { ReviewDigest, ReviewState } from "@yard/shared/contract";
import type { RootRef } from "@yard/shared/protocol";
import { setupChecklist } from "@yard/shared/review";
import { and, desc, eq } from "drizzle-orm";
import type { AppDeps } from "../deps.ts";
import { containerRepo, repo, reviewDigest, reviewRead } from "../db/schema/index.ts";
import type { ContainerRow } from "./containers.ts";
import type { WorkspaceScope } from "./workspace-scope.ts";

/** The first runner that has `review.digest`. */
export const REVIEW_RUNNER_VERSION = "0.31.0";
const COMPUTE_TIMEOUT_MS = 5 * 60_000;
/** A pending row older than this whose computation is not running here (the API restarted) is started again. */
const STALE_PENDING_MS = 10 * 60_000;

type DigestRow = typeof reviewDigest.$inferSelect;

export interface ReviewRepoRow {
	repoId: string;
	slug: string;
	name: string;
	base: string;
	prNumber: number | null;
	prUrl: string | null;
}

export class ReviewDigests {
	private readonly running = new Map<string, Promise<void>>();
	/** Called once when a digest becomes ready: the agent's explanations are queued from here (`review-explain.ts`). */
	onReady: ((row: DigestRow, container: ContainerRow) => void) | null = null;

	constructor(private readonly deps: Pick<AppDeps, "db" | "links">) {}

	/** The repositories of a project the digest can be shown for: its worktrees, not read-only clones. */
	async repos(containerId: string): Promise<ReviewRepoRow[]> {
		const rows = await this.deps.db
			.select({ repoId: repo.id, slug: repo.slug, name: repo.fullName, base: containerRepo.base, prNumber: containerRepo.prNumber, prUrl: containerRepo.prUrl })
			.from(containerRepo)
			.innerJoin(repo, eq(repo.id, containerRepo.repoId))
			.where(and(eq(containerRepo.containerId, containerId), eq(containerRepo.mode, "worktree"), eq(containerRepo.dir, "")));
		return rows.sort((a, b) => a.slug.localeCompare(b.slug));
	}

	async repoOf(containerId: string, slug: string | undefined): Promise<{ repos: ReviewRepoRow[]; repo: ReviewRepoRow }> {
		const repos = await this.repos(containerId);
		const picked = slug ? repos.find((r) => r.slug === slug) : repos[0];
		if (!picked) throw new RequestError(404, "repo_not_found", slug ? `This project has no checkout of ${slug}.` : "This project has no repository to review.");
		return { repos, repo: picked };
	}

	/**
	 * The digest for the checkout's current head and this user's ticks on it. A head with no digest starts one and
	 * answers `pending`. With the runner offline, the last digest computed is shown.
	 */
	async state(scope: WorkspaceScope, container: ContainerRow, userId: string, slug: string | undefined): Promise<ReviewState> {
		const { repos, repo: r } = await this.repoOf(container.id, slug);
		const runnerId = scope.workspace.runnerId;
		const online = !!runnerId && this.deps.links.isOnline(runnerId);
		let row: DigestRow | null = null;
		let error: string | null = null;
		if (online) {
			const root: RootRef = { workspaceId: container.workspaceId, scope: "worktree", container: container.slug, repo: r.slug };
			const version = this.deps.links.version(runnerId);
			if (version && compareVersions(version, REVIEW_RUNNER_VERSION) < 0) error = `This workspace's computer (${version}) cannot compute a review digest. Update it to ${REVIEW_RUNNER_VERSION} or later (yard update).`;
			else {
				const status = await this.deps.links.call(runnerId, "git.status", { root }, { timeoutMs: 30_000 }).catch(() => null);
				if (status?.head) row = await this.ensure(container, r, status.head, runnerId, root);
			}
		}
		row ??= await this.latest(container.id, r.repoId);
		const reads = row?.digest ? await this.reads(userId, container.id, r.repoId, row.digest) : {};
		return {
			repo: r.slug,
			repos: repos.map(({ repoId: _id, ...rest }) => rest),
			status: row?.status ?? (error ? "failed" : "pending"),
			digest: row?.digest ?? null,
			explanations: row?.explanations ?? null,
			explaining: row?.explanationStatus === "queued",
			reads,
			error: row?.status === "failed" ? row.error : error,
			computedAt: row?.computedAt?.toISOString() ?? null,
		};
	}

	/** The row for a head, starting the computation when there is none (or a stale pending one). */
	private async ensure(container: ContainerRow, r: ReviewRepoRow, headSha: string, runnerId: string, root: RootRef): Promise<DigestRow> {
		const where = and(eq(reviewDigest.containerId, container.id), eq(reviewDigest.repoId, r.repoId), eq(reviewDigest.base, r.base), eq(reviewDigest.headSha, headSha));
		let [row] = await this.deps.db.select().from(reviewDigest).where(where);
		if (!row) {
			[row] = await this.deps.db.insert(reviewDigest).values({ containerId: container.id, repoId: r.repoId, base: r.base, headSha }).onConflictDoNothing().returning();
			row ??= (await this.deps.db.select().from(reviewDigest).where(where))[0]!;
		}
		const stale = row.status === "pending" && Date.now() - row.updatedAt.getTime() > STALE_PENDING_MS;
		if ((row.status === "pending" && !this.running.has(row.id)) || stale) this.compute(row, container, runnerId, root);
		return row;
	}

	private compute(row: DigestRow, container: ContainerRow, runnerId: string, root: RootRef): void {
		const job = (async () => {
			try {
				const digest = await this.deps.links.call(runnerId, "review.digest", { root, base: row.base }, { timeoutMs: COMPUTE_TIMEOUT_MS });
				// The head may have moved while it ran: the row is for the head it was asked for.
				if (digest.headSha !== row.headSha) throw new Error(`The checkout moved to ${digest.headSha.slice(0, 7)} while the digest ran.`);
				const [ready] = await this.deps.db.update(reviewDigest).set({ status: "ready", digest, baseSha: digest.baseSha, error: null, computedAt: new Date() }).where(eq(reviewDigest.id, row.id)).returning();
				if (ready) this.onReady?.(ready, container);
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				await this.deps.db.update(reviewDigest).set({ status: "failed", error: message.slice(0, 1000) }).where(eq(reviewDigest.id, row.id));
			} finally {
				this.running.delete(row.id);
			}
		})();
		this.running.set(row.id, job);
	}

	/** Waits for the computations started here: for tests. */
	async settled(): Promise<void> {
		await Promise.all([...this.running.values()]);
	}

	private async latest(containerId: string, repoId: string): Promise<DigestRow | null> {
		const [row] = await this.deps.db
			.select()
			.from(reviewDigest)
			.where(and(eq(reviewDigest.containerId, containerId), eq(reviewDigest.repoId, repoId), eq(reviewDigest.status, "ready")))
			.orderBy(desc(reviewDigest.computedAt))
			.limit(1);
		return row ?? null;
	}

	/** This user's ticks that still hold on a digest: change id → when it was read. */
	async reads(userId: string, containerId: string, repoId: string, digest: ReviewDigest): Promise<Record<string, string>> {
		const rows = await this.deps.db.select().from(reviewRead).where(and(eq(reviewRead.userId, userId), eq(reviewRead.containerId, containerId), eq(reviewRead.repoId, repoId)));
		const hashes = new Map(digest.changes.map((c) => [c.id, c.contentHash]));
		const out: Record<string, string> = {};
		for (const row of rows) if (hashes.get(row.changeId) === row.contentHash) out[row.changeId] = row.readAt.toISOString();
		return out;
	}

	/** Ticks a change for one user. Only the user's own request reaches here; nothing else writes this table. */
	async markRead(userId: string, containerId: string, slug: string | undefined, changeId: string, contentHash: string): Promise<void> {
		const { repo: r } = await this.repoOf(containerId, slug);
		await this.deps.db
			.insert(reviewRead)
			.values({ userId, containerId, repoId: r.repoId, changeId, contentHash })
			.onConflictDoUpdate({ target: [reviewRead.userId, reviewRead.containerId, reviewRead.repoId, reviewRead.changeId], set: { contentHash, readAt: new Date() } });
	}

	async clearRead(userId: string, containerId: string, slug: string | undefined, changeId: string): Promise<void> {
		const { repo: r } = await this.repoOf(containerId, slug);
		await this.deps.db.delete(reviewRead).where(and(eq(reviewRead.userId, userId), eq(reviewRead.containerId, containerId), eq(reviewRead.repoId, r.repoId), eq(reviewRead.changeId, changeId)));
	}

	/** "Before you deploy" of the last digest as a Markdown checklist. */
	async checklist(container: ContainerRow, slug: string | undefined): Promise<string> {
		const { repo: r } = await this.repoOf(container.id, slug);
		const row = await this.latest(container.id, r.repoId);
		if (!row?.digest) throw new RequestError(409, "digest_not_ready", "The review digest is not ready yet.");
		return setupChecklist(row.digest.setup, `Before you deploy ${r.name}${r.prNumber ? ` #${r.prNumber}` : ""} (${row.headSha.slice(0, 7)})`);
	}
}
