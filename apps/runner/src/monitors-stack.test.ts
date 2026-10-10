/**
 * Monitors end to end: two API processes on one database (CLUSTER=memory), a
 * real runner with the process driver, and a stand-in target. Flows run in
 * the workspace's box through `monitor.run`; the API keeps runs, schedules
 * them once per slot, and alerts.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const KEY = Buffer.alloc(32, 9).toString("base64");
const SECRET = "tok-very-secret-4242";
let stack: TestStack;
let other: Awaited<ReturnType<TestStack["addApi"]>>;
let alex: Person;
let orgId: string;
let wsId: string;
let envId: string;
let flowId: string;
let stopRunner: () => Promise<void>;

let healthy = true;
const hits: { path: string; token: string | null }[] = [];
const target = Bun.serve({
	port: 0,
	fetch(req) {
		const url = new URL(req.url);
		hits.push({ path: url.pathname, token: req.headers.get("x-token") });
		if (url.pathname === "/health") return healthy ? Response.json({ ok: true, token: req.headers.get("x-token") }) : new Response("down", { status: 503 });
		return new Response("not found", { status: 404 });
	},
});

type Schema = typeof import("../../api/src/db/schema/index.ts");
let schema: Schema;
// The runner package does not depend on drizzle; the API's copy is used for direct reads in this test.
const { eq } = (await import(Bun.resolveSync("drizzle-orm", join(import.meta.dir, "../../api/src")))) as typeof import("../../api/node_modules/drizzle-orm/index.d.ts");

beforeAll(async () => {
	schema = (await import("../../api/src/db/schema/index.ts")) as Schema;
	stack = await bootStack({ CLUSTER: "memory", CLUSTER_GROUP: `monitors-${crypto.randomUUID()}`, MASTER_KEY: KEY });
	other = await stack.addApi();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const runner = await stack.startRunner(alex, orgId);
	stopRunner = () => runner.test.stop();
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Checks", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
});
afterAll(async () => {
	target.stop(true);
	await stack.stop();
});

const step = {
	id: "s1",
	name: "Health",
	method: "GET",
	url: "{{env.HOST}}/health",
	headers: { "x-token": "{{env.TOKEN}}" },
	assertions: [{ type: "status_code", expected: 200 }],
	timeoutMs: 5000,
};

const alerts = async () => (await alex.json<{ alerts: { event: string; monitorKind: string }[] }>(`/v1/workspaces/${wsId}/monitors/alerts`)).alerts;

describe("flows", () => {
	test("an environment holds a variable and a secret; the secret's value is never returned", async () => {
		const env = await alex.json<{ id: string; isDefault: boolean }>(`/v1/workspaces/${wsId}/monitors/environments`, { json: { name: "production" } });
		envId = env.id;
		expect(env.isDefault).toBe(true);
		expect((await alex.request(`/v1/monitors/environments/${envId}/vars/HOST`, { method: "PUT", json: { value: `http://127.0.0.1:${target.port}`, secret: false } })).status).toBe(200);
		const after = await alex.request(`/v1/monitors/environments/${envId}/vars/TOKEN`, { method: "PUT", json: { value: SECRET, secret: true } });
		expect(after.status).toBe(200);
		const text = await (await alex.request(`/v1/workspaces/${wsId}/monitors/environments`)).text();
		expect(text).not.toContain(SECRET);
		expect(JSON.parse(text).environments[0].vars).toContainEqual(expect.objectContaining({ name: "TOKEN", secret: true, value: null }));
	});

	test("a flow runs in the workspace box: {{env.HOST}} and the secret resolve, and the secret is masked in the result", async () => {
		const created = await alex.json<{ id: string; webhookToken: string }>(`/v1/workspaces/${wsId}/monitors/flows`, { json: { name: "API health", steps: [step], environmentId: envId } });
		flowId = created.id;
		const run = await alex.json<{ status: string; steps: { status: string; responseBody: string }[] }>(`/v1/monitors/flows/${flowId}/run`, { json: {} });
		expect(run.status).toBe("passed");
		// The target saw the real value; the stored result has it masked.
		expect(hits.at(-1)).toEqual({ path: "/health", token: SECRET });
		expect(JSON.stringify(run)).not.toContain(SECRET);
		const list = await alex.json<{ flows: { id: string; health: string; recent: unknown[] }[] }>(`/v1/workspaces/${wsId}/monitors/flows`);
		expect(list.flows[0]).toMatchObject({ id: flowId, health: "passing" });
		expect(list.flows[0]!.recent).toHaveLength(1);
	});

	test("one step on its own, without a run being recorded", async () => {
		const before = (await alex.json<{ runs: unknown[] }>(`/v1/monitors/flows/${flowId}/runs`)).runs.length;
		const result = await alex.json<{ status: string; index: number }>(`/v1/monitors/flows/${flowId}/test-step`, { json: { step: { ...step, url: "{{env.HOST}}/missing", assertions: [{ type: "status_code", expected: 404 }] } } });
		expect(result).toMatchObject({ status: "passed", index: 1 });
		expect((await alex.json<{ runs: unknown[] }>(`/v1/monitors/flows/${flowId}/runs`)).runs.length).toBe(before);
	});

	test("three failed runs alert once (in-app and webhook), the cooldown holds, and the next success alerts recovery once", async () => {
		const posted: unknown[] = [];
		for (const api of [stack.api, other]) api.deps.monitors.alerts.fetcher = (async (_url: string, init: RequestInit) => {
			posted.push(JSON.parse(String(init.body)));
			return new Response("ok");
		}) as typeof fetch;
		expect((await alex.request(`/v1/workspaces/${wsId}/monitors/alert-channels`, { json: { name: "Ops Slack", url: "https://hooks.slack.com/services/T000/B000/XXXX" } })).status).toBe(200);
		healthy = false;
		for (let i = 0; i < 4; i++) expect((await alex.json<{ status: string }>(`/v1/monitors/flows/${flowId}/run`, { json: {} })).status).toBe("failed");
		let log = await alerts();
		expect(log.filter((a) => a.event === "failing")).toHaveLength(1);
		expect(posted).toHaveLength(1);
		expect(JSON.stringify(posted[0])).toContain("API health is failing");
		const inbox = await alex.json<{ notifications: { kind: string; title: string }[] }>("/v1/notifications");
		expect(inbox.notifications.filter((n) => n.kind === "monitor" && n.title === "API health is failing")).toHaveLength(1);
		healthy = true;
		await alex.json(`/v1/monitors/flows/${flowId}/run`, { json: {} });
		await alex.json(`/v1/monitors/flows/${flowId}/run`, { json: {} });
		log = await alerts();
		expect(log.filter((a) => a.event === "recovered")).toHaveLength(1);
		expect(posted).toHaveLength(2);
	});

	test("the webhook URL runs the flow without a session", async () => {
		const flow = await alex.json<{ webhookToken: string }>(`/v1/monitors/flows/${flowId}`);
		const res = await fetch(`${stack.url}/v1/hooks/flows/${flow.webhookToken}`, { method: "POST" });
		expect(res.status).toBe(202);
		const { id } = (await res.json()) as { id: string };
		await until(async () => (await alex.json<{ status: string }>(`/v1/monitors/runs/${id}`)).status !== "running", 15_000, "the webhook run");
		expect((await alex.json<{ triggeredBy: string }>(`/v1/monitors/runs/${id}`)).triggeredBy).toBe("webhook");
		expect((await fetch(`${stack.url}/v1/hooks/flows/not-a-real-token-at-all`, { method: "POST" })).status).toBe(404);
	});

	test("a 1m schedule runs once per slot with two API processes", async () => {
		expect((await alex.request(`/v1/monitors/flows/${flowId}`, { method: "PATCH", json: { schedule: "1m", active: true } })).status).toBe(200);
		const { db } = stack.api.deps;
		const countRuns = async () => (await db.select().from(schema.flowRun).where(eq(schema.flowRun.triggeredBy, "schedule"))).length;
		// Three slots, a minute apart: each process's scheduler ticks for each, at the same time.
		for (let slot = 0; slot < 3; slot++) {
			await db.update(schema.flow).set({ nextRunAt: new Date(Date.now() - 1000) }).where(eq(schema.flow.id, flowId));
			const started = await Promise.all([
				stack.api.deps.cluster.leader("monitors", async () => void (await Promise.all(await stack.api.deps.monitors.flows.tick()))),
				other.deps.cluster.leader("monitors", async () => void (await Promise.all(await other.deps.monitors.flows.tick()))),
			]);
			expect(started).toHaveLength(2);
			await Promise.all([...stack.api.deps.monitors.flows.pending, ...other.deps.monitors.flows.pending]);
			expect(await countRuns()).toBe(slot + 1);
			const [row] = await db.select().from(schema.flow).where(eq(schema.flow.id, flowId));
			// The next slot is a minute after this one.
			expect(row!.nextRunAt!.getTime() - Date.now()).toBeGreaterThan(55_000);
		}
		// The same slot started twice (two processes that both got past their locks) records one run.
		const [row] = await db.select().from(schema.flow).where(eq(schema.flow.id, flowId));
		const slot = new Date(Math.floor(Date.now() / 60_000) * 60_000);
		const [a, b] = await Promise.all([stack.api.deps.monitors.flows.run(row!, { trigger: "schedule", slot }), other.deps.monitors.flows.run(row!, { trigger: "schedule", slot })]);
		expect([a, b].filter(Boolean)).toHaveLength(1);
	});

	test("with the runner offline, scheduled runs are inconclusive and one 'runner offline' alert goes out", async () => {
		await stopRunner();
		const { db } = stack.api.deps;
		const [ws] = await db.select().from(schema.workspace).where(eq(schema.workspace.id, wsId));
		await until(() => !stack.api.deps.links.isOnline(ws!.runnerId!) && !other.deps.links.isOnline(ws!.runnerId!), 10_000, "the runner to be offline");
		healthy = false;
		for (let i = 0; i < 4; i++) {
			await db.update(schema.flow).set({ nextRunAt: new Date(Date.now() - 1000) }).where(eq(schema.flow.id, flowId));
			await Promise.all(await stack.api.deps.monitors.flows.tick());
		}
		const runs = await alex.json<{ runs: { status: string; reason: string | null; triggeredBy: string }[] }>(`/v1/monitors/flows/${flowId}/runs?limit=4`);
		expect(runs.runs.map((r) => [r.status, r.reason])).toEqual(Array(4).fill(["inconclusive", "runner_offline"]));
		const log = await alerts();
		expect(log.filter((a) => a.event === "runner_offline")).toHaveLength(1);
		expect(log.filter((a) => a.event === "failing")).toHaveLength(1);
	});
});
