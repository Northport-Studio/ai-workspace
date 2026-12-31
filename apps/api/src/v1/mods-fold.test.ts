/**
 * Folding mods into core apps (plan O59, D5): tickets and plan into Items, everything into Files. A folded mod is not a
 * mod any more: it is not listed nor active, can't be turned on (409 `mod_folded`), and its feature stays on in core;
 * the org's fold of the install rows is idempotent and undoes.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ActiveMod, FoldModsResult, ModSummary } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import { modInstall } from "../db/schema/index.ts";
import { createTestApp, okJson, type TestApp, type TestUser } from "../testing/harness.ts";

describe("mods fold", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let orgId: string;
	let wsId: string;
	let base: string;
	const json = okJson;
	const installs = (modId: string) => t.deps.db.select().from(modInstall).where(and(eq(modInstall.orgId, orgId), eq(modInstall.modId, modId)));
	const fold = (who: TestUser, body: Record<string, unknown>) => who.post(`/v1/orgs/${orgId}/mods/fold`, body);

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop" });
		base = `/v1/workspaces/${wsId}`;
	});
	afterAll(() => t.close());

	test("folded mods are not active nor listed, and can't be turned on", async () => {
		const active = (await json<{ mods: ActiveMod[] }>(mia.get(`${base}/active-mods`))).mods.map((m) => m.id);
		for (const id of ["tickets", "plan", "everything", "calendar"]) expect(active).not.toContain(id);
		const listed = (await json<{ mods: ModSummary[] }>(mia.get(`${base}/mods`))).mods.map((m) => m.id);
		for (const id of ["tickets", "plan", "everything"]) expect(listed).not.toContain(id);
		const enabled = await alex.put(`${base}/mods/plan/enabled`, { scope: "workspace", enabled: true });
		expect(enabled.status).toBe(409);
		expect(await enabled.json()).toMatchObject({ code: "mod_folded", foldedInto: "items" });
	});

	test("a folded mod's feature stays on", async () => {
		const res = await mia.get(`${base}/cycles`);
		expect(res.status).not.toBe(404);
	});

	test("only org admins fold", async () => {
		expect((await fold(mia, {})).status).toBe(403);
	});

	test("fold marks installs, adds calendar where plan was, is idempotent and undoes", async () => {
		await t.deps.db.insert(modInstall).values({ orgId, modId: "plan", scope: "workspace", scopeId: wsId, source: "byyard", version: "1.0.0", enabled: false, installedBy: alex.id });
		const first = await json<FoldModsResult>(fold(alex, {}));
		// Other folds (other waves' mods) may join these three; these are the ones W23, W24 and A14 fold.
		expect(first.folded.map((f) => f.id)).toEqual(expect.arrayContaining(["everything", "plan", "tickets"]));
		expect(first.folded.find((f) => f.id === "plan")).toMatchObject({ into: "items", installs: 2 });
		const plan = await installs("plan");
		expect(plan.every((r) => r.foldedInto === "items")).toBe(true);
		const calendar = await installs("calendar");
		expect(calendar.map((r) => [r.scope, r.enabled]).sort()).toEqual([
			["org", true],
			["workspace", false],
		]);

		const again = await json<FoldModsResult>(fold(alex, {}));
		expect(again).toEqual(first);
		expect(await installs("plan")).toHaveLength(2);
		expect(await installs("calendar")).toHaveLength(2);

		expect((await fold(alex, { mods: ["checklist"] })).status).toBe(400);

		await json<FoldModsResult>(fold(alex, { undo: true }));
		const left = await installs("plan");
		expect(left.map((r) => [r.scope, r.foldedInto])).toEqual([["workspace", null]]);
		expect(await installs("calendar")).toHaveLength(0);
		expect(await installs("tickets")).toHaveLength(0);
		// Undoing the org's fold of the rows doesn't make them mods again.
		expect((await alex.put(`${base}/mods/plan/enabled`, { scope: "workspace", enabled: true })).status).toBe(409);
	});
});
