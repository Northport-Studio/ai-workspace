/**
 * Health checks as files of the health-checks mod (prototype `mod-config`): the workspace's flows read as
 * `checks/*.yaml`, changed by hand (saved at once) or through drafts that a person approves, refines or rejects, and
 * an agent's draft that waits for review or applies at once as the workspace says.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Flow, ModDraftDto, ModLiveFiles, ModSettings } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { flow, monitorEnvironment, runner, workspace } from "../db/schema/index.ts";
import { createDraft } from "../lib/mods/drafts.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

describe("health checks as mod files", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let orgId: string;
	let wsId: string;
	let otherWs: string;
	let base: string;
	let checkout: Flow;
	const json = async <T>(res: Response | Promise<Response>) => {
		const r = await res;
		if (r.status !== 200) throw new Error(`${r.status}: ${await r.text()}`);
		return (await r.json()) as T;
	};
	const files = async () => json<ModLiveFiles>(mia.get(`${base}/mods/health-checks/live-files`));
	const flowRow = async (id: string) => (await t.deps.db.select().from(flow).where(eq(flow.id, id)))[0];

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "mia@northport.dev", role: "member" })).json()) as { url: string };
		mia = await t.signUp("mia@northport.dev", "Mia Chen");
		await mia.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
		const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash", version: "0.23.0" }).returning();
		const [ws, other] = await t.deps.db
			.insert(workspace)
			.values([
				{ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id },
				{ orgId, slug: "blog", name: "Blog", status: "ready", runnerId: host!.id, createdBy: alex.id },
			])
			.returning();
		wsId = ws!.id;
		otherWs = other!.id;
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

	test("a change by hand is saved at once and kept as an approved draft; a broken one changes nothing", async () => {
		const path = "checks/checkout-works.yaml";
		const text = (await files()).files[path]!;
		const saved = await json<{ draft: ModDraftDto }>(mia.put(`${base}/mods/health-checks/live-files`, { summary: "Retry the login once", files: { [path]: text.replace("    post:", "    retries: 1\n    post:").replace(/^active: (\w+)$/m, "active: $1\nenvironment: staging") } }));
		expect(saved.draft.status).toBe("approved");
		const row = (await flowRow(checkout.id))!;
		expect(row.steps[0]!.retries).toBe(1);
		expect(row.environmentId).not.toBeNull();

		const broken = await mia.put(`${base}/mods/health-checks/live-files`, { summary: "Oops", files: { [path]: "name: Checkout works\nretry: 2\n" } });
		expect(broken.status).toBe(400);
		expect((await flowRow(checkout.id))!.steps[0]!.retries).toBe(1);
		const unknownEnv = await mia.put(`${base}/mods/health-checks/live-files`, { summary: "Prod", files: { [path]: (await files()).files[path]!.replace("environment: staging", "environment: production") } });
		expect(unknownEnv.status).toBe(400);
		const outside = await mia.put(`${base}/mods/health-checks/live-files`, { summary: "Rename", files: { "mod.json": "{}" } });
		expect(outside.status).toBe(400);
		// Nothing waits from the failed saves.
		const detail = await json<{ drafts: ModDraftDto[] }>(mia.get(`${base}/mods/health-checks`));
		expect(detail.drafts.filter((d) => d.status === "open")).toEqual([]);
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
		const there = await json<ModLiveFiles>(mia.get(`/v1/workspaces/${otherWs}/mods/health-checks/live-files`));
		expect(there.live).toEqual([]);
		const detail = await json<{ drafts: ModDraftDto[] }>(mia.get(`/v1/workspaces/${otherWs}/mods/health-checks`));
		expect(detail.drafts).toEqual([]);
	});

	test("an agent's change waits for review unless the workspace applies AI changes at once", async () => {
		const place = { orgId, workspaceId: wsId, userId: mia.id };
		const path = "checks/checkout-works.yaml";
		const settings = await json<ModSettings>(mia.get(`${base}/mod-settings`));
		expect(settings).toEqual({ aiChanges: "review", canChange: false });
		expect((await mia.patch(`${base}/mod-settings`, { aiChanges: "apply" })).status).toBe(403);

		const text = (await files()).files[path]!;
		const waiting = await createDraft(t.deps.db, place, { modId: "health-checks", summary: "Two retries", changes: { [path]: text.replace("retries: 1", "retries: 2") }, by: mia.id, ai: true });
		expect(waiting.status).toBe("open");
		expect((await flowRow(checkout.id))!.steps[0]!.retries).toBe(1);
		await json(mia.post(`${base}/mods/health-checks/drafts/${waiting.id}/decision`, { decision: "reject" }));

		expect(await json<ModSettings>(alex.patch(`${base}/mod-settings`, { aiChanges: "apply" }))).toEqual({ aiChanges: "apply", canChange: true });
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
