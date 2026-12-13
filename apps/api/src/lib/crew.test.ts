/**
 * Who runs a turn (`Crew.pick`, `Agents.resolve`): the walk down a rule's list, past agents that are off and accounts
 * signed out or out of usage, what happens at its end, and that one person's account never serves another's turn.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { agentAccount, agentAccountWorkspace, agentUsageLimit, chatMessage, chatQueue, crewRule, crewRuleOverride, crewSkill, crewSkillAgent, workspace, workspaceAgent, workspaceMember, container } from "../db/schema/index.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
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

let prompts: string[];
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
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Berg");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { runnerId });
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: hannah.id, role: "editor" }).onConflictDoNothing();
	const [ctr] = await db.insert(container).values({ workspaceId: wsId, slug: "checkout", title: "Checkout", instructions: "x", status: "draft" }).returning();
	ctrId = ctr!.id;
	({ prompts } = fakeRunner(t, runnerId, undefined, { autoEnd: true, realAgents: true }));
}, 60_000);
afterAll(() => t.close());

beforeEach(async () => {
	const { db } = t.deps;
	await db.delete(agentUsageLimit);
	await db.delete(agentAccount);
	await db.delete(chatQueue);
	await db.delete(crewSkillAgent).where(eq(crewSkillAgent.workspaceId, wsId));
	await db.delete(crewSkill).where(eq(crewSkill.workspaceId, wsId));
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

describe("kinds of work", () => {
	type Entry = { agentId: string; model?: string | null; effort?: string | null };
	const kind = (key: string, agents: Entry[], label = key, hint: string | null = null) => alex.put(`/v1/workspaces/${wsId}/crew/kinds/${key}`, { label, hint, agents: agents.map((a) => ({ model: null, effort: null, ...a })) });
	type Kind = { key: string; label: string; hint: string | null; builtin: boolean; agents: Entry[] };
	const kinds = async () => ((await (await alex.get(`/v1/workspaces/${wsId}/crew`)).json()) as { kinds: Kind[] }).kinds;

	test("with nothing set, a kind changes nothing: each agent runs on its own model, and the built-in kinds have empty lists", async () => {
		await account(alex, "claude", "Personal");
		expect(await t.deps.agents.resolve(alex.id, {}, fallback())).toMatchObject({ provider: "claude", model: "sonnet", ruleId });
		expect(await t.deps.agents.resolve(alex.id, { skill: "ui" }, fallback())).toMatchObject({ provider: "claude", model: "sonnet", ruleId });
		const all = await kinds();
		expect(all.map((k) => k.key)).toEqual(["planning", "ui", "backend", "review", "quick_fix"]);
		expect(all.every((k) => k.builtin && k.agents.length === 0)).toBe(true);
	});

	test("a kind's list chooses the agent and its model: the first one free, in order", async () => {
		await account(alex, "claude", "Claude");
		await account(alex, "codex", "Codex");
		const saved = await kind("3d_models", [{ agentId: codexAgent, model: "gpt-5.5" }, { agentId: claudeAgent }], "3D models", "Meshes and Blender scenes");
		expect(saved.status).toBe(200);
		expect((await kinds()).at(-1)).toEqual({ key: "3d_models", label: "3D models", hint: "Meshes and Blender scenes", builtin: false, agents: [{ agentId: codexAgent, model: "gpt-5.5", effort: null }, { agentId: claudeAgent, model: null, effort: null }] });
		expect(await t.deps.agents.resolve(alex.id, { skill: "3d_models" }, fallback())).toMatchObject({ provider: "codex", model: "gpt-5.5", agentId: codexAgent, noOneLeft: null });
		// Without the kind, the default rule still starts with Claude.
		expect(await t.deps.agents.resolve(alex.id, {}, fallback())).toMatchObject({ provider: "claude", model: "sonnet" });
	});

	test("when the first on the list is out of usage or off the next one does it; when none is free, the first one does", async () => {
		const claude = await account(alex, "claude", "Claude");
		const codex = await account(alex, "codex", "Codex");
		await kind("3d_models", [{ agentId: codexAgent, model: "gpt-5.5" }, { agentId: claudeAgent, model: "opus" }]);
		await outOfUsage(codex.id, alex, "codex");
		expect(await t.deps.agents.resolve(alex.id, { skill: "3d_models" }, fallback())).toMatchObject({ provider: "claude", model: "opus", skipped: [{ name: "Codex", why: "out_of_usage" }] });
		await outOfUsage(claude.id, alex, "claude");
		expect(await t.deps.agents.resolve(alex.id, { skill: "3d_models" }, fallback())).toMatchObject({ provider: "codex", model: "gpt-5.5", accountId: codex.id, noOneLeft: "ask" });
		await t.deps.db.delete(agentUsageLimit);
		await t.deps.db.update(workspaceAgent).set({ enabled: false }).where(eq(workspaceAgent.id, codexAgent));
		expect(await t.deps.agents.resolve(alex.id, { skill: "3d_models" }, fallback())).toMatchObject({ provider: "claude", model: "opus", skipped: [{ name: "Codex", why: "disabled" }] });
	});

	test("a named agent or rule keeps choosing the agent, and the kind only gives that agent's model; a picked model wins", async () => {
		await account(alex, "claude", "Claude");
		await account(alex, "codex", "Codex");
		await kind("3d_models", [{ agentId: codexAgent, model: "gpt-5.5" }, { agentId: claudeAgent, model: "opus", effort: "high" }]);
		expect(await t.deps.agents.resolve(alex.id, { agentId: claudeAgent, skill: "3d_models" }, fallback())).toMatchObject({ provider: "claude", model: "opus", effort: "high" });
		expect(await t.deps.agents.resolve(alex.id, { ruleId, skill: "3d_models" }, fallback())).toMatchObject({ provider: "claude", model: "opus", ruleId });
		expect(await t.deps.agents.resolve(alex.id, { agentId: claudeAgent, skill: "3d_models", model: "haiku" }, fallback())).toMatchObject({ provider: "claude", model: "haiku" });
		await t.deps.db.update(crewRule).set({ model: "fable" }).where(eq(crewRule.id, ruleId));
		expect(await t.deps.agents.resolve(alex.id, { ruleId, skill: "3d_models", model: "haiku" }, fallback())).toMatchObject({ model: "haiku" });
	});

	test("a rule names a model for its agents, and its kind when the work names none", async () => {
		await account(alex, "claude", "Claude");
		await kind("review", [{ agentId: claudeAgent, model: "opus" }], "Review");
		const patched = await alex.patch(`/v1/crew-rules/${ruleId}`, { model: "fable" });
		expect(patched.status).toBe(200);
		expect(await patched.json()).toMatchObject({ model: "fable", skill: null });
		expect(await t.deps.agents.resolve(alex.id, { ruleId, skill: "review" }, fallback())).toMatchObject({ model: "fable" });
		await alex.patch(`/v1/crew-rules/${ruleId}`, { model: null, skill: "review" });
		expect(await t.deps.agents.resolve(alex.id, {}, fallback())).toMatchObject({ model: "opus" });
	});

	test("a project's kind picks the model when it starts with none picked; its own model wins", async () => {
		await account(alex, "claude", "Claude");
		await kind("ui", [{ agentId: claudeAgent, model: "opus" }], "UI");
		const ws = (await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId)))[0]!;
		const project = { id: ctrId, provider: "claude", model: null, effort: null, skill: "ui" as const };
		expect(await t.deps.agents.resolve(alex.id, {}, await t.deps.agents.defaultsFor(ws, project))).toMatchObject({ provider: "claude", model: "opus" });
		expect(await t.deps.agents.resolve(alex.id, {}, await t.deps.agents.defaultsFor(ws, { ...project, model: "haiku" }))).toMatchObject({ model: "haiku" });
	});

	test("an unknown kind is refused with the workspace's kinds listed", async () => {
		await account(alex, "claude", "Claude");
		await kind("3d_models", [], "3D models");
		const refused = await t.deps.agents.resolve(alex.id, { skill: "nope" }, fallback()).catch((err: unknown) => err);
		expect(refused).toMatchObject({ status: 400, code: "unknown_skill" });
		expect(String((refused as Error).message)).toContain("planning, ui, backend, review, quick_fix, 3d_models");
		expect((await alex.patch(`/v1/crew-rules/${ruleId}`, { skill: "nope" })).status).toBe(400);
		expect((await kind("Not A Key", [])).status).toBe(400);
		expect((await alex.delete(`/v1/workspaces/${wsId}/crew/kinds/nope`)).status).toBe(404);
	});

	test("kinds are added, renamed, reordered and deleted; a built-in one deleted comes back as it was", async () => {
		await kind("3d_models", [{ agentId: codexAgent }, { agentId: codexAgent, model: "gpt-5.5" }, { agentId: claudeAgent }], "3D models");
		await kind("planning", [{ agentId: claudeAgent, model: "opus" }], "Plans", "Specs first");
		let all = await kinds();
		expect(all.find((k) => k.key === "3d_models")!.agents.map((a) => a.agentId)).toEqual([codexAgent, claudeAgent]);
		expect(all.map((k) => k.key)).toEqual(["planning", "ui", "backend", "review", "quick_fix", "3d_models"]);
		expect(all[0]).toMatchObject({ label: "Plans", hint: "Specs first", builtin: true });
		expect((await alex.put(`/v1/workspaces/${wsId}/crew/kind-order`, { ids: ["3d_models", "review"] })).status).toBe(200);
		expect((await kinds()).map((k) => k.key)).toEqual(["3d_models", "review", "planning", "ui", "backend", "quick_fix"]);
		await kind("ui", [{ agentId: claudeAgent }], "Screens");
		expect((await kinds()).map((k) => k.key)).toEqual(["3d_models", "review", "planning", "ui", "backend", "quick_fix"]);
		expect((await alex.delete(`/v1/workspaces/${wsId}/crew/kinds/planning`)).status).toBe(200);
		expect((await alex.delete(`/v1/workspaces/${wsId}/crew/kinds/3d_models`)).status).toBe(200);
		all = await kinds();
		expect(all.some((k) => k.key === "3d_models")).toBe(false);
		expect(all.find((k) => k.key === "planning")).toMatchObject({ label: "Planning and specs", builtin: true, agents: [] });
		expect((await kind("ui", [{ agentId: "wag_elsewhere" }])).status).toBe(404);
	});

	test("deleting an agent takes it off every kind's list", async () => {
		await kind("3d_models", [{ agentId: codexAgent, model: "gpt-5.5" }, { agentId: claudeAgent }]);
		expect((await alex.delete(`/v1/workspace-agents/${codexAgent}`)).status).toBe(200);
		expect((await kinds()).find((k) => k.key === "3d_models")!.agents).toEqual([{ agentId: claudeAgent, model: null, effort: null }]);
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

	test("a person binds several accounts of a provider in order; a rule names only this workspace's agents", async () => {
		const a = await account(alex, "claude", "A");
		const b = await account(alex, "claude", "B");
		const bound = await alex.put(`/v1/workspaces/${wsId}/agent-accounts`, { accounts: [{ accountId: b.id }, { accountId: a.id, allowedRules: [ruleId] }] });
		expect(bound.status).toBe(200);
		expect(((await bound.json()) as { accounts: unknown[] }).accounts).toEqual([expect.objectContaining({ accountId: b.id, position: 0, allowedRules: null }), expect.objectContaining({ accountId: a.id, position: 1, allowedRules: [ruleId] })]);
		expect((await alex.patch(`/v1/crew-rules/${ruleId}`, { agentIds: ["wag_elsewhere"] })).status).toBe(404);
	});

	test("agents and rules are put in the order sent; a rule of another workspace in the list is left as it was", async () => {
		const { db } = t.deps;
		const [second] = await db.insert(crewRule).values({ workspaceId: wsId, name: "Reviews", agentIds: [codexAgent], position: 1 }).returning();
		const [ws2] = await db.insert(workspace).values({ orgId, slug: `other-${crypto.randomUUID().slice(0, 6)}`, name: "Other", status: "ready", createdBy: alex.id }).returning();
		const [foreign] = await db.insert(crewRule).values({ workspaceId: ws2!.id, name: "Theirs", agentIds: [], position: 7 }).returning();
		expect((await alex.put(`/v1/workspaces/${wsId}/agents/order`, { ids: [codexAgent, claudeAgent] })).status).toBe(200);
		const agents = await db.select().from(workspaceAgent).where(eq(workspaceAgent.workspaceId, wsId));
		expect(Object.fromEntries(agents.map((a) => [a.id, a.position]))).toEqual({ [codexAgent]: 0, [claudeAgent]: 1 });
		expect((await alex.put(`/v1/workspaces/${wsId}/crew/rules/order`, { ids: [second!.id, foreign!.id, ruleId] })).status).toBe(200);
		const rules = await db.select().from(crewRule);
		expect(Object.fromEntries(rules.filter((r) => [second!.id, foreign!.id, ruleId].includes(r.id)).map((r) => [r.id, r.position]))).toEqual({ [second!.id]: 0, [foreign!.id]: 7, [ruleId]: 2 });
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

	test("the default rule cannot be deleted, in a project or the workspace; another can", async () => {
		expect((await hannah.put(`/v1/containers/${ctrId}/crew/${ruleId}`, { removed: true })).status).toBe(409);
		expect((await alex.delete(`/v1/crew-rules/${ruleId}`)).status).toBe(409);
		const [tests] = await t.deps.db.insert(crewRule).values({ workspaceId: wsId, name: "Tests", agentIds: [codexAgent], position: 1 }).returning();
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
		expect(rules).toEqual([expect.objectContaining({ isDefault: true, agentIds: agents.map((a) => a.id) })]);
	});
});
