/**
 * Who runs a turn (`Crew.pick`, `Agents.resolve`): the walk down a rule's list, past agents that are off and accounts
 * signed out or out of usage, what happens at its end, and that one person's account never serves another's turn.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { AGENT_CATALOG } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { agentAccount, agentAccountWorkspace, agentUsageLimit, chatMessage, chatQueue, crewRule, crewRuleOverride, runner, workspace, workspaceAgent, workspaceMember, container } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let orgId: string;
let ctrId: string;
let claudeAgent: string;
let codexAgent: string;
let ruleId: string;

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };
const prompts: string[] = [];
const account = async (who: TestUser, provider: "claude" | "codex", label: string, over: Partial<typeof agentAccount.$inferInsert> = {}) => {
	const [row] = await t.deps.db.insert(agentAccount).values({ userId: who.id, provider, label, status: "active", ...over }).returning();
	await t.deps.secrets.put("user", who.id, `agent:${row!.id}`, `bundle-of-${label}`);
	return row!;
};
const bind = (accountId: string, who: TestUser, provider: "claude" | "codex", position: number, allowedRules: string[] | null = null) => t.deps.db.insert(agentAccountWorkspace).values({ accountId, workspaceId: wsId, userId: who.id, provider, position, allowedRules });
const outOfUsage = (key: string, who: TestUser, provider: "claude" | "codex", resetsAt: Date | null = null) => t.deps.db.insert(agentUsageLimit).values({ key, userId: who.id, provider, resetsAt });
const fallback = (containerId: string | null = null) => ({ workspaceId: wsId, containerId });

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah Berg");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.40.0", capabilities: caps }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: hannah.id, role: "editor" }).onConflictDoNothing();
	const [ctr] = await db.insert(container).values({ workspaceId: wsId, slug: "checkout", title: "Checkout", instructions: "x", status: "draft" }).returning();
	ctrId = ctr!.id;
	links.isOnline = () => true;
	links.version = () => "0.40.0";
	links.capabilities = () => caps;
	links.call = (async () => ({ ok: true })) as never;
	links.openStream = (async (_r: string, _m: string, params: { prompt: string }) => {
		prompts.push(params.prompt);
		return { sid: `s${prompts.length}`, runnerId: r!.id, write() {}, close() {}, onData: (listener: (e: unknown) => void) => void queueMicrotask(() => listener({ type: "done", code: 0 })), onEnd() {} };
	}) as never;
	const docs = new Map<string, Y.Doc>();
	rooms.read = (async (id: string, _r: string, read: (doc: Y.Doc) => unknown) => read(docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!)) as never;
	rooms.drop = () => {};
}, 60_000);
afterAll(() => t.close());

beforeEach(async () => {
	const { db } = t.deps;
	await db.delete(agentUsageLimit);
	await db.delete(agentAccount);
	await db.delete(chatQueue);
	await db.delete(crewRule).where(eq(crewRule.workspaceId, wsId));
	await db.delete(workspaceAgent).where(eq(workspaceAgent.workspaceId, wsId));
	const [a] = await db.insert(workspaceAgent).values({ workspaceId: wsId, provider: "claude", name: "Claude Code", model: "sonnet", position: 0, instructions: "Keep it small." }).returning();
	const [b] = await db.insert(workspaceAgent).values({ workspaceId: wsId, provider: "codex", name: "Codex", position: 1 }).returning();
	claudeAgent = a!.id;
	codexAgent = b!.id;
	const [rule] = await db.insert(crewRule).values({ workspaceId: wsId, name: "Writing code", instructions: "Run the tests first.", agentIds: [claudeAgent, codexAgent], isDefault: true, position: 0 }).returning();
	ruleId = rule!.id;
	await db.update(workspace).set({ crewNoOneLeft: "ask" }).where(eq(workspace.id, wsId));
});

describe("walking a rule", () => {
	test("the first agent free does the work, with its model and the rule that picked it", async () => {
		const mine = await account(alex, "claude", "Personal");
		const got = await t.deps.agents.resolve(alex.id, {}, fallback());
		expect(got).toMatchObject({ provider: "claude", model: "sonnet", accountId: mine.id, agentId: claudeAgent, ruleId, skipped: [], noOneLeft: null });
	});

	test("signed out, out of usage and off are walked past; the next agent takes it and says why", async () => {
		const expired = await account(alex, "claude", "Old", { status: "expired" });
		const codex = await account(alex, "codex", "Codex");
		let got = await t.deps.agents.resolve(alex.id, {}, fallback());
		expect(got).toMatchObject({ provider: "codex", accountId: codex.id, agentId: codexAgent, skipped: [{ name: "Claude Code", why: "signed_out" }] });

		await t.deps.db.update(agentAccount).set({ status: "active" }).where(eq(agentAccount.id, expired.id));
		await outOfUsage(expired.id, alex, "claude");
		got = await t.deps.agents.resolve(alex.id, {}, fallback());
		expect(got).toMatchObject({ provider: "codex", skipped: [{ name: "Claude Code", why: "out_of_usage" }] });

		await t.deps.db.delete(agentUsageLimit);
		await t.deps.db.update(workspaceAgent).set({ enabled: false }).where(eq(workspaceAgent.id, claudeAgent));
		got = await t.deps.agents.resolve(alex.id, {}, fallback());
		expect(got).toMatchObject({ provider: "codex", skipped: [{ name: "Claude Code", why: "disabled" }] });
	});

	test("across a person's accounts in their order: the next one when usage runs out, past one limited to other rules", async () => {
		const first = await account(alex, "claude", "First");
		const second = await account(alex, "claude", "Second");
		const third = await account(alex, "claude", "Third");
		await bind(first.id, alex, "claude", 0);
		await bind(second.id, alex, "claude", 1, ["crw_other"]);
		await bind(third.id, alex, "claude", 2, [ruleId]);
		expect((await t.deps.agents.resolve(alex.id, {}, fallback())).accountId).toBe(first.id);
		await outOfUsage(first.id, alex, "claude");
		// `second` serves other rules only, so it is `third` and not the next agent's turn.
		const got = await t.deps.agents.resolve(alex.id, {}, fallback());
		expect(got).toMatchObject({ provider: "claude", accountId: third.id, agentId: claudeAgent });
	});

	test("an account usage came back for counts again", async () => {
		const mine = await account(alex, "claude", "Mine");
		await outOfUsage(mine.id, alex, "claude", new Date(Date.now() - 1000));
		expect(await t.deps.agents.resolve(alex.id, {}, fallback())).toMatchObject({ accountId: mine.id, noOneLeft: null });
	});

	test("at the end of the list it follows crew_no_one_left, and with nobody signed in it says so", async () => {
		await expect(t.deps.agents.resolve(alex.id, {}, fallback())).rejects.toMatchObject({ status: 412, code: "agent_not_connected" });
		const mine = await account(alex, "claude", "Mine");
		await outOfUsage(mine.id, alex, "claude");
		expect(await t.deps.agents.resolve(alex.id, {}, fallback())).toMatchObject({ accountId: mine.id, noOneLeft: "ask" });
		await t.deps.db.update(workspace).set({ crewNoOneLeft: "wait" }).where(eq(workspace.id, wsId));
		expect(await t.deps.agents.resolve(alex.id, {}, fallback())).toMatchObject({ accountId: mine.id, noOneLeft: "wait" });
	});

	test("an explicit choice wins and never falls to another agent; a project's change comes before the workspace's list", async () => {
		const claude = await account(alex, "claude", "Claude");
		const codex = await account(alex, "codex", "Codex");
		expect((await t.deps.agents.resolve(alex.id, { agentId: codexAgent }, fallback())).accountId).toBe(codex.id);
		await outOfUsage(claude.id, alex, "claude");
		expect(await t.deps.agents.resolve(alex.id, { agentId: claudeAgent }, fallback())).toMatchObject({ accountId: claude.id, noOneLeft: "ask" });
		await t.deps.db.delete(agentUsageLimit);
		await t.deps.db.insert(crewRuleOverride).values({ containerId: ctrId, ruleId, agentIds: [codexAgent] });
		expect((await t.deps.agents.resolve(alex.id, {}, fallback())).provider).toBe("claude");
		expect((await t.deps.agents.resolve(alex.id, {}, fallback(ctrId))).provider).toBe("codex");
		await expect(t.deps.agents.resolve(alex.id, { agentId: "wag_elsewhere" }, fallback())).rejects.toMatchObject({ status: 404 });
	});

	test("droppedModel: a model the account is not offered is dropped for a sealed account too", async () => {
		const mine = await account(alex, "codex", "Plan", { models: [{ id: "gpt-a", name: "A" }], modelsAt: new Date() });
		const copies = t.deps.sealed.copies;
		t.deps.sealed.copies = (async () => [{ digest: "d1" }]) as never;
		try {
			const got = await t.deps.agents.resolve(alex.id, { agentId: codexAgent, model: "gpt-old" }, fallback());
			expect(got).toMatchObject({ accountId: mine.id, droppedModel: "gpt-old", sealed: { kind: "credentials" } });
			expect(got.model).not.toBe("gpt-old");
		} finally {
			t.deps.sealed.copies = copies;
		}
	});
});

describe("a person's account never runs another person's turn", () => {
	test("the walk only ever sees the turn's own person, and asking for someone's account or binding it is a 404", async () => {
		const alexs = await account(alex, "claude", "Alex's");
		await bind(alexs.id, alex, "claude", 0);
		await expect(t.deps.agents.resolve(hannah.id, {}, fallback())).rejects.toMatchObject({ status: 412 });
		await expect(t.deps.agents.resolve(hannah.id, { accountId: alexs.id }, fallback())).rejects.toMatchObject({ status: 404, code: "agent_account_not_found" });
		const res = await hannah.put(`/v1/workspaces/${wsId}/agent-accounts`, { accounts: [{ accountId: alexs.id }] });
		expect(res.status).toBe(404);
		const hers = await account(hannah, "claude", "Hannah's");
		expect((await t.deps.agents.resolve(hannah.id, {}, fallback())).accountId).toBe(hers.id);
		expect((await t.deps.agents.resolve(alex.id, {}, fallback())).accountId).toBe(alexs.id);
		// What each sees of the workspace's bindings is their own.
		expect(((await (await hannah.get(`/v1/workspaces/${wsId}/agent-accounts`)).json()) as { accounts: unknown[] }).accounts).toEqual([]);
	});

	test("a queued message naming someone's account fails that turn rather than using it", async () => {
		const alexs = await account(alex, "claude", "Alex's");
		await account(hannah, "claude", "Hannah's");
		const chat = await t.deps.chats.create(wsId, null, hannah.id, { docId: "doc_crew" });
		const n = prompts.length;
		const res = await hannah.post(`/v1/chats/${chat.id}/messages`, { text: "Use his", accountId: alexs.id });
		expect(res.status).toBe(404);
		expect(prompts.length).toBe(n);
	});
});

describe("the prompt, the routes and new workspaces", () => {
	test("a turn is told its agent's and rule's instructions and the rules, and its message records them", async () => {
		await account(alex, "claude", "Mine");
		const chat = await t.deps.chats.create(wsId, null, alex.id, { docId: "doc_crew" });
		const n = prompts.length;
		expect((await alex.post(`/v1/chats/${chat.id}/messages`, { text: "Hello there", effort: "high" })).status).toBe(200);
		for (let i = 0; i < 500 && (prompts.length === n || (await t.deps.chats.isRunning(chat.id))); i++) await Bun.sleep(10);
		const prompt = prompts.at(-1)!;
		expect(prompt).toContain("You are Claude Code");
		expect(prompt).toContain("Keep it small.");
		expect(prompt).toContain("Run the tests first.");
		expect(prompt).toContain("- Writing code (the default): Claude Code, Codex");
		const [message] = await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, chat.id)).orderBy(chatMessage.seq).then((rows) => rows.filter((m) => m.role === "agent"));
		expect(message).toMatchObject({ workspaceAgentId: claudeAgent, ruleId, effort: "high" });
	});

	test("a person binds several accounts of a provider in order; only someone who may edit settings changes rules", async () => {
		const a = await account(alex, "claude", "A");
		const b = await account(alex, "claude", "B");
		const bound = await alex.put(`/v1/workspaces/${wsId}/agent-accounts`, { accounts: [{ accountId: b.id }, { accountId: a.id, allowedRules: [ruleId] }] });
		expect(bound.status).toBe(200);
		expect(((await bound.json()) as { accounts: unknown[] }).accounts).toEqual([expect.objectContaining({ accountId: b.id, position: 0, allowedRules: null }), expect.objectContaining({ accountId: a.id, position: 1, allowedRules: [ruleId] })]);
		expect((await hannah.patch(`/v1/crew-rules/${ruleId}`, { name: "Mine" })).status).toBe(403);
		expect((await hannah.get(`/v1/workspaces/${wsId}/crew`)).status).toBe(200);
		const elsewhere = await alex.patch(`/v1/crew-rules/${ruleId}`, { agentIds: ["wag_elsewhere"] });
		expect(elsewhere.status).toBe(404);
	});

	test("a project changes a rule, sees that it did, and resets it", async () => {
		const set = await hannah.put(`/v1/containers/${ctrId}/crew/${ruleId}`, { agentIds: [codexAgent], mode: "agent_picks" });
		expect(await set.json()).toMatchObject({ agentIds: [codexAgent], mode: "agent_picks", changed: true });
		const reset = await hannah.delete(`/v1/containers/${ctrId}/crew/${ruleId}`);
		expect(await reset.json()).toMatchObject({ agentIds: [claudeAgent, codexAgent], mode: "in_order", changed: false });
	});

	test("a project renames a rule and keeps its other changes; the workspace keeps its name", async () => {
		await hannah.put(`/v1/containers/${ctrId}/crew/${ruleId}`, { agentIds: [codexAgent] });
		const renamed = await hannah.put(`/v1/containers/${ctrId}/crew/${ruleId}`, { name: "Code here", instructions: "Only small diffs." });
		expect(await renamed.json()).toMatchObject({ name: "Code here", instructions: "Only small diffs.", agentIds: [codexAgent], changed: true });
		expect((await t.deps.crew.rule(wsId, "Code here", ctrId))?.id).toBe(ruleId);
		const workspaceList = (await (await hannah.get(`/v1/workspaces/${wsId}/crew`)).json()) as { rules: { id: string; name: string }[] };
		expect(workspaceList.rules.find((r) => r.id === ruleId)?.name).toBe("Writing code");
		await hannah.delete(`/v1/containers/${ctrId}/crew/${ruleId}`);
		expect((await t.deps.crew.rule(wsId, ruleId, ctrId))?.name).toBe("Writing code");
	});

	test("a rule deleted in one project sends its work to the default rule there, other projects keep it, and Reset brings it back", async () => {
		const [tests] = await t.deps.db.insert(crewRule).values({ workspaceId: wsId, name: "Tests", agentIds: [codexAgent], position: 1 }).returning();
		const [other] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "other", title: "Other", instructions: "x", status: "draft" }).returning();
		const removed = await hannah.put(`/v1/containers/${ctrId}/crew/${tests!.id}`, { removed: true });
		expect(await removed.json()).toMatchObject({ id: tests!.id, removed: true, changed: true });
		expect((await t.deps.crew.rules(wsId, ctrId)).map((r) => r.id)).toEqual([ruleId]);
		expect((await t.deps.crew.rule(wsId, "Tests", ctrId))?.id).toBe(ruleId);
		const listed = (await (await hannah.get(`/v1/containers/${ctrId}/crew`)).json()) as { rules: { id: string; removed?: boolean }[] };
		expect(listed.rules.find((r) => r.id === tests!.id)).toMatchObject({ removed: true });
		expect((await t.deps.crew.rule(wsId, "Tests", other!.id))?.id).toBe(tests!.id);
		const reset = await hannah.delete(`/v1/containers/${ctrId}/crew/${tests!.id}`);
		expect(await reset.json()).toMatchObject({ id: tests!.id, changed: false });
		expect((await t.deps.crew.rule(wsId, "Tests", ctrId))?.id).toBe(tests!.id);
		await t.deps.db.delete(container).where(eq(container.id, other!.id));
	});

	test("the default rule cannot be deleted, in a project or the workspace; deleting needs edit rights", async () => {
		expect((await hannah.put(`/v1/containers/${ctrId}/crew/${ruleId}`, { removed: true })).status).toBe(409);
		expect((await alex.delete(`/v1/crew-rules/${ruleId}`)).status).toBe(409);
		const [tests] = await t.deps.db.insert(crewRule).values({ workspaceId: wsId, name: "Tests", agentIds: [codexAgent], position: 1 }).returning();
		expect((await hannah.delete(`/v1/crew-rules/${tests!.id}`)).status).toBe(403);
		expect((await alex.delete(`/v1/crew-rules/${tests!.id}`)).status).toBe(200);
		expect((await t.deps.crew.rules(wsId, ctrId)).map((r) => r.id)).toEqual([ruleId]);
	});

	test("a new workspace is seeded with one agent per provider and a default rule, the organization's default first", async () => {
		await t.deps.db.execute(`UPDATE "org" SET default_agent = 'codex', default_model = 'gpt-5.5', default_effort = 'high' WHERE id = '${orgId}'`);
		const [fresh] = await t.deps.db.insert(workspace).values({ orgId, slug: "fresh", name: "Fresh", status: "ready", createdBy: alex.id }).returning();
		await t.deps.crew.seed(fresh!.id, orgId);
		const agents = await t.deps.crew.agents(fresh!.id);
		expect(agents.map((a) => a.provider).slice(0, 3)).toEqual(["codex", "claude", "cursor"]);
		expect(agents[0]).toMatchObject({ model: "gpt-5.5", effort: "high" });
		expect(agents[1]).toMatchObject({ model: null, effort: null });
		const rules = await t.deps.crew.rules(fresh!.id);
		const experimental = (provider: string) => !!AGENT_CATALOG.find((a) => a.provider === provider)?.experimental;
		expect(rules).toEqual([expect.objectContaining({ isDefault: true, agentIds: agents.filter((a) => !experimental(a.provider)).map((a) => a.id) })]);
		// An experimental agent is listed, off, and left out of the rule.
		expect(agents.filter((a) => experimental(a.provider)).length).toBeGreaterThan(0);
		for (const agent of agents) expect(agent.enabled).toBe(!experimental(agent.provider));
	});

	test("an organization that chose an experimental agent gets it on and first", async () => {
		await t.deps.db.execute(`UPDATE "org" SET default_agent = 'grok', default_model = NULL, default_effort = NULL WHERE id = '${orgId}'`);
		const [fresh] = await t.deps.db.insert(workspace).values({ orgId, slug: "fresh-grok", name: "Fresh Grok", status: "ready", createdBy: alex.id }).returning();
		await t.deps.crew.seed(fresh!.id, orgId);
		const [first] = await t.deps.crew.agents(fresh!.id);
		expect(first).toMatchObject({ provider: "grok", enabled: true });
		expect((await t.deps.crew.rules(fresh!.id))[0]!.agentIds[0]).toBe(first!.id);
	});

	test("an existing workspace gets a newer agent off and in no rule, once, also when asked twice at the same time", async () => {
		const [old] = await t.deps.db.insert(workspace).values({ orgId, slug: "older", name: "Older", status: "ready", createdBy: alex.id }).returning();
		const [only] = await t.deps.db.insert(workspaceAgent).values({ workspaceId: old!.id, provider: "claude", name: "Claude Code", position: 0 }).returning();
		const [rule] = await t.deps.db.insert(crewRule).values({ workspaceId: old!.id, name: "Default", agentIds: [only!.id], mode: "in_order", isDefault: true, position: 0 }).returning();
		const [a, b] = await Promise.all([t.deps.crew.ensureAgents(old!.id), t.deps.crew.ensureAgents(old!.id)]);
		const wanted = AGENT_CATALOG.filter((one) => one.provider !== "fake" || t.deps.env.YARD_ENABLE_FAKE_AGENT).length;
		expect(a).toHaveLength(wanted);
		expect(b.map((row) => row.id)).toEqual(a.map((row) => row.id));
		expect((await t.deps.crew.ensureAgents(old!.id)).map((row) => row.id)).toEqual(a.map((row) => row.id));
		expect(new Set(a.map((row) => row.provider)).size).toBe(wanted);
		expect(a.map((row) => row.position)).toEqual(a.map((_, i) => i));
		for (const row of a.slice(1)) expect(row.enabled).toBe(false);
		expect(a[0]).toMatchObject({ id: only!.id, enabled: true });
		const [after] = await t.deps.db.select().from(crewRule).where(eq(crewRule.id, rule!.id));
		expect(after!.agentIds).toEqual([only!.id]);
	});

	test("a workspace with no agents at all stays as it is", async () => {
		const [none] = await t.deps.db.insert(workspace).values({ orgId, slug: "no-crew", name: "No crew", status: "ready", createdBy: alex.id }).returning();
		expect(await t.deps.crew.ensureAgents(none!.id)).toEqual([]);
	});
});
