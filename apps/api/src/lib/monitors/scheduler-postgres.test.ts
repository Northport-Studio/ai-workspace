/**
 * The flow scheduler on a real Postgres with two API processes (`CLUSTER=postgres`): advisory locks, `FOR UPDATE
 * SKIP LOCKED` and the unique (flow, slot) run row. Opt-in, because it needs a Postgres server: set `TEST_DATABASE_URL`
 * (`yard pg start` prints one), e.g. `TEST_DATABASE_URL=postgres://… bun test scheduler-postgres`. It runs on a fresh
 * database of its own on that server, dropped afterwards.
 * Without a runner every run is inconclusive (`runner_offline`), which is all this needs: one run row per slot.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { DEFAULT_ALERT_SETTINGS, FlowStep } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { flow, flowRun, org, user, workspace } from "../../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../../db/schema/monitors.ts";
import { bootApi, type RunningApi } from "../../index.ts";
import { loadEnv } from "../../env.ts";
import { createTestDatabase, testServerUrl, type TestDatabase } from "../../testing/database.ts";

const apis: RunningApi[] = [];
let database: TestDatabase | undefined;
let flowId = "";

describe.skipIf(!testServerUrl())("scheduler on Postgres with two API processes", () => {
	beforeAll(async () => {
		database = await createTestDatabase();
		const url = database.url;
		for (let i = 0; i < 2; i++) {
			const probe = Bun.serve({ port: 0, fetch: () => new Response() });
			const port = probe.port!;
			await probe.stop(true);
			apis.push(
				await bootApi({
					port,
					env: loadEnv({ NODE_ENV: "test", DATABASE_URL: url, CLUSTER: "postgres", INTERNAL_URL: `http://localhost:${port}`, PUBLIC_API_URL: `http://localhost:${port}`, MASTER_KEY: Buffer.alloc(32, 3).toString("base64"), WEB_ORIGINS: "http://localhost:5173" }),
				}),
			);
		}
		const { db } = apis[0]!.deps;
		const [u] = await db.insert(user).values({ email: `sched-${crypto.randomUUID()}@northport.dev`, name: "Sched", passwordHash: "x" }).returning();
		const [o] = await db.insert(org).values({ slug: `sched-${crypto.randomUUID().slice(0, 8)}`, name: "Sched" }).returning();
		const [ws] = await db.insert(workspace).values({ orgId: o!.id, slug: "sched", name: "Sched", status: "ready", createdBy: u!.id }).returning();
		const [f] = await db
			.insert(flow)
			.values({ orgId: o!.id, workspaceId: ws!.id, name: "Every minute", steps: [FlowStep.parse({ id: "s", name: "Health", method: "GET", url: "https://example.com" })], schedule: "1m", active: true, nextRunAt: new Date(Date.now() - 1000), webhookToken: crypto.randomUUID(), alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE })
			.returning();
		flowId = f!.id;
	});
	afterAll(async () => {
		for (const api of apis) await api.stop();
		await database?.drop();
	});

	test("each slot runs once, though both processes tick for it at the same time, and the next slot is a minute on", async () => {
		const { db } = apis[0]!.deps;
		for (let slot = 0; slot < 3; slot++) {
			if (slot > 0) await db.update(flow).set({ nextRunAt: new Date(Date.now() - 1000) }).where(eq(flow.id, flowId));
			// Each process ticks three times at once, as their timers would if they fired together.
			await Promise.all(apis.flatMap((api) => [0, 1, 2].map(() => api.deps.cluster.leader("monitors", async () => void (await Promise.all(await api.deps.monitors.flows.tick()))))));
			await Promise.all(apis.flatMap((api) => [...api.deps.monitors.flows.pending]));
			const runs = await db.select().from(flowRun).where(eq(flowRun.flowId, flowId));
			expect(runs).toHaveLength(slot + 1);
			const [row] = await db.select().from(flow).where(eq(flow.id, flowId));
			expect(row!.nextRunAt!.getTime() - Date.now()).toBeGreaterThan(55_000);
		}
		const runs = await db.select().from(flowRun).where(eq(flowRun.flowId, flowId));
		expect(runs.every((r) => r.status === "inconclusive" && r.reason === "runner_offline")).toBe(true);
	}, 60_000);
});
