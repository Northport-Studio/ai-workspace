import { afterAll, beforeAll, expect, test } from "bun:test";
import { DEFAULT_ALERT_SETTINGS, FlowStep } from "@yard/shared/contract";
import { flow, flowRun, flowStepResult, monitorEnvironment, monitorEnvVar, org, user, workspace } from "../../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../../db/schema/monitors.ts";
import { createTestApp, type TestApp } from "../../testing/harness.ts";
import { describeMonitors } from "./context.ts";

let t: TestApp;
let wsId: string;
let other: string;
let flowId: string;
let envId: string;

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	const [u] = await db.insert(user).values({ email: "c@northport.dev", name: "C", passwordHash: "x" }).returning();
	const [o] = await db.insert(org).values({ slug: "ctx", name: "Ctx" }).returning();
	const [ws] = await db.insert(workspace).values({ orgId: o!.id, slug: "a", name: "A", status: "ready", createdBy: u!.id }).returning();
	const [ws2] = await db.insert(workspace).values({ orgId: o!.id, slug: "b", name: "B", status: "ready", createdBy: u!.id }).returning();
	wsId = ws!.id;
	other = ws2!.id;
	const [f] = await db.insert(flow).values({ orgId: o!.id, workspaceId: wsId, name: "Checkout", steps: [FlowStep.parse({ id: "s", name: "Pay", method: "POST", url: "{{env.HOST}}/pay" })], webhookToken: "t".repeat(24), alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE }).returning();
	flowId = f!.id;
	const [run] = await db.insert(flowRun).values({ flowId, workspaceId: wsId, status: "failed", triggeredBy: "schedule", failedStep: 0 }).returning();
	await db.insert(flowStepResult).values({ runId: run!.id, index: 0, result: { index: 0, stepId: "s", name: "Pay", method: "POST", url: "{{env.HOST}}/pay", status: "failed", statusCode: 502, responseTimeMs: 80, responseBody: "bad gateway", responseHeaders: {}, responseContentType: "text/plain", assertionResults: [{ type: "status_code", expected: 200, actual: 502, passed: false }], logOutput: [], error: null } });
	const [env] = await db.insert(monitorEnvironment).values({ orgId: o!.id, workspaceId: wsId, name: "production", isDefault: true }).returning();
	envId = env!.id;
	await db.insert(monitorEnvVar).values([{ environmentId: envId, name: "HOST", value: "https://shop.example" }, { environmentId: envId, name: "TOKEN", value: null, secret: true }]);
});
afterAll(() => t.close());

test("a selected flow brings its steps and its last failing step; an environment its names, never a secret", async () => {
	const notes = await describeMonitors(t.deps, wsId, [{ type: "flow", id: flowId, title: "Checkout" }, { type: "environment", id: envId, title: "production" }]);
	expect(notes[0]!.text).toContain("1. POST {{env.HOST}}/pay");
	expect(notes[0]!.text).toContain("HTTP 502");
	expect(notes[0]!.text).toContain("Failed assertion status_code: expected 200, got 502");
	expect(notes[1]!.text).toContain("HOST=https://shop.example");
	expect(notes[1]!.text).toContain("TOKEN (secret, set)");
});

test("a monitor of another workspace is not described", async () => {
	expect(await describeMonitors(t.deps, other, [{ type: "flow", id: flowId, title: "Checkout" }])).toEqual([]);
});
