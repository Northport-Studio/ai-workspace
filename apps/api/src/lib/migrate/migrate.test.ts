/** The data migration framework (plan D, DM1): idempotent, resumable, and run once at a time. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { dataMigration } from "../../db/schema/index.ts";
import type { Env } from "../../env.ts";
import { createTestApp, type TestApp } from "../../testing/harness.ts";
import { Cluster } from "../cluster/cluster.ts";
import { DataMigrations } from "./index.ts";
import type { MigrationJob } from "./registry.ts";
import { resetFailed, runJob } from "./run.ts";

let t: TestApp;
beforeAll(async () => {
	t = await createTestApp();
});
afterAll(() => t.close());

/** A job over `total` units that records each unit it does, and fails once at `failAt` if given. */
function countingJob(name: string, total: number, failAt?: number): MigrationJob & { did: number[]; runs: number } {
	let failed = false;
	const job = {
		name,
		scope: "global" as const,
		did: [] as number[],
		runs: 0,
		scopes: async () => [null],
		async run({ done, progress }: Parameters<MigrationJob["run"]>[0]) {
			job.runs++;
			for (let i = done; i < total; i++) {
				if (i === failAt && !failed) {
					failed = true;
					throw new Error(`stopped at ${i}`);
				}
				job.did.push(i);
				await progress(i + 1, total);
			}
		},
	};
	return job;
}

const rowOf = async (name: string) => (await t.deps.db.select().from(dataMigration).where(eq(dataMigration.name, name)))[0]!;

describe("runJob", () => {
	test("a finished job is not run again", async () => {
		const job = countingJob("count-twice", 3);
		expect(await runJob(t.deps, job, null, "api_a")).toBe("done");
		expect(await runJob(t.deps, job, null, "api_a")).toBe("skipped");
		expect(job.runs).toBe(1);
		expect(job.did).toEqual([0, 1, 2]);
		const row = await rowOf("count-twice");
		expect(row.state).toBe("done");
		expect(row.progress).toEqual({ done: 3, total: 3 });
		expect(row.leaseOwner).toBeNull();
	});

	test("a failed job resumes where it got to", async () => {
		const job = countingJob("resume", 5, 3);
		expect(await runJob(t.deps, job, null, "api_a")).toBe("failed");
		const failed = await rowOf("resume");
		expect(failed.state).toBe("failed");
		expect(failed.error).toBe("stopped at 3");
		expect(failed.progress).toEqual({ done: 3, total: 5 });
		expect(await runJob(t.deps, job, null, "api_a")).toBe("done");
		// Units 0–2 were done once; the rerun started at 3.
		expect(job.did).toEqual([0, 1, 2, 3, 4]);
		expect((await rowOf("resume")).attempt).toBe(2);
	});

	test("after too many attempts only a person's retry starts it again", async () => {
		const job: MigrationJob = { name: "always-fails", scope: "org", scopes: async () => ["org_x"], run: async () => {
			throw new Error("no");
		} };
		expect(await runJob(t.deps, job, "org_x", "api_a", { maxAttempts: 1 })).toBe("failed");
		expect(await runJob(t.deps, job, "org_x", "api_a", { maxAttempts: 1 })).toBe("skipped");
		expect(await resetFailed(t.deps, "org_x")).toBe(1);
		const row = await rowOf("always-fails");
		expect(row.state).toBe("pending");
		expect(row.attempt).toBe(0);
	});

	test("two instances that reach a job together run it once", async () => {
		let running = 0;
		let runs = 0;
		const job: MigrationJob = {
			name: "race",
			scope: "global",
			scopes: async () => [null],
			async run() {
				running++;
				runs++;
				expect(running).toBe(1);
				await Bun.sleep(30);
				running--;
			},
		};
		const outcomes = await Promise.all([runJob(t.deps, job, null, "api_a"), runJob(t.deps, job, null, "api_b"), runJob(t.deps, job, null, "api_c")]);
		expect(runs).toBe(1);
		expect(outcomes.filter((o) => o === "done")).toHaveLength(1);
		expect(outcomes.filter((o) => o === "skipped")).toHaveLength(2);
	});

	test("a job held by a process that died is taken over once its lease lapses", async () => {
		const job = countingJob("lapsed", 2);
		const row = await (async () => {
			await t.deps.db.insert(dataMigration).values({ name: "lapsed", scopeKind: "global", scopeId: null, state: "running", attempt: 1, leaseOwner: "api_dead", leaseUntil: new Date(Date.now() + 60_000) });
			return rowOf("lapsed");
		})();
		expect(await runJob(t.deps, job, null, "api_a")).toBe("skipped");
		await t.deps.db.update(dataMigration).set({ leaseUntil: sql`now() - interval '1 second'` }).where(eq(dataMigration.id, row.id));
		expect(await runJob(t.deps, job, null, "api_a")).toBe("done");
		expect(job.did).toEqual([0, 1]);
	});
});

describe("DataMigrations", () => {
	test("a pass runs every job for every scope, and a second pass writes nothing", async () => {
		const a = countingJob("pass-a", 2);
		const b: MigrationJob & { seen: (string | null)[] } = { name: "pass-b", scope: "org", seen: [], scopes: async () => ["org_1", "org_2"], run: async ({ scopeId }) => void b.seen.push(scopeId) };
		const migrations = new DataMigrations(t.deps, [a, b]);
		expect(await migrations.run()).toEqual({ done: 3, failed: 0, skipped: 0 });
		expect(await migrations.run()).toEqual({ done: 0, failed: 0, skipped: 3 });
		expect(b.seen.sort()).toEqual(["org_1", "org_2"]);
		expect(a.runs).toBe(1);
	});

	test("under the cluster lock, one process of the group runs a pass at a time", async () => {
		const env = { ...t.env, CLUSTER: "memory", CLUSTER_GROUP: "migrate-test" } as Env;
		let runs = 0;
		const job: MigrationJob = {
			name: "locked",
			scope: "global",
			scopes: async () => [null],
			async run() {
				runs++;
				await Bun.sleep(30);
			},
		};
		const one = new DataMigrations({ ...t.deps, cluster: new Cluster(env, t.deps.db, Buffer.alloc(32)) }, [job]);
		const two = new DataMigrations({ ...t.deps, cluster: new Cluster(env, t.deps.db, Buffer.alloc(32)) }, [job]);
		const [r1, r2] = await Promise.all([one.run(), two.run()]);
		expect(runs).toBe(1);
		// The process that did not get the lock did nothing at all, not even look at the row.
		expect(r1.done + r2.done).toBe(1);
		expect(r1.skipped + r2.skipped).toBe(0);
	});

	// On Postgres `Cluster.leader` is `pg_try_advisory_xact_lock`; PGlite has one session (a lock there is always
	// re-entrant, and a query beside the lock's transaction waits for it), so a process that loses the lock is stood in for.
	test("a process that does not get the advisory lock touches nothing", async () => {
		const names: string[] = [];
		const job = countingJob("not-leader", 1);
		const cluster = Object.assign(Object.create(t.deps.cluster) as Cluster, { leader: async (name: string) => void names.push(name) });
		expect(await new DataMigrations({ ...t.deps, cluster }, [job]).run()).toEqual({ done: 0, failed: 0, skipped: 0 });
		expect(names).toEqual(["data-migrate"]);
		expect(job.runs).toBe(0);
		expect(await t.deps.db.select().from(dataMigration).where(eq(dataMigration.name, "not-leader"))).toEqual([]);
	});
});
