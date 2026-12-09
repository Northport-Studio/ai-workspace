/**
 * Signing in again after a change: a draft that asks each member for a new key of their own is approved, every
 * member's keys for the mod are stale, and a member who saves theirs is done (mod page, setup and Home read it).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ModDraftDto, ModReauthDto, ModReauthList } from "@yard/shared/contract";
import { modSource } from "../db/schema/index.ts";
import { createTestApp, okJson, type TestApp, type TestUser } from "../testing/harness.ts";

const MANIFEST = { id: "payouts", name: "Stripe payouts", version: "1.0.0", needs: ["secret: STRIPE_ORG"], setup: "setup.yaml" };
const FILES = { "mod.json": JSON.stringify(MANIFEST), "setup.yaml": "steps:\n  - { type: secret, name: STRIPE_ORG }\n" };

describe("mods: re-authorise after a change", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let base: string;
	const json = okJson;

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		const wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop" });
		base = `/v1/workspaces/${wsId}`;
		await t.deps.db.insert(modSource).values({ orgId, modId: "payouts", home: "workspace", homeId: wsId, files: FILES, rev: 1 });
		await json(alex.put(`${base}/mods/payouts/enabled`, { scope: "workspace", enabled: true }));
	});
	afterAll(() => t.close());

	test("nothing waits before a change asks for more", async () => {
		expect(await json<ModReauthDto>(mia.get(`${base}/mods/payouts/reauth`))).toEqual({ modId: "payouts", asks: [], mine: [], since: null, done: 0, members: 0 });
		expect((await json<ModReauthList>(mia.get(`${base}/mod-reauth`))).items).toEqual([]);
	});

	test("an approved change that asks each member for a key marks everyone's stale until they give it", async () => {
		const next = { ...MANIFEST, version: "1.1.0", needs: ["secret: STRIPE_ORG", "secret: STRIPE_KEY person"] };
		const draft = await json<ModDraftDto>(mia.post(`${base}/mods/payouts/drafts`, { summary: "Each member's own key", files: { "mod.json": JSON.stringify(next), "setup.yaml": "steps:\n  - { type: secret, name: STRIPE_ORG }\n  - { type: secret, name: STRIPE_KEY }\n" } }));
		// New access on a workspace mod: an org admin approves it.
		expect((await mia.post(`${base}/mods/payouts/drafts/${draft.id}/decision`, { decision: "approve" })).status).toBe(403);
		await json(alex.post(`${base}/mods/payouts/drafts/${draft.id}/decision`, { decision: "approve" }));

		const mine = await json<ModReauthDto>(mia.get(`${base}/mods/payouts/reauth`));
		expect(mine).toMatchObject({ asks: [{ name: "STRIPE_KEY", kind: "secret", scopes: [], setupStep: 2 }], mine: ["STRIPE_KEY"], done: 0, members: 2 });
		expect(mine.since).toBeString();
		expect((await json<ModReauthList>(mia.get(`${base}/mod-reauth`))).items).toMatchObject([{ modId: "payouts", name: "Stripe payouts", asks: ["STRIPE_KEY"] }]);

		// Mia saves hers: she is done, Alex still has to.
		await json(mia.put(`${base}/mods/payouts/secrets/STRIPE_KEY`, { scope: "person", value: "sk_test_mia" }));
		expect(await json<ModReauthDto>(mia.get(`${base}/mods/payouts/reauth`))).toMatchObject({ mine: [], done: 1, members: 2 });
		expect((await json<ModReauthList>(mia.get(`${base}/mod-reauth`))).items).toEqual([]);
		expect((await json<ModReauthDto>(alex.get(`${base}/mods/payouts/reauth`))).mine).toEqual(["STRIPE_KEY"]);
	});
});
