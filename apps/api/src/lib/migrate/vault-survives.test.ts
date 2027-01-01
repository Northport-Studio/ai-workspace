/**
 * R2 of plan D: a sealed value's AAD holds its scope, owner and name, so the data migrations must never change a
 * sealed row. Every row in `secret` and `sealed_secret` of a production-shaped fixture is byte-for-byte the same after
 * all the jobs, and every master-key row still opens to its value. (`sealed_secret` envelopes open only on a runner
 * holding the org's vault; that they are unchanged is what keeps them opening.)
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { asc, eq } from "drizzle-orm";
import { actionSecret, agent, agentAccount, agentAccountProject, agentDefault, appEnv, conversation, conversationMember, githubIdentity, monitorEnvironment, monitorEnvVar, orgVault, project, sealedSecret, secret, secretName, workspaceAgent } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { DataMigrations } from "./index.ts";

let t: TestApp;
let owner: TestUser;
let orgId: string;
let accountId: string;
let wsId: string;
const values = new Map<string, { scope: "user" | "org"; owner: string; value: string }>();

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@vault.dev");
	const member = await t.addMember(owner, (orgId = await t.createOrg(owner, "Vault")), "member@vault.dev");
	const ws = await t.addWorkspace(orgId, owner, { slug: "atlas", name: "Atlas" });
	const ws2 = await t.addWorkspace(orgId, owner, { slug: "maps", name: "Maps" });
	const put = async (scope: "user" | "org", ownerId: string, name: string, value: string) => {
		await t.deps.secrets.put(scope, ownerId, name, value);
		values.set(`${scope}/${ownerId}/${name}`, { scope, owner: ownerId, value });
	};

	const [acs] = await t.deps.db.insert(actionSecret).values({ orgId, workspaceId: ws, name: "STRIPE_KEY", scope: "workspace", empty: false }).returning();
	await put("org", orgId, `action-secret:${acs!.id}`, "sk_live_fixture");
	const [env] = await t.deps.db.insert(appEnv).values({ orgId, workspaceId: ws2, scope: "workspace", name: "DATABASE_URL", secret: true }).returning();
	await put("org", orgId, `app-env:${env!.id}`, "postgres://fixture");
	const [menv] = await t.deps.db.insert(monitorEnvironment).values({ orgId, workspaceId: ws, name: "production" }).returning();
	const [mvar] = await t.deps.db.insert(monitorEnvVar).values({ environmentId: menv!.id, name: "API_TOKEN", secret: true }).returning();
	await put("org", orgId, `monitor-env:${mvar!.id}`, "tok_fixture");
	// A person's GitHub token (DM36 keeps `github` as its name) and an agent account's sign-in.
	await t.deps.db.insert(githubIdentity).values({ userId: member.id, kind: "pat", githubId: 99, login: "member", email: "member@vault.dev" });
	await put("user", member.id, "github", "ghp_fixture");
	await put("org", orgId, "agent:acc_fixture", '{"token":"fixture"}');
	// An agent account (DM27 links it to a named agent), its sealed sign-in, a crew agent and a project default.
	const [acct] = await t.deps.db.insert(agentAccount).values({ userId: member.id, provider: "claude", label: "Work", status: "active", isActive: true }).returning();
	accountId = acct!.id;
	wsId = ws;
	await put("user", member.id, `agent:${accountId}`, '{"bundle":"fixture"}');
	await t.deps.db.insert(agentAccountProject).values({ accountId, workspaceId: ws, userId: member.id, provider: "claude" });
	await t.deps.db.insert(workspaceAgent).values({ workspaceId: ws, provider: "claude", name: "Builder", model: "sonnet", position: 0 });
	await t.deps.db.update(project).set({ defaultAgent: "claude" }).where(eq(project.id, ws));
	// Rows sealed to the org's vault: opaque here, and must stay so.
	const [vault] = await t.deps.db.insert(orgVault).values({ orgId, publicKey: "pk_fixture", fingerprint: "fp" }).returning();
	await t.deps.db.insert(sealedSecret).values([
		{ id: "sls_1", scope: "org", ownerId: orgId, name: `action-secret:${acs!.id}`, vaultId: vault!.id, envelope: "v1.ZW52ZWxvcGUtb25l" },
		{ id: "sls_2", scope: "user", ownerId: member.id, name: "github", vaultId: vault!.id, envelope: "v1.ZW52ZWxvcGUtdHdv" },
		{ id: "sls_3", scope: "user", ownerId: member.id, name: `agent:${accountId}`, vaultId: vault!.id, envelope: "v1.ZW52ZWxvcGUtdGhyZWU" },
	]);
	// Two DMs between the same pair, for the merge job to have something to do.
	for (const w of [ws, ws2]) {
		const [c] = await t.deps.db.insert(conversation).values({ orgId, workspaceId: w, kind: "dm", createdBy: owner.id }).returning();
		await t.deps.db.insert(conversationMember).values([owner, member].map((u) => ({ conversationId: c!.id, userId: u.id })));
	}
});
afterAll(() => t.close());

test("every sealed row is unchanged after all the data migrations, and opens", async () => {
	const plainBefore = await t.deps.db.select().from(secret).orderBy(asc(secret.id));
	const sealedBefore = await t.deps.db.select().from(sealedSecret).orderBy(asc(sealedSecret.id));

	const report = await new DataMigrations(t.deps).run();
	expect(report.failed).toBe(0);
	expect(report.done).toBeGreaterThan(0);
	// A second pass does nothing.
	expect((await new DataMigrations(t.deps).run()).done).toBe(0);

	expect(await t.deps.db.select().from(secret).orderBy(asc(secret.id))).toEqual(plainBefore);
	expect(await t.deps.db.select().from(sealedSecret).orderBy(asc(sealedSecret.id))).toEqual(sealedBefore);
	for (const [key, { scope, owner: ownerId, value }] of values) {
		const name = key.split("/").slice(2).join("/");
		expect(await t.deps.secrets.get(scope, ownerId, name)).toBe(value);
	}
	// The names are views pointing at those same rows.
	const names = await t.deps.db.select().from(secretName);
	expect(names.map((n) => n.name).sort()).toEqual(["API_TOKEN", "DATABASE_URL", "STRIPE_KEY"]);
	for (const n of names) expect(values.has(`${n.sealedScope}/${n.sealedOwner}/${n.sealedName}`)).toBe(true);
	// DM27 named the agents in use and linked the account, without touching its sealed sign-in.
	const agents = await t.deps.db.select().from(agent).where(eq(agent.orgId, orgId));
	expect(agents.map((a) => [a.name, a.model, a.isCrew]).sort()).toEqual([
		["Builder", "sonnet", true],
		["Claude Code", "opus", false],
	]);
	const [linked] = await t.deps.db.select().from(agentAccount).where(eq(agentAccount.id, accountId));
	expect(linked!.agentId).toBe(agents.find((a) => a.model === "opus")!.id);
	const defaults = await t.deps.db.select().from(agentDefault).where(eq(agentDefault.orgId, orgId));
	expect(defaults).toEqual([{ orgId, scopeKind: "project", scopeId: wsId, agentId: linked!.agentId!, accountId: null }]);
});
