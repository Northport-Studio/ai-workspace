/** DM20: actions, health-check flows and cron monitors indexed as automations, read both ways, written as bundles. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { DEFAULT_ALERT_SETTINGS, FlowBundle } from "@yard/shared/contract";
import type { FlowBundleWrite } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { action, actionVersion, automation, automationVersion, cronMonitor, dataMigration, flow, object, workspace } from "../../db/schema/index.ts";
import { EMPTY_ALERT_STATE } from "../../db/schema/monitors.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { flowsToAutomationsJob } from "../migrate/jobs/flows-to-automations.ts";
import { runJob } from "../migrate/run.ts";
import { writePendingBundles } from "./bundles.ts";
import { indexLegacyAutomations, listAutomations } from "./index.ts";

let t: TestApp;
let owner: TestUser;
let stranger: TestUser;
let orgId: string;
let ws: string;
let actionId: string;
let flowId: string;
let cronId: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@flows.dev");
	stranger = await t.signUp("stranger@flows.dev");
	orgId = await t.createOrg(owner, "Flows");
	ws = await t.addWorkspace(orgId, owner, { slug: "flows", name: "Flows" });
	const db = t.deps.db;
	const [a] = await db.insert(action).values({ orgId, workspaceId: ws, slug: "release", kind: "workflow", title: "Release", toolName: "release", toolEnabled: true }).returning();
	actionId = a!.id;
	const manifest = { title: "Release", description: "", inputs: [], steps: [{ id: "build", name: "Build", kind: "script", run: "build.sh", secrets: ["NPM_TOKEN"], tools: [], reads: [], writes: [], approvers: [], optional: false }], outputs: [], triggers: [{ kind: "manual" }], repos: [] };
	const [v] = await db.insert(actionVersion).values({ workspaceId: ws, actionId, number: 1, status: "applied", branch: "main", commitSha: "abc", manifest: manifest as never }).returning();
	await db.update(action).set({ currentVersionId: v!.id }).where(eq(action.id, actionId));
	const [f] = await db
		.insert(flow)
		.values({ orgId, workspaceId: ws, name: "Release", steps: [{ id: "home", name: "Home", method: "GET", url: "https://example.com", headers: {}, assertions: [], captures: [], alwaysRun: false } as never], schedule: "5m", webhookToken: "whk_test_token_1", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE })
		.returning();
	flowId = f!.id;
	const [m] = await db.insert(cronMonitor).values({ orgId, workspaceId: ws, name: "Backup", pingToken: "png_test_token_1", schedule: "0 3 * * *", alerts: DEFAULT_ALERT_SETTINGS, alertState: EMPTY_ALERT_STATE, status: "late" }).returning();
	cronId = m!.id;
});
afterAll(() => t.close());

describe("flows-to-automations", () => {
	test("before indexing the list reads the old rows (dual read)", async () => {
		const list = await listAutomations(t.deps.db, ws);
		expect(list.map((a) => [a.indexed, a.kind, a.id])).toEqual([
			[false, "workflow", actionId],
			[false, "healthcheck", flowId],
			[false, "heartbeat", cronId],
		]);
		expect(list[2]!.health).toBe("degraded");
	});

	test("the job runs after object-backfill, indexes each once, and keeps the old rows", async () => {
		expect(await flowsToAutomationsJob.scopes(t.deps)).not.toContain(ws);
		await t.deps.db.insert(dataMigration).values({ name: "object-backfill", scopeKind: "org", scopeId: orgId, state: "done" } as never);
		expect(await flowsToAutomationsJob.scopes(t.deps)).toContain(ws);
		expect(await runJob(t.deps, flowsToAutomationsJob, ws, "api_t")).toBe("done");
		const rows = await t.deps.db.select().from(automation).where(eq(automation.projectId, ws));
		expect(rows.map((r) => r.slug).sort()).toEqual(["backup", "release", "release-2"]);
		for (const r of rows) expect(FlowBundle.safeParse(r.spec).success).toBe(true);
		const hc = rows.find((r) => r.kind === "healthcheck")!;
		expect(hc.webhookToken).toBe("whk_test_token_1");
		expect(rows.find((r) => r.kind === "heartbeat")!.pingToken).toBe("png_test_token_1");
		// The action's object (made by the object backfill or here) is the automation's.
		const [obj] = await t.deps.db.select().from(object).where(eq(object.id, rows.find((r) => r.legacyIds.includes(actionId))!.objectId));
		expect(obj).toMatchObject({ kind: "automation", refId: actionId });
		expect((await t.deps.db.select().from(automationVersion)).length).toBe(3);
		// Again: nothing new.
		expect(await indexLegacyAutomations(t.deps.db, ws)).toBe(0);
		expect((await t.deps.db.select().from(flow).where(eq(flow.id, flowId))).length).toBe(1);
		expect((await t.deps.db.select().from(cronMonitor).where(eq(cronMonitor.id, cronId))).length).toBe(1);
		const list = await listAutomations(t.deps.db, ws);
		expect(list.every((a) => a.indexed)).toBe(true);
		expect(list.length).toBe(3);
	});

	test("an automation whose bundle is in the trash is left out, its old row too, and comes back on restore", async () => {
		const db = t.deps.db;
		const [row] = await db.select().from(automation).where(eq(automation.slug, "backup"));
		await db.update(object).set({ deletedAt: new Date() }).where(eq(object.id, row!.objectId));
		const list = await listAutomations(db, ws);
		expect(list.map((a) => a.slug).sort()).toEqual(["release", "release-2"]);
		await db.update(object).set({ deletedAt: null }).where(eq(object.id, row!.objectId));
		expect((await listAutomations(db, ws)).length).toBe(3);
	});

	test("bundles go to the runner as YAML with the action's scripts, then are marked written", async () => {
		const runnerId = await t.addRunner(orgId);
		await t.deps.db.update(workspace).set({ runnerId, layoutVersion: 2 }).where(eq(workspace.id, ws));
		const sent: FlowBundleWrite[] = [];
		const before = t.deps.links.call;
		t.deps.links.call = (async (_r: string, method: string, params: { bundles: FlowBundleWrite[] }) => {
			expect(method).toBe("automations.writeBundles");
			sent.push(...params.bundles);
			return { results: params.bundles.map((b) => ({ slug: b.slug, state: "written", scripts: 0 })) };
		}) as never;
		try {
			expect(await writePendingBundles(t.deps, ws)).toEqual({ written: 3, pending: 0 });
		} finally {
			t.deps.links.call = before;
		}
		const release = sent.find((b) => b.scriptsFrom)!;
		expect(release.scriptsFrom).toBe("release");
		expect(Bun.YAML.parse(release.flowYaml)).toMatchObject({ schema: "yard/flow@1", steps: [{ type: "script", secrets: ["NPM_TOKEN"] }] });
		// No token reaches a file.
		for (const b of sent) expect(`${b.flowYaml}${JSON.stringify(b.state)}`).not.toMatch(/whk_test|png_test/);
		expect((await t.deps.db.select().from(automation).where(eq(automation.bundleState, "written"))).length).toBe(3);
	});

	test("routes: listed for members, 404 for others", async () => {
		const res = await owner.get(`/v1/projects/${ws}/automations`);
		expect(res.status).toBe(200);
		const { automations } = (await res.json()) as { automations: { id: string }[] };
		expect(automations.length).toBe(3);
		expect((await owner.get(`/v1/automations/${flowId}`)).status).toBe(200);
		expect((await stranger.get(`/v1/automations/${flowId}`)).status).toBe(404);
		expect((await stranger.get(`/v1/projects/${ws}/automations`)).status).toBe(404);
	});
});
