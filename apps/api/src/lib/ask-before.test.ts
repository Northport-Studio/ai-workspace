/**
 * The workspace's "Ask before" and "Who reviews" (workspace settings → Agents): who may change them, that a reviewer is
 * one of the workspace's own agents, that "Merging to main" keeps every merge a person's (a goal's autopilot is refused
 * by the merge queue itself), and that a project's agent is told the list with every turn.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { agentAccount, container, workspace, workspaceAgent, workspaceMember } from "../db/schema/index.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let vera: TestUser;
let wsId: string;
let otherWsId: string;
let ctrId: string;
let codex: string;
let foreign: string;

let prompts: string[];
type Settings = { settings: { askBefore: { kind: string; label: string }[]; reviewerAgentId: string | null } };

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Berg");
	vera = await t.addMember(alex, orgId, "vera@northport.dev", "Vera Lind");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { runnerId });
	otherWsId = await t.addWorkspace(orgId, alex, { slug: "hearth", name: "Hearth", runnerId });
	await db.insert(workspaceMember).values([{ workspaceId: wsId, userId: hannah.id, role: "editor" }, { workspaceId: wsId, userId: vera.id, role: "viewer" }]).onConflictDoNothing();
	const [a] = await db.insert(workspaceAgent).values({ workspaceId: wsId, provider: "claude", name: "Claude Code", position: 0 }).returning();
	const [b] = await db.insert(workspaceAgent).values({ workspaceId: wsId, provider: "codex", name: "Codex", position: 1 }).returning();
	const [c] = await db.insert(workspaceAgent).values({ workspaceId: otherWsId, provider: "codex", name: "Codex", position: 0 }).returning();
	void a;
	codex = b!.id;
	foreign = c!.id;
	const [ctr] = await db.insert(container).values({ workspaceId: wsId, slug: "checkout", title: "Checkout", instructions: "x", status: "draft", createdBy: alex.id }).returning();
	ctrId = ctr!.id;
	({ prompts } = fakeRunner(t, runnerId, () => ({ ok: true, diff: "", truncated: false }), { autoEnd: true, realAgents: true }));
}, 60_000);
afterAll(() => t.close());

describe("ask before and who reviews", () => {
	test("a workspace starts asking before deleting data, new secrets and merging; editors change the list, viewers cannot", async () => {
		const start = (await (await vera.get(`/v1/workspaces/${wsId}/crew`)).json()) as Settings;
		expect(start.settings.askBefore).toEqual([
			{ kind: "delete-data", label: "Deleting data" },
			{ kind: "secrets", label: "New secrets" },
			{ kind: "merge", label: "Merging to main" },
		]);
		expect(start.settings.reviewerAgentId).toBeNull();

		const next = [...start.settings.askBefore, { kind: "custom", label: "Sending email" }];
		const saved = await hannah.patch(`/v1/workspaces/${wsId}/crew`, { askBefore: next });
		expect(saved.status).toBe(200);
		expect(((await saved.json()) as Settings).settings.askBefore.at(-1)).toEqual({ kind: "custom", label: "Sending email" });
		expect((await vera.patch(`/v1/workspaces/${wsId}/crew`, { askBefore: [] })).status).toBe(403);
		// The limits stay the owners': asked together with the list, the whole change is refused.
		expect((await hannah.patch(`/v1/workspaces/${wsId}/crew`, { askBefore: [], agentTurnLimit: 9 })).status).toBe(403);
		expect(((await (await alex.get(`/v1/workspaces/${wsId}/crew`)).json()) as Settings).settings.askBefore).toHaveLength(4);
	});

	test("the reviewer is one of the workspace's agents; removing that agent leaves nobody reviewing", async () => {
		expect((await hannah.patch(`/v1/workspaces/${wsId}/crew`, { reviewerAgentId: foreign })).status).toBe(404);
		expect((await hannah.patch(`/v1/workspaces/${wsId}/crew`, { reviewerAgentId: codex })).status).toBe(200);
		expect((await vera.patch(`/v1/workspaces/${wsId}/crew`, { reviewerAgentId: null })).status).toBe(403);
		expect(((await (await vera.get(`/v1/workspaces/${wsId}/crew`)).json()) as Settings).settings.reviewerAgentId).toBe(codex);
		const [spare] = await t.deps.db.insert(workspaceAgent).values({ workspaceId: wsId, provider: "codex", name: "Codex 2", position: 2 }).returning();
		expect((await alex.patch(`/v1/workspaces/${wsId}/crew`, { reviewerAgentId: spare!.id })).status).toBe(200);
		expect((await alex.delete(`/v1/workspace-agents/${spare!.id}`)).status).toBe(200);
		expect(((await (await alex.get(`/v1/workspaces/${wsId}/crew`)).json()) as Settings).settings.reviewerAgentId).toBeNull();
	});

	test("with Merging to main on the list, autopilot cannot queue a merge; a person still can", async () => {
		const { db, mergeQueue } = t.deps;
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, wsId));
		const actor = { id: alex.id, name: "Alex Kim", email: "alex@northport.dev" };
		const options = { method: "squash" as const, closeAfter: false };
		await expect(mergeQueue.enqueue(ws!, [ctrId], actor, { ...options, by: "autopilot" })).rejects.toMatchObject({ code: "merge_needs_person" });
		// A person's Merge is not refused for it (this draft project is only skipped as not done).
		expect((await mergeQueue.enqueue(ws!, [ctrId], actor, options)).skipped).toEqual([{ containerId: ctrId, reason: "It is not done." }]);
		await db.update(workspace).set({ askBefore: [{ kind: "secrets", label: "New secrets" }] }).where(eq(workspace.id, wsId));
		expect((await mergeQueue.enqueue(ws!, [ctrId], actor, { ...options, by: "autopilot" })).skipped).toHaveLength(1);
		await db.update(workspace).set({ askBefore: [{ kind: "merge", label: "Merging to main" }, { kind: "custom", label: "Sending email" }] }).where(eq(workspace.id, wsId));
	});

	test("a project's agent is told the list with its turn, and that merging is a person's", async () => {
		const { db, secrets } = t.deps;
		const [acct] = await db.insert(agentAccount).values({ userId: alex.id, provider: "claude", label: "Mine", status: "active" }).returning();
		await secrets.put("user", alex.id, `agent:${acct!.id}`, "bundle");
		const chat = await t.deps.chats.primary(wsId, ctrId, alex.id);
		const n = prompts.length;
		expect((await alex.post(`/v1/chats/${chat.id}/messages`, { text: "Tidy the checkout" })).status).toBe(200);
		for (let i = 0; i < 500 && (prompts.length === n || t.deps.chats.isRunning(chat.id)); i++) await Bun.sleep(10);
		const prompt = prompts.at(-1)!;
		expect(prompt).toContain("# Ask before");
		expect(prompt).toContain("- Merging to main\n- Sending email");
		expect(prompt).toContain("Merging is a person's");
	});
});
