/** A58: the flow editor makes an automation, saves new versions of its flow and writes flow.yaml through the runner. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { SaveFlowResult } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { automation, automationVersion, workspace } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let stranger: TestUser;
let ws: string;

const flow = (title: string, extra: Record<string, unknown> = {}) => ({ schema: "yard/flow@1", name: "nightly-build", title, triggers: [{ type: "manual" }], steps: [{ id: "build", name: "Build", type: "script", run: "build.sh" }], ...extra });

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@editor.dev");
	stranger = await t.signUp("stranger@editor.dev");
	const orgId = await t.createOrg(owner, "Editor");
	ws = await t.addWorkspace(orgId, owner, { slug: "editor", name: "Editor" });
});
afterAll(() => t.close());

describe("flow editor saves", () => {
	let id = "";

	test("a new automation is indexed, version 1, its bundle pending without a runner", async () => {
		const res = await owner.post(`/v1/projects/${ws}/automations`, { flow: flow("Nightly build") });
		expect(res.status).toBe(200);
		const body = (await res.json()) as SaveFlowResult;
		id = body.automation.id;
		expect(body).toMatchObject({ version: 1, bundle: "pending", automation: { slug: "nightly-build", title: "Nightly build", version: 1, indexed: true } });
		// The same name again is made free.
		const again = (await (await owner.post(`/v1/projects/${ws}/automations`, { flow: flow("Nightly build") })).json()) as SaveFlowResult;
		expect(again.automation.slug).toBe("nightly-build-2");
	});

	test("a stranger cannot make or save one (404), an invalid flow is refused", async () => {
		expect((await stranger.post(`/v1/projects/${ws}/automations`, { flow: flow("X") })).status).toBe(404);
		expect((await stranger.put(`/v1/automations/${id}/flow`, { flow: flow("X") })).status).toBe(404);
		const bad = await owner.put(`/v1/automations/${id}/flow`, { flow: flow("Bad", { kind: "heartbeat" }) });
		expect(bad.status).toBe(400);
	});

	test("a save is a new version; the folder name stays; an old base is refused", async () => {
		const res = await owner.put(`/v1/automations/${id}/flow`, { flow: { ...flow("Nightly build and test"), name: "renamed" }, baseVersion: 1 });
		expect(res.status).toBe(200);
		const body = (await res.json()) as SaveFlowResult;
		expect(body.version).toBe(2);
		expect(body.automation.slug).toBe("nightly-build");
		expect(body.automation.flow.name).toBe("nightly-build");
		expect(body.automation.title).toBe("Nightly build and test");
		const versions = await t.deps.db.select().from(automationVersion).where(eq(automationVersion.objectId, id));
		expect(versions.map((v) => v.number).sort()).toEqual([1, 2]);
		expect((await owner.put(`/v1/automations/${id}/flow`, { flow: flow("Stale"), baseVersion: 1 })).status).toBe(409);
		const detail = (await (await owner.get(`/v1/automations/${id}`)).json()) as { version: number };
		expect(detail.version).toBe(2);
	});

	test("a written bundle gets flow.yaml through objects.write; offline it says so", async () => {
		const runnerId = await t.addRunner((await t.deps.db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, ws)))[0]!.orgId);
		await t.deps.db.update(workspace).set({ runnerId, layoutVersion: 2 }).where(eq(workspace.id, ws));
		await t.deps.db.update(automation).set({ bundleState: "written" }).where(eq(automation.objectId, id));
		const offline = (await (await owner.put(`/v1/automations/${id}/flow`, { flow: flow("Offline save") })).json()) as SaveFlowResult;
		expect(offline.bundle).toBe("offline");

		const calls: { method: string; params: { bundle: string; path: string; content: string } }[] = [];
		const links = t.deps.links;
		const saved = { call: links.call, isOnline: links.isOnline, capabilities: links.capabilities };
		links.isOnline = (() => true) as never;
		links.capabilities = (() => ({ features: ["objects@1"] })) as never;
		links.call = (async (_r: string, method: string, params: never) => {
			calls.push({ method, params });
			return { ok: true, size: 10, mtimeMs: 1 };
		}) as never;
		try {
			const body = (await (await owner.put(`/v1/automations/${id}/flow`, { flow: flow("Online save") })).json()) as SaveFlowResult;
			expect(body.bundle).toBe("written");
		} finally {
			Object.assign(links, saved);
		}
		expect(calls[0]?.method).toBe("objects.write");
		expect(calls[0]?.params).toMatchObject({ bundle: ".yard/automations/nightly-build.flow", path: "flow.yaml" });
		expect(Bun.YAML.parse(calls[0]!.params.content)).toMatchObject({ schema: "yard/flow@1", title: "Online save" });
	});
});
