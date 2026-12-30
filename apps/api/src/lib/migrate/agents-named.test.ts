/** DM27: the `agents-named` job names the agents an org uses, links its accounts and records project defaults. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { agent, agentAccount, agentAccountProject, agentDefault, org, project, workspaceAgent } from "../../db/schema/index.ts";
import { createTestApp, type TestApp } from "../../testing/harness.ts";
import { agentsNamedJob } from "./jobs/agents-named.ts";
import { runJob } from "./run.ts";

let t: TestApp;
let orgId: string;
let ws: string;
let ws2: string;
let codexAccount: string;
let linkedAlready: string;
let other: string;

beforeAll(async () => {
	t = await createTestApp();
	const owner = await t.signUp("owner@named.dev");
	orgId = await t.createOrg(owner, "Named");
	ws = await t.addWorkspace(orgId, owner, { slug: "alpha", name: "Alpha" });
	ws2 = await t.addWorkspace(orgId, owner, { slug: "beta", name: "Beta" });
	const { db } = t.deps;
	await db.insert(workspaceAgent).values([
		{ workspaceId: ws, provider: "claude", name: "Builder", model: "sonnet", position: 0 },
		// The same provider and model in another project: one agent.
		{ workspaceId: ws2, provider: "claude", name: "Writer", model: "sonnet", position: 0 },
	]);
	await db.update(project).set({ defaultAgent: "codex" }).where(eq(project.id, ws2));
	await db.update(org).set({ defaultAgent: "claude", defaultModel: "sonnet" }).where(eq(org.id, orgId));
	const [a] = await db.insert(agentAccount).values({ userId: owner.id, provider: "codex", label: "Work", status: "active" }).returning();
	codexAccount = a!.id;
	await db.insert(agentAccountProject).values({ accountId: codexAccount, workspaceId: ws2, userId: owner.id, provider: "codex" });
	// An agent people made already, and an account linked to it: both kept.
	const [made] = await db.insert(agent).values({ orgId, name: "Claude Code", provider: "gemini" as never, model: "x" }).returning();
	other = made!.id;
	const [b] = await db.insert(agentAccount).values({ userId: owner.id, provider: "claude", label: "Linked", status: "active", agentId: other }).returning();
	linkedAlready = b!.id;
}, 60_000);
afterAll(() => t.close());

test("one agent per provider and model, crew marked, accounts linked, defaults recorded; a rerun writes nothing", async () => {
	expect(await runJob(t.deps, agentsNamedJob, orgId, "api_t")).toBe("done");
	const { db } = t.deps;
	const agents = await db.select().from(agent).where(eq(agent.orgId, orgId));
	const shape = agents.map((a) => [a.name, a.provider, a.model, a.isCrew]).sort();
	// "Claude Code" was taken by the agent people made: the new one is "Claude Code 2".
	expect(shape).toEqual([
		["Builder", "claude", "sonnet", true],
		["Claude Code", "gemini", "x", false],
		["Claude Code 2", "claude", "opus", false],
		["Codex", "codex", expect.any(String), false],
	].sort());
	const codex = agents.find((a) => a.provider === "codex")!;
	const [acct] = await db.select().from(agentAccount).where(eq(agentAccount.id, codexAccount));
	expect(acct!.agentId).toBe(codex.id);
	const [kept] = await db.select().from(agentAccount).where(eq(agentAccount.id, linkedAlready));
	expect(kept!.agentId).toBe(other);
	const defaults = await db.select().from(agentDefault).where(eq(agentDefault.orgId, orgId));
	const builder = agents.find((a) => a.name === "Builder")!;
	expect(defaults.map((d) => [d.scopeKind, d.scopeId, d.agentId]).sort()).toEqual(
		[
			["org", null, builder.id],
			["project", ws2, codex.id],
		].sort(),
	);

	// Run again from the start (as a cut-off run resumed by hand would): nothing new.
	await agentsNamedJob.run({ deps: t.deps, scopeId: orgId, done: 0, progress: async () => {} });
	expect(await db.select().from(agent).where(eq(agent.orgId, orgId))).toHaveLength(agents.length);
	expect(await db.select().from(agentDefault).where(eq(agentDefault.orgId, orgId))).toHaveLength(defaults.length);
	void ws;
});
