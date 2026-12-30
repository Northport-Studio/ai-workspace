/**
 * DM38 secret names: admins name a secret and enter its value, rename it without touching the stored row, and decide
 * whether members see it; members ask for one; a run's use of a named value is counted.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { asc, eq } from "drizzle-orm";
import { secret, secretName } from "../db/schema/index.ts";
import { customerSecretForRunner } from "../lib/vault.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let outsider: TestUser;
let orgId: string;
type View = { id: string; name: string; state: string; visibility: string; useCount: number; lastUsedAt: string | null; requestedAt: string | null };

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@names.dev");
	orgId = await t.createOrg(owner, "Names");
	member = await t.addMember(owner, orgId, "member@names.dev");
	outsider = await t.signUp("outsider@names.dev");
	await t.createOrg(outsider, "Elsewhere");
}, 60_000);
afterAll(() => t.close());

const names = async (who: TestUser) => ((await (await who.get(`/v1/orgs/${orgId}/secret-names`)).json()) as { names: View[] }).names;

test("create, rename and share: the stored value's row is never rewritten", async () => {
	const res = await owner.post(`/v1/orgs/${orgId}/secret-names`, { name: "STRIPE_KEY", value: "sk_test_named" });
	expect(res.status).toBe(200);
	const made = (await res.json()) as View;
	expect(made).toMatchObject({ name: "STRIPE_KEY", state: "set", visibility: "owners", useCount: 0 });
	const stored = await t.deps.db.select().from(secret).where(eq(secret.name, `secret:${made.id}`));
	expect(stored).toHaveLength(1);

	// Members see only names shared with them.
	expect(await names(member)).toEqual([]);
	expect((await member.patch(`/v1/orgs/${orgId}/secret-names/${made.id}`, { name: "NOPE" })).status).toBe(403);
	expect((await outsider.get(`/v1/orgs/${orgId}/secret-names`)).status).toBe(404);

	const renamed = await owner.patch(`/v1/orgs/${orgId}/secret-names/${made.id}`, { name: "STRIPE_SECRET", visibility: "members" });
	expect(renamed.status).toBe(200);
	expect(((await renamed.json()) as View).name).toBe("STRIPE_SECRET");
	expect((await names(member)).map((n) => n.name)).toEqual(["STRIPE_SECRET"]);
	expect(await t.deps.db.select().from(secret).where(eq(secret.name, `secret:${made.id}`))).toEqual(stored);
	expect(await t.deps.secrets.get("org", orgId, `secret:${made.id}`)).toBe("sk_test_named");

	// The same name twice in one place: refused.
	expect((await owner.post(`/v1/orgs/${orgId}/secret-names`, { name: "STRIPE_SECRET", value: "x" })).status).toBe(409);
	// Another org's admin cannot reach it.
	expect((await outsider.patch(`/v1/orgs/${orgId}/secret-names/${made.id}`, { name: "MINE" })).status).toBe(404);
});

test("a requested secret is listed as requested, and set once an admin enters it", async () => {
	const res = await member.post(`/v1/orgs/${orgId}/secret-names/requests`, { name: "OPENAI_KEY" });
	expect(res.status).toBe(200);
	const asked = (await res.json()) as View;
	expect(asked).toMatchObject({ name: "OPENAI_KEY", state: "requested" });
	expect(asked.requestedAt).not.toBeNull();
	expect((await names(member)).find((n) => n.id === asked.id)?.state).toBe("requested");
	expect((await member.put(`/v1/orgs/${orgId}/secret-names/${asked.id}/value`, { value: "sk-nope" })).status).toBe(403);
	const set = await owner.put(`/v1/orgs/${orgId}/secret-names/${asked.id}/value`, { value: "sk-entered" });
	expect(set.status).toBe(200);
	expect(((await set.json()) as View).state).toBe("set");
});

test("a run resolving a named value counts the use; names over other rows keep their value where it is set", async () => {
	const [row] = await t.deps.db.select().from(secretName).where(eq(secretName.name, "STRIPE_SECRET")).orderBy(asc(secretName.id));
	expect(await customerSecretForRunner(t.deps, "org", orgId, row!.sealedName)).toEqual({ plain: "sk_test_named" });
	await customerSecretForRunner(t.deps, "org", orgId, row!.sealedName);
	const [after] = await t.deps.db.select().from(secretName).where(eq(secretName.id, row!.id));
	expect(after!.useCount).toBe(2);
	expect(after!.lastUsedAt).not.toBeNull();

	const [view] = await t.deps.db
		.insert(secretName)
		.values({ orgId, name: "DATABASE_URL", sealedScope: "org", sealedOwner: orgId, sealedName: "app-env:env_x", visibility: "owners" })
		.returning();
	expect((await owner.put(`/v1/orgs/${orgId}/secret-names/${view!.id}/value`, { value: "x" })).status).toBe(409);
	expect((await names(owner)).find((n) => n.id === view!.id)?.state).toBe("missing");
});

test("a project secret is taken sealed only: plaintext is refused and never stored", async () => {
	const ws = await t.addWorkspace(orgId, owner, { slug: "sealed-only", name: "Sealed only" });
	const path = `/v1/projects/${ws}/secrets/PLAIN_TRY`;
	expect((await owner.put(path, { value: "sk-plaintext-never" })).status).toBe(400);
	const sealed = { id: "sec_aaaaaaaaaaaaaaaaaaaaaaaaaa", sealed: `yv1.vlt_nosuchvault.${"A".repeat(43)}.${"B".repeat(16)}.${"C".repeat(22)}` };
	expect((await owner.put(path, { sealed, value: "sk-plaintext-never" })).status).toBe(400);
	const stored = await t.deps.db.select().from(secret);
	expect(JSON.stringify(stored)).not.toContain("sk-plaintext-never");
	expect((await outsider.put(path, { sealed })).status).toBe(404);
	const listed = (await (await owner.get(`/v1/projects/${ws}/secrets`)).json()) as { names: { name: string }[] };
	expect(listed.names.map((n) => n.name)).not.toContain("PLAIN_TRY");
});
