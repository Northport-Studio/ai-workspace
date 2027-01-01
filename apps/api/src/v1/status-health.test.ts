/**
 * A63: a status page component made of automations with a `health` block. Its state follows the automation's last
 * health, the page carries an overall health and message, another project's automation is refused, and the public
 * page names the component only (never the automation).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FLOW_SCHEMA, FlowBundle } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { automation } from "../db/schema/index.ts";
import { saveImported } from "../lib/automations/import.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let apiCheck: string;
let elsewhere: string;
let pageId: string;

const PRIVATE_TITLE = "Probe internal-billing.northport.dev";

const healthFlow = (name: string, title: string) =>
	FlowBundle.parse({ schema: FLOW_SCHEMA, name, title, kind: "healthcheck", steps: [{ id: "probe", name: "Probe", type: "script", run: "curl -f $URL" }, { id: "h", name: "Health", type: "health", from: ["probe"], component: "API" }] });

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	wsId = await t.addWorkspace(orgId, alex, { slug: "ops", name: "Ops" });
	const otherWs = await t.addWorkspace(orgId, alex, { slug: "other", name: "Other" });
	apiCheck = (await saveImported(t.deps, wsId, healthFlow("api-health", PRIVATE_TITLE), alex.id)).objectId;
	elsewhere = (await saveImported(t.deps, otherWs, healthFlow("elsewhere", "Elsewhere"), alex.id)).objectId;
});
afterAll(() => t?.close());

describe("components from automations' health blocks", () => {
	test("only this project's automations can be added", async () => {
		const page = await json(await alex.post(`/v1/workspaces/${wsId}/status-pages`, { title: "Northport" }));
		pageId = page.id;
		expect((await alex.post(`/v1/status-pages/${pageId}/components`, { name: "API", automationIds: [elsewhere] })).status).toBe(400);
		const comp = await json(await alex.post(`/v1/status-pages/${pageId}/components`, { name: "API", automationIds: [apiCheck] }));
		expect(comp.automationIds).toEqual([apiCheck]);
	});

	test("no health yet is unknown; up is operational", async () => {
		let page = await json(await alex.get(`/v1/status-pages/${pageId}`));
		expect(page.components[0].state).toBe("unknown");
		await t.deps.db.update(automation).set({ lastHealth: "up" }).where(eq(automation.objectId, apiCheck));
		page = await json(await alex.get(`/v1/status-pages/${pageId}`));
		expect(page.components[0].state).toBe("operational");
		expect(page.health).toBe("up");
		expect(page.message).toBeNull();
	});

	test("down shows on the page with a message, publicly by component name only", async () => {
		await t.deps.db.update(automation).set({ lastHealth: "down" }).where(eq(automation.objectId, apiCheck));
		const page = await json(await alex.get(`/v1/status-pages/${pageId}`));
		expect(page.components[0].state).toBe("down");
		expect(page.health).toBe("down");
		expect(page.message).toContain("API");
		await alex.patch(`/v1/status-pages/${pageId}`, { published: true });
		const res = await t.request("/v1/status/northport", { origin: null });
		expect(res.status).toBe(200);
		const text = await res.text();
		expect(text).not.toContain(PRIVATE_TITLE);
		expect(text).not.toContain(apiCheck);
		const pub = JSON.parse(text);
		expect(pub.message).toContain("API");
		expect(pub.components[0].state).toBe("down");
	});

	test("a disabled automation is unknown", async () => {
		await t.deps.db.update(automation).set({ enabled: false }).where(eq(automation.objectId, apiCheck));
		const page = await json(await alex.get(`/v1/status-pages/${pageId}`));
		expect(page.components[0].state).toBe("unknown");
	});
});
