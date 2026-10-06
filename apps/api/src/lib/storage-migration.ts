import { RequestError } from "@yard/shared";
import { and, eq, inArray } from "drizzle-orm";
import { storageBucket, storageMigration, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { isPrivateOrg } from "./private-content.ts";
import type { BucketConfig } from "./s3-presign.ts";
import { keys, MIGRATING_URL_SECONDS, RUNNER_URL_SECONDS } from "./storage.ts";

export type MigrationRow = typeof storageMigration.$inferSelect;

/**
 * Moving a workspace's files from one bucket to another. The API copies the
 * objects through signed URLs (a runner never holds bucket keys), then, for a
 * final catch-up copy, refuses the runner new upload URLs and waits until
 * every URL it was given has expired (they live at most two minutes while a
 * move runs), copies again, switches the pin in one statement and asks the
 * runner to sync. Anything that fails leaves the workspace on its old bucket;
 * the old copy is kept. A move cut off by a restart starts its copy again
 * (copying an object twice is harmless).
 */
export class StorageMigrations {
	private readonly running = new Set<string>();
	/**
	 * How long the catch-up waits for URLs handed out before it to expire: a runner's sync URLs live
	 * `RUNNER_URL_SECONDS`, and the move may have started just after one was issued. Tests shorten it.
	 */
	drainMs = (RUNNER_URL_SECONDS + 10) * 1000;
	/** How long the final pause waits for the short URLs handed out while the move ran (`MIGRATING_URL_SECONDS`). */
	pauseMs = (MIGRATING_URL_SECONDS + 5) * 1000;

	constructor(private readonly deps: AppDeps) {}

	/** After a restart: moves that were under way carry on. */
	async resume(): Promise<void> {
		const rows = await this.deps.db.select().from(storageMigration).where(inArray(storageMigration.state, ["copying", "catchup"]));
		for (const row of rows) void this.run(row);
	}

	/** One process runs a move (several API processes all resume at boot): the one that gets its lock. */
	private run(row: MigrationRow): Promise<void> {
		return this.deps.cluster.leader(`storage-move:${row.id}`, () => this.#run(row)).catch(() => {});
	}

	async current(workspaceId: string): Promise<MigrationRow | null> {
		const rows = await this.deps.db.select().from(storageMigration).where(eq(storageMigration.workspaceId, workspaceId));
		return rows.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())[0] ?? null;
	}

	async start(ws: typeof workspace.$inferSelect, toBucketId: string, by: string): Promise<MigrationRow> {
		const { db, storage } = this.deps;
		if (ws.storageBucketId === toBucketId) throw new RequestError(409, "same_bucket", "The workspace is already in that bucket.");
		// The copy below goes through this process: every file of the workspace. A private org's never does
		// (docs/security.md → Private mode); moving it on its runner is not built yet (docs/roadmap.md, 186).
		if (await isPrivateOrg(db, ws.orgId)) throw new RequestError(409, "private_runner", "This workspace keeps its content on its runner, so Yard cannot move its files between buckets. Copy them with your bucket provider's tools instead.");
		const choice = (await storage.choices(ws.orgId)).find((b) => b.id === toBucketId);
		if (!choice) throw new RequestError(404, "not_found", "No such bucket for this organization.");
		const active = await this.current(ws.id);
		if (active && (active.state === "copying" || active.state === "catchup")) throw new RequestError(409, "storage_migrating", "This workspace is already moving.");
		if (!(await storage.configOf(choice))) throw new RequestError(409, "bucket_unusable", "That bucket has no usable keys.");
		const [row] = await db.insert(storageMigration).values({ workspaceId: ws.id, fromBucketId: ws.storageBucketId, toBucketId, state: "copying", startedBy: by }).returning();
		void this.run(row!);
		return row!;
	}

	async #run(row: MigrationRow): Promise<void> {
		if (this.running.has(row.workspaceId)) return;
		this.running.add(row.workspaceId);
		const { db, storage } = this.deps;
		const set = (values: Partial<MigrationRow>) => db.update(storageMigration).set(values).where(eq(storageMigration.id, row.id));
		try {
			const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
			if (!ws) throw new Error("the workspace is gone");
			const from = row.fromBucketId ? await this.bucket(row.fromBucketId) : await storage.resolve({ orgId: ws.orgId, workspaceId: ws.id });
			const to = await this.bucket(row.toBucketId);
			if (!from) throw new Error("the current bucket cannot be read (missing keys)");
			if (!to) throw new Error("the new bucket has no usable keys");
			const prefix = keys.workspacePrefix(ws.orgId, ws.id);

			await set({ state: "copying" });
			await this.copyAll(from, to, prefix, async (copied, total) => void (await set({ copied, total })));
			// URLs handed out before the move live up to RUNNER_URL_SECONDS; uploads go on meanwhile, with short URLs.
			const waited = Date.now() - row.startedAt.getTime();
			if (waited < this.drainMs) await new Promise((resolve) => setTimeout(resolve, this.drainMs - waited));

			// Final catch-up: no new upload URLs; wait out the short ones; copy what changed meanwhile.
			await set({ state: "catchup" });
			await new Promise((resolve) => setTimeout(resolve, this.pauseMs));
			await this.copyAll(from, to, prefix, async (copied, total) => void (await set({ copied, total })));

			await db.transaction(async (tx) => {
				await tx.update(workspace).set({ storageBucketId: row.toBucketId }).where(eq(workspace.id, ws.id));
				await tx.update(storageMigration).set({ state: "done", finishedAt: new Date(), error: null }).where(eq(storageMigration.id, row.id));
			});
			// The runner uploads anything newer than what it last pushed, now to the new bucket.
			if (ws.runnerId && this.deps.links.isOnline(ws.runnerId)) await this.deps.links.call(ws.runnerId, "sync.now", { workspaceId: ws.id }).catch(() => {});
		} catch (err) {
			await set({ state: "failed", finishedAt: new Date(), error: err instanceof Error ? err.message : String(err) });
			console.error(JSON.stringify({ tag: "storage_migration_failed", workspaceId: row.workspaceId, error: String(err) }));
		} finally {
			this.running.delete(row.workspaceId);
		}
	}

	private async bucket(id: string): Promise<BucketConfig | null> {
		const [row] = await this.deps.db.select().from(storageBucket).where(eq(storageBucket.id, id));
		return row ? this.deps.storage.configOf(row) : null;
	}

	private async copyAll(from: BucketConfig, to: BucketConfig, prefix: string, progress: (copied: number, total: number) => Promise<void>): Promise<void> {
		const { storage } = this.deps;
		const all = await storage.list("", prefix, from);
		let copied = 0;
		await progress(0, all.length);
		for (const key of all) {
			const got = await fetch(storage.signIn(from, "GET", key));
			if (!got.ok) throw new Error(`reading ${key} answered ${got.status}`);
			// The content type comes along (the bucket serves it). The body is read whole: a presigned PUT needs its
			// length up front, and S3 refuses a chunked upload.
			const type = got.headers.get("content-type");
			const put = await fetch(storage.signIn(to, "PUT", key), { method: "PUT", body: await got.arrayBuffer(), headers: type ? { "content-type": type } : {} });
			if (!put.ok) throw new Error(`writing ${key} answered ${put.status}`);
			copied++;
			if (copied % 25 === 0 || copied === all.length) await progress(copied, all.length);
		}
	}
}

/** Which workspaces are on a bucket (a bucket in use cannot be removed). */
export async function workspacesOn(deps: AppDeps, bucketId: string): Promise<number> {
	return (await deps.db.select({ id: workspace.id }).from(workspace).where(and(eq(workspace.storageBucketId, bucketId)))).length;
}
