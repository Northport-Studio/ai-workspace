/**
 * Cron monitors: a job's pings pair into executions, a missed schedule turns the monitor late after its grace and
 * alerts once, a ping after that alerts recovery, and a run past its limit is stuck. No runner is involved.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { cronMonitor, monitorAlert, workspace } from "../db/schema/index.ts";
import { isSlowRun, pairTerminal } from "../lib/monitors/cron.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let id: string;
let token: string;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "ops", name: "Ops", status: "ready", createdBy: alex.id }).returning();
	wsId = ws!.id;
});
afterAll(() => t.close());

const events = async () => (await t.deps.db.select().from(monitorAlert).where(eq(monitorAlert.monitorId, id))).map((a) => a.event);

describe("cron monitors", () => {
	test("creating one gives a ping URL to editors", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/monitors/cron`, { name: "Nightly backup", schedule: "*/5 * * * *", graceSeconds: 60, maxRuntimeSeconds: 120 });
		expect(res.status).toBe(200);
		const body = (await res.json()) as { id: string; pingToken: string; pingUrl: string; status: string };
		({ id, pingToken: token } = body);
		expect(body.pingUrl).toEndWith(`/v1/ping/${token}`);
		expect(body.status).toBe("new");
	});

	test("a start ping and then a success ping record one paired execution with its duration", async () => {
		expect((await t.request(`/v1/ping/${token}/start`, { method: "POST" })).status).toBe(200);
		await Bun.sleep(30);
		expect((await t.request(`/v1/ping/${token}`, { method: "GET" })).status).toBe(200);
		const { executions } = (await (await alex.get(`/v1/monitors/cron/${id}/executions`)).json()) as { executions: { status: string; durationMs: number }[] };
		expect(executions).toHaveLength(1);
		expect(executions[0]!.status).toBe("succeeded");
		expect(executions[0]!.durationMs).toBeGreaterThanOrEqual(25);
		const pings = (await (await alex.get(`/v1/monitors/cron/${id}/pings`)).json()) as { pings: { kind: string }[] };
		expect(pings.pings.map((p) => p.kind)).toEqual(["success", "start"]);
		expect(((await (await alex.get(`/v1/monitors/cron/${id}`)).json()) as { status: string }).status).toBe("healthy");
	});

	test("an unknown token is a 404, and a duration in the body is taken", async () => {
		expect((await t.request("/v1/ping/no-such-token-0000000000", { method: "POST" })).status).toBe(404);
		expect((await t.request(`/v1/ping/${token}`, { method: "POST", json: { durationMs: 4200 } })).status).toBe(200);
		const { executions } = (await (await alex.get(`/v1/monitors/cron/${id}/executions`)).json()) as { executions: { durationMs: number }[] };
		expect(executions[0]!.durationMs).toBe(4200);
	});

	test("a missed schedule turns it late after the grace period, with one alert; the next ping alerts recovery", async () => {
		const [row] = await t.deps.db.select().from(cronMonitor).where(eq(cronMonitor.id, id));
		const expected = row!.nextExpectedAt!;
		// Within the grace period nothing happens.
		expect(await t.deps.monitors.cron.check(new Date(expected.getTime() + 30_000))).toEqual({ late: 0, stuck: 0 });
		expect(await t.deps.monitors.cron.check(new Date(expected.getTime() + 61_000))).toEqual({ late: 1, stuck: 0 });
		expect(await t.deps.monitors.cron.check(new Date(expected.getTime() + 600_000))).toEqual({ late: 0, stuck: 0 });
		expect(((await (await alex.get(`/v1/monitors/cron/${id}`)).json()) as { status: string }).status).toBe("late");
		expect(await events()).toEqual(["late"]);
		const inbox = (await (await alex.get("/v1/notifications")).json()) as { notifications: { kind: string; title: string }[] };
		expect(inbox.notifications.some((n) => n.kind === "monitor" && n.title === "Nightly backup is late")).toBe(true);
		await t.request(`/v1/ping/${token}`, { method: "POST" });
		expect((await events()).sort()).toEqual(["late", "recovered"]);
	});

	test("a run past its runtime limit is stuck", async () => {
		await t.request(`/v1/ping/${token}/start`, { method: "POST" });
		expect(await t.deps.monitors.cron.check(new Date(Date.now() + 121_000))).toMatchObject({ stuck: 1 });
		const { executions } = (await (await alex.get(`/v1/monitors/cron/${id}/executions`)).json()) as { executions: { status: string }[] };
		expect(executions[0]!.status).toBe("stuck");
	});

	test("the retention sweep deletes pings and finished executions past 30 days, and only those", async () => {
		const later = (days: number) => new Date(Date.now() + days * 86_400_000);
		const pings = async () => ((await (await alex.get(`/v1/monitors/cron/${id}/pings`)).json()) as { pings: unknown[] }).pings;
		const executions = async () => ((await (await alex.get(`/v1/monitors/cron/${id}/executions`)).json()) as { executions: unknown[] }).executions;
		await t.deps.monitors.cron.sweep(later(29));
		expect((await pings()).length).toBeGreaterThan(0);
		await t.deps.monitors.cron.sweep(later(31));
		expect(await pings()).toEqual([]);
		expect(await executions()).toEqual([]);
		// Flow runs are swept the same way; there are none here.
		expect(await t.deps.monitors.flows.sweep(later(31))).toBe(0);
	});
});

describe("pairing and slow runs", () => {
	test("a terminal ping closes the oldest open execution, or stands alone", () => {
		const at = new Date("2026-01-01T00:01:00Z");
		expect(pairTerminal([{ id: "a", startedAt: new Date("2026-01-01T00:00:00Z") }], { kind: "success", at, durationMs: null })).toEqual({ closes: "a", startedAt: new Date("2026-01-01T00:00:00Z"), durationMs: 60_000 });
		expect(pairTerminal([], { kind: "fail", at, durationMs: 5000 })).toEqual({ closes: null, startedAt: new Date("2026-01-01T00:00:55Z"), durationMs: 5000 });
		// A start recorded later than its end (clock skew between API processes) is clamped to 0.
		expect(pairTerminal([{ id: "b", startedAt: new Date("2026-01-01T00:02:00Z") }], { kind: "success", at, durationMs: null }).durationMs).toBe(0);
	});

	test("slow needs a baseline and a long run", () => {
		const base = Array.from({ length: 20 }, () => 4000);
		expect(isSlowRun(base.slice(0, 19), 60_000)).toBe(false);
		expect(isSlowRun(base, 4_900)).toBe(false);
		expect(isSlowRun(base, 8_500)).toBe(true);
	});
});
