/** Plan W's data jobs (W47): each writes once, marks what it wrote, and a second run writes nothing new. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { agentUsage, dataMigration, inboxEntry, inboxThread, notification, run } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { wInboxJob, wRunsBackfillJob } from "./jobs/w-work.ts";
import { JOBS } from "./registry.ts";

let t: TestApp;
let owner: TestUser;
let orgId: string;
let ws: string;
beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@wjobs.dev");
	orgId = await t.createOrg(owner, "WJobs");
	ws = await t.addWorkspace(orgId, owner, { slug: "alpha", name: "Alpha" });
});
afterAll(() => t.close());

const go = (job: typeof wInboxJob, scopeId: string | null) => job.run({ deps: t.deps, scopeId, done: 0, progress: async () => {} });

describe("W data jobs", () => {
	test("are registered", () => {
		const names = JOBS.map((j) => j.name);
		for (const n of ["w-items-derive", "w-relations", "w-item-queue", "w-inbox", "w-runs-backfill"]) expect(names).toContain(n);
	});

	test("w-inbox: a notification becomes one thread and entry, read state kept, twice is once", async () => {
		const readAt = new Date("2026-12-01T10:00:00Z");
		const [n] = await t.deps.db.insert(notification).values({ userId: owner.id, workspaceId: ws, kind: "done", title: "Agent finished", body: "All green", href: "/x", readAt }).returning();
		await go(wInboxJob, null);
		await go(wInboxJob, null);
		const threads = await t.deps.db.select().from(inboxThread).where(eq(inboxThread.migratedFrom, `notification:${n!.id}`));
		expect(threads).toHaveLength(1);
		expect([threads[0]!.orgId, threads[0]!.source, threads[0]!.subject]).toEqual([orgId, "agent", "Agent finished"]);
		const entries = await t.deps.db.select().from(inboxEntry).where(eq(inboxEntry.threadId, threads[0]!.id));
		expect(entries.map((e) => [e.userId, e.readAt?.toISOString()])).toEqual([[owner.id, readAt.toISOString()]]);
	});

	test("w-runs-backfill: recent agent turns become runs once; only projects item-merge finished are scopes", async () => {
		const [u] = await t.deps.db.insert(agentUsage).values({ orgId, workspaceId: ws, userId: owner.id, provider: "claude", accountKind: "signin", durationMs: 5000, ok: "error" }).returning();
		expect(await wRunsBackfillJob.scopes(t.deps)).not.toContain(ws);
		await t.deps.db.insert(dataMigration).values({ name: "item-merge", scopeKind: "project", scopeId: ws, state: "done" } as never);
		expect(await wRunsBackfillJob.scopes(t.deps)).toContain(ws);
		await go(wRunsBackfillJob, ws);
		await go(wRunsBackfillJob, ws);
		const rows = await t.deps.db.select().from(run).where(eq(run.sourceId, u!.id));
		expect(rows).toHaveLength(1);
		expect([rows[0]!.kind, rows[0]!.status, rows[0]!.durationMs, rows[0]!.migratedFrom]).toEqual(["agent", "failed", 5000, `agent_usage:${u!.id}`]);
	});
});
