/** A55, A56, A62: runs on the merged engine, triggers and dual run, health checks and heartbeats, import. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { DEFAULT_ALERT_SETTINGS, FlowBundle } from "@yard/shared/contract";
import type { AutomationRunResult } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { automation, automationRun, cronMonitor, flow, flowRun, notification, workspace } from "../../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../../db/schema/monitors.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { healthMessage, healthOverview } from "./health.ts";
import { importedFlow, saveImported } from "./import.ts";
import { indexLegacyAutomations } from "./index.ts";
import { fireEvent, flowEventOf, tickSchedules, triggerColumns } from "./triggers.ts";

let t: TestApp;
let owner: TestUser;
let stranger: TestUser;
let orgId: string;
let ws: string;
let runnerId: string;
const calls: { method: string; params: Record<string, unknown> }[] = [];
let answer: (params: Record<string, unknown>) => AutomationRunResult;

const passed = (health: "up" | "down" = "up"): AutomationRunResult => ({
	status: health === "down" ? "failed" : "passed",
	health,
	outcomes: [
		{ id: "home", name: "Home", type: "http", status: health === "down" ? "failed" : "passed", startedAt: new Date().toISOString(), durationMs: 12, output: {}, error: null, log: [] },
		{ id: "health", name: "Health", type: "health", status: "passed", startedAt: new Date().toISOString(), durationMs: 0, output: {}, error: null, log: [], health },
	],
	notifications: [],
	source: "index",
});

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@engine.dev");
	stranger = await t.signUp("stranger@engine.dev");
	orgId = await t.createOrg(owner, "Engine");
	ws = await t.addWorkspace(orgId, owner, { slug: "engine", name: "Engine" });
	runnerId = await t.addRunner(orgId);
	await t.deps.db.update(workspace).set({ runnerId }).where(eq(workspace.id, ws));
	t.deps.links.isOnline = () => true;
	t.deps.links.capabilities = (() => ({ features: ["automations@1"] })) as never;
	t.deps.links.call = (async (_r: string, method: string, params: Record<string, unknown>) => {
		calls.push({ method, params });
		if (method === "automations.stop") return { stopped: true };
		return answer(params);
	}) as never;
	answer = () => passed();
});
afterAll(() => t.close());

const settle = () => new Promise((r) => setTimeout(r, 50));
const runsOf = (objectId: string) => t.deps.db.select().from(automationRun).where(eq(automationRun.objectId, objectId));

describe("import (A62)", () => {
	test("a curl command becomes a health check: HTTP steps, then a health block; dry run saves nothing", async () => {
		const { flow: f } = importedFlow({ format: "curl", source: "curl https://example.com/health", name: "Site" });
		expect(f.kind).toBe("healthcheck");
		expect(f.steps.map((s) => s.type)).toEqual(["http", "health"]);
		expect(f.legacy).toBeUndefined();
		const res = await owner.post(`/v1/projects/${ws}/automations/import`, { format: "curl", source: "curl https://example.com/health", dryRun: true });
		expect(res.status).toBe(200);
		expect(((await res.json()) as { automation: unknown }).automation).toBeNull();
		expect(await t.deps.db.select().from(automation)).toHaveLength(0);
	});
});

describe("runs on the merged engine (A55)", () => {
	let siteId: string;

	test("import and run: the runner gets the flow; the run, the health and the steps are kept", async () => {
		const res = await owner.post(`/v1/projects/${ws}/automations/import`, { format: "curl", source: "curl https://example.com/health", name: "Site", schedule: "5m" });
		const made = (await res.json()) as { automation: { id: string; nextRunAt: string | null } };
		siteId = made.automation.id;
		expect(made.automation.nextRunAt).not.toBeNull();
		const run = await owner.post(`/v1/automations/${siteId}/run`, { test: false });
		expect(run.status).toBe(200);
		const view = (await run.json()) as { id: string; status: string };
		expect(view.status).toBe("running");
		await settle();
		const call = calls.find((c) => c.method === "automations.run")!;
		expect(call.params).toMatchObject({ workspaceId: ws, runId: view.id, slug: "site", test: false, trigger: { type: "manual" } });
		const got = (await (await owner.get(`/v1/automation-runs/${view.id}`)).json()) as { status: string; health: string; steps: { id: string }[] };
		expect(got).toMatchObject({ status: "passed", health: "up" });
		expect(got.steps.map((s) => s.id)).toEqual(["home", "health"]);
		const [row] = await t.deps.db.select().from(automation).where(eq(automation.objectId, siteId));
		expect(row!.lastHealth).toBe("up");
		expect((await stranger.get(`/v1/automation-runs/${view.id}`)).status).toBe(404);
		expect((await stranger.post(`/v1/automations/${siteId}/run`, {})).status).toBe(404);
	});

	test("a down health block alerts the project's people once, in their Inbox; a recovery says so", async () => {
		answer = () => passed("down");
		// The imported check keeps the default threshold: three failed runs.
		for (let i = 0; i < 3; i++) {
			await owner.post(`/v1/automations/${siteId}/run`, {});
			await settle();
		}
		const alerts = await t.deps.db.select().from(notification).where(eq(notification.kind, "monitor"));
		expect(alerts.map((a) => a.title)).toEqual(["Site is down"]);
		await owner.post(`/v1/automations/${siteId}/run`, {});
		await settle();
		// Cooling down: no second alert.
		expect(await t.deps.db.select().from(notification).where(eq(notification.kind, "monitor"))).toHaveLength(1);
		answer = () => passed("up");
		await owner.post(`/v1/automations/${siteId}/run`, {});
		await settle();
		expect((await t.deps.db.select().from(notification).where(eq(notification.kind, "monitor"))).map((a) => a.title)).toContain("Site recovered");
	});

	test("a test run changes no health; a waiting run resumes with its stored outcomes, without the wait", async () => {
		answer = () => ({ ...passed(), status: "waiting", outcomes: [{ id: "ok", name: "Approve", type: "approval", status: "passed", startedAt: new Date().toISOString(), durationMs: 0, output: {}, error: null, log: [], waiting: { label: "an approval" } }] });
		const started = (await (await owner.post(`/v1/automations/${siteId}/run`, { test: true })).json()) as { id: string };
		await settle();
		const waiting = (await (await owner.get(`/v1/automation-runs/${started.id}`)).json()) as { status: string; waitingFor: string };
		expect(waiting).toMatchObject({ status: "waiting", waitingFor: "an approval" });
		answer = (p) => ({ ...passed(), outcomes: [...(p.resumeFrom as AutomationRunResult["outcomes"]), ...passed().outcomes] });
		const resumed = await owner.post(`/v1/automation-runs/${started.id}/resume`, {});
		expect(resumed.status).toBe(200);
		await settle();
		const last = calls.at(-1)!;
		expect(last.params.resumeFrom).toEqual([expect.not.objectContaining({ waiting: expect.anything() })]);
		expect(last.params.test).toBe(true);
		expect((await (await owner.get(`/v1/automation-runs/${started.id}`)).json()) as object).toMatchObject({ status: "passed" });
		expect((await owner.post(`/v1/automation-runs/${started.id}/resume`, {})).status).toBe(409);
	});

	test("an old runner is refused with runner_outdated, before a run is kept", async () => {
		const before = (await runsOf(siteId)).length;
		t.deps.links.capabilities = (() => ({ features: [] })) as never;
		const res = await owner.post(`/v1/automations/${siteId}/run`, {});
		t.deps.links.capabilities = (() => ({ features: ["automations@1"] })) as never;
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("runner_outdated");
		expect(await runsOf(siteId)).toHaveLength(before);
	});
});

describe("triggers and dual run (A56)", () => {
	let flowId: string;

	test("tokens are minted for webhook and ping triggers and not replaced", () => {
		const cols = triggerColumns({ trigger: [{ type: "webhook" }, { type: "ping", schedule: "0 3 * * *", graceSeconds: 300 } as never], webhookToken: null, pingToken: "png_keep" });
		expect(cols.webhookToken).toMatch(/^whk_[A-Za-z0-9]{32}$/);
		expect(cols.pingToken).toBeUndefined();
	});

	test("an automation made from an old flow runs from its schedule and webhook only with dual run on", async () => {
		const [f] = await t.deps.db
			.insert(flow)
			.values({ orgId, workspaceId: ws, name: "Old check", steps: [{ id: "home", name: "Home", method: "GET", url: "https://example.com", headers: {}, assertions: [], captures: [], alwaysRun: false } as never], schedule: "5m", webhookToken: "whk_old_flow_token_1", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE, active: true })
			.returning();
		flowId = f!.id;
		await t.deps.db.insert(flowRun).values({ flowId, workspaceId: ws, status: "failed", triggeredBy: "schedule" } as never);
		await indexLegacyAutomations(t.deps.db, ws);
		const [row] = await t.deps.db.select().from(automation).where(eq(automation.webhookToken, "whk_old_flow_token_1"));
		await t.deps.db.update(automation).set({ nextRunAt: new Date(Date.now() - 1000) }).where(eq(automation.objectId, row!.objectId));
		const before = calls.length;
		answer = () => passed();
		expect(await tickSchedules(t.deps)).toBe(0);
		expect((await t.request("/v1/hooks/automations/whk_old_flow_token_1", { method: "POST", json: {} })).status).toBe(404);
		expect(calls.length).toBe(before);
		// The old flow still holds the check's health.
		expect((await healthOverview(t.deps, ws)).checks.find((c) => c.title === "Old check")).toMatchObject({ source: "flow", health: "down" });

		(t.deps.env as { AUTOMATIONS_ENGINE: string }).AUTOMATIONS_ENGINE = "on";
		try {
			await t.deps.db.update(automation).set({ nextRunAt: new Date(Date.now() - 1000) }).where(eq(automation.objectId, row!.objectId));
			expect(await tickSchedules(t.deps)).toBe(1);
			const hook = await t.request("/v1/hooks/automations/whk_old_flow_token_1", { method: "POST", json: { ref: "main" } });
			expect(hook.status).toBe(202);
			await settle();
			expect(calls.at(-1)!.params.trigger).toEqual({ type: "webhook", body: { ref: "main" } });
			// Its automation ran last: the check now reads the merged engine.
			expect((await healthOverview(t.deps, ws)).checks.find((c) => c.title === "Old check")).toMatchObject({ source: "automation", health: "up" });
		} finally {
			(t.deps.env as { AUTOMATIONS_ENGINE: string }).AUTOMATIONS_ENGINE = "off";
		}
		expect((await t.request("/v1/hooks/automations/whk_nope_nope_nope_nope", { method: "POST" })).status).toBe(404);
	});

	test("events start the automations whose event trigger matches", async () => {
		const spec = FlowBundle.parse({ schema: "yard/flow@1", name: "on-item", title: "On item", triggers: [{ type: "event", on: ["item.*"], filter: { component: "Status" } }], steps: [{ id: "a", name: "A", type: "script", run: "echo hi" }] });
		const row = await saveImported(t.deps, ws, spec, owner.id);
		expect(flowEventOf({ kind: "component.set", entityKind: "item", component: "Status", entityId: "itm_1" })).toEqual({ name: "item.changed", fields: { id: "itm_1", component: "Status" } });
		expect(await fireEvent(t.deps, ws, { name: "item.changed", fields: { component: "Title" } })).toHaveLength(0);
		const started = await fireEvent(t.deps, ws, flowEventOf({ kind: "component.set", entityKind: "item", component: "Status", entityId: "itm_1" }));
		expect(started).toHaveLength(1);
		expect((await runsOf(row.objectId))[0]!.trigger).toMatchObject({ type: "event", event: "item.changed", id: "itm_1" });
	});
});

describe("health overview (A62)", () => {
	test("checks and heartbeats from the old rows and the index; the status page shows the worst and a message", async () => {
		await t.deps.db.insert(cronMonitor).values({ orgId, workspaceId: ws, name: "Backup", pingToken: "png_engine_backup_1", schedule: "0 3 * * *", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE, status: "late" });
		const res = await owner.get(`/v1/projects/${ws}/automations/health`);
		expect(res.status).toBe(200);
		const o = (await res.json()) as Awaited<ReturnType<typeof healthOverview>>;
		expect(o.checks.map((c) => c.title).sort()).toEqual(["Old check", "Site"]);
		expect(o.heartbeats).toEqual([expect.objectContaining({ title: "Backup", state: "late", health: "degraded", source: "cron" })]);
		expect(o.overall).toBe("degraded");
		expect(o.message).toBe("Backup is slow.");
		expect(healthMessage([{ title: "A", health: "down" }, { title: "B", health: "degraded" }])).toBe("A is down.");
		expect((await stranger.get(`/v1/projects/${ws}/automations/health`)).status).toBe(404);
	});

	test("enabled off clears the next run; triggers show the webhook URL to editors", async () => {
		const [site] = await t.deps.db.select().from(automation).where(eq(automation.slug, "site"));
		const off = await owner.post(`/v1/automations/${site!.objectId}/enabled`, { enabled: false });
		expect(((await off.json()) as { nextRunAt: string | null }).nextRunAt).toBeNull();
		const tr = (await (await owner.get(`/v1/automations/${site!.objectId}/triggers`)).json()) as { webhookUrl: string | null; problems: string[] };
		expect(tr.webhookUrl).toMatch(/\/v1\/hooks\/automations\/whk_[A-Za-z0-9]{32}$/);
		expect(tr.problems).toEqual([]);
	});
});
