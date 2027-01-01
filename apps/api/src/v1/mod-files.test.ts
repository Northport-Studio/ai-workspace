/**
 * Health checks as files of the health-checks mod (prototype `mod-config`): the workspace's flows read as
 * `checks/*.yaml`, changed through drafts that a person approves, refines or rejects, and an agent's draft that waits
 * for review or applies at once as the workspace says.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Flow, ModDraftDto } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { flow, monitorEnvironment, workspace } from "../db/schema/index.ts";
import { findMod } from "../lib/mods/catalog.ts";
import { createDraft, liveFiles, modFileSource } from "../lib/mods/drafts.ts";
import { createTestApp, okJson, type TestApp, type TestUser } from "../testing/harness.ts";

describe("health checks as mod files", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let orgId: string;
	let wsId: string;
	let otherWs: string;
	let base: string;
	let checkout: Flow;
	const json = okJson;
	/** The mod's files as they are in a workspace now, and which of them are its config (the checks). */
	const files = async (workspaceId = wsId) => {
		const place = { orgId, workspaceId, userId: mia.id, projectId: null };
		const all = await liveFiles(place, "health-checks", await findMod(t.deps.db, place, "health-checks"));
		return { files: all, live: Object.keys(all).filter((path) => modFileSource("health-checks")!.owns(path)) };
	};
	const flowRow = async (id: string) => (await t.deps.db.select().from(flow).where(eq(flow.id, id)))[0];

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		const runnerId = await t.addRunner(orgId, { name: "northport-01", version: "0.23.0" });
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId });
		otherWs = await t.addWorkspace(orgId, alex, { slug: "blog", name: "Blog", runnerId });
		base = `/v1/workspaces/${wsId}`;
		await t.deps.db.insert(monitorEnvironment).values({ orgId, workspaceId: wsId, name: "staging" });
		checkout = await json<Flow>(
			mia.post(`${base}/monitors/flows`, { name: "Checkout works", schedule: "5m", steps: [{ id: "s1", name: "Log in", method: "POST", url: "{{env.HOST}}/api/login", headers: {} }] }),
		);
	});
	afterAll(() => t.close());

	test("a flow made in the app is a file of the mod, next to the mod's own files", async () => {
		const live = await files();
		expect(live.live).toEqual(["checks/checkout-works.yaml"]);
		expect(live.files["mod.json"]).toContain('"health-checks"');
		const text = live.files["checks/checkout-works.yaml"]!;
		expect(text).toContain(`id: ${checkout.id}`);
		expect(text).toContain("schedule: 5m");
		expect(text).toContain('post: "{{env.HOST}}/api/login"');
	});

	test("an approved draft changes the check, and its environment by name", async () => {
		const path = "checks/checkout-works.yaml";
		const text = (await files()).files[path]!;
		const draft = await json<ModDraftDto>(mia.post(`${base}/mods/health-checks/drafts`, { summary: "Retry the login once", files: { [path]: text.replace("    post:", "    retries: 1\n    post:").replace(/^active: (\w+)$/m, "active: $1\nenvironment: staging") } }));
		expect((await json<ModDraftDto>(mia.post(`${base}/mods/health-checks/drafts/${draft.id}/decision`, { decision: "approve" }))).status).toBe("approved");
		const row = (await flowRow(checkout.id))!;
		expect(row.steps[0]!.retries).toBe(1);
		expect(row.environmentId).not.toBeNull();
	});

	test("a draft shows its diff against the checks as they are, and approving it makes, changes and deletes flows", async () => {
		const add = await json<ModDraftDto>(mia.post(`${base}/mods/health-checks/drafts`, { summary: "Ping the API", files: { "checks/ping.yaml": "name: Ping\nschedule: 1h\nsteps:\n  - get: https://api.northport.dev/health\n" } }));
		expect(add.status).toBe("open");
		expect(add.changes).toEqual([expect.objectContaining({ path: "checks/ping.yaml", before: null })]);
		expect((await t.deps.db.select().from(flow).where(eq(flow.workspaceId, wsId))).length).toBe(1);
		const approved = await json<ModDraftDto>(mia.post(`${base}/mods/health-checks/drafts/${add.id}/decision`, { decision: "approve" }));
		expect(approved.status).toBe("approved");
		const ping = (await t.deps.db.select().from(flow).where(eq(flow.workspaceId, wsId))).find((f) => f.name === "Ping")!;
		expect(ping).toMatchObject({ schedule: "1h", active: true });
		expect(ping.liveAt).not.toBeNull();
		// No copy of the By Yard mod was made: its own files are as they were.
		expect((await json<{ source: string }>(mia.get(`${base}/mods/health-checks`))).source).toBe("byyard");

		const remove = await json<ModDraftDto>(mia.post(`${base}/mods/health-checks/drafts`, { summary: "No more ping", files: { "checks/ping.yaml": null } }));
		expect(remove.changes[0]!.before).toContain(ping.id);
		await json(mia.post(`${base}/mods/health-checks/drafts/${remove.id}/decision`, { decision: "approve" }));
		expect(await flowRow(ping.id)).toBeUndefined();
	});

	test("a draft made before the check changed is refused as stale; refine and reject leave the flow alone", async () => {
		const path = "checks/checkout-works.yaml";
		const text = (await files()).files[path]!;
		const draft = await json<ModDraftDto>(mia.post(`${base}/mods/health-checks/drafts`, { summary: "Hourly", files: { [path]: text.replace("schedule: 5m", "schedule: 1h") } }));
		const refined = await json<ModDraftDto>(mia.post(`${base}/mods/health-checks/drafts/${draft.id}/decision`, { decision: "refine", feedback: "Every 10 minutes" }));
		expect(refined).toMatchObject({ status: "refining", feedback: "Every 10 minutes" });
		await Bun.sleep(5);
		await json(mia.patch(`/v1/monitors/flows/${checkout.id}`, { name: "Checkout works" }));
		const stale = await mia.post(`${base}/mods/health-checks/drafts/${draft.id}/decision`, { decision: "approve" });
		expect(stale.status).toBe(409);
		expect((await flowRow(checkout.id))!.schedule).toBe("5m");
		await json(mia.post(`${base}/mods/health-checks/drafts/${draft.id}/decision`, { decision: "reject" }));
		expect((await flowRow(checkout.id))!.schedule).toBe("5m");
	});

	test("another workspace has its own checks and drafts", async () => {
		const there = await files(otherWs);
		expect(there.live).toEqual([]);
		const detail = await json<{ drafts: ModDraftDto[] }>(mia.get(`/v1/workspaces/${otherWs}/mods/health-checks`));
		expect(detail.drafts).toEqual([]);
	});

	test("an agent's change waits for review unless the workspace applies AI changes at once", async () => {
		const place = { orgId, workspaceId: wsId, userId: mia.id };
		const path = "checks/checkout-works.yaml";

		const text = (await files()).files[path]!;
		const waiting = await createDraft(t.deps.db, place, { modId: "health-checks", summary: "Two retries", changes: { [path]: text.replace("retries: 1", "retries: 2") }, by: mia.id, ai: true });
		expect(waiting.status).toBe("open");
		expect((await flowRow(checkout.id))!.steps[0]!.retries).toBe(1);
		await json(mia.post(`${base}/mods/health-checks/drafts/${waiting.id}/decision`, { decision: "reject" }));

		await t.deps.db.update(workspace).set({ modAiChanges: "apply" }).where(eq(workspace.id, wsId));
		const applied = await createDraft(t.deps.db, place, { modId: "health-checks", summary: "Two retries", changes: { [path]: text.replace("retries: 1", "retries: 2") }, by: mia.id, ai: true });
		expect(applied.status).toBe("approved");
		expect((await flowRow(checkout.id))!.steps[0]!.retries).toBe(2);

		// A broken change still waits, with its problem shown to a person.
		const broken = await createDraft(t.deps.db, place, { modId: "health-checks", summary: "Oops", changes: { [path]: "name: x\nretry: 3\n" }, by: mia.id, ai: true });
		expect(broken.status).toBe("open");
		const shown = (await json<{ drafts: ModDraftDto[] }>(mia.get(`${base}/mods/health-checks`))).drafts.find((d) => d.id === broken.id)!;
		expect(shown.problems[0]).toMatchObject({ path, message: "unknown field retry" });
		// A person's draft is never applied by this setting.
		const persons = await createDraft(t.deps.db, place, { modId: "health-checks", summary: "Three retries", changes: { [path]: text.replace("retries: 1", "retries: 3") }, by: mia.id });
		expect(persons.status).toBe("open");
		await t.deps.db.update(workspace).set({ modAiChanges: "review" }).where(eq(workspace.id, wsId));
	});
});
