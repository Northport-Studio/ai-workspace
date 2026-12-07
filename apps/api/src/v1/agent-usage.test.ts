/** The AI accounts page's data: each account's last plan limits and whether it ran out, and the chats waiting for one. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { AgentUsageView } from "@yard/shared/contract";
import { agentAccount, agentLimitSnapshot, agentUsageLimit, chat, chatQueue, container, workspace, workspaceAgent, workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let claudeId: string;

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah Berg");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [ws] = await db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [claude] = await db.insert(agentAccount).values({ userId: alex.id, provider: "claude", label: "Work", status: "active" }).returning();
	claudeId = claude!.id;
	await db.insert(agentAccount).values({ userId: alex.id, provider: "codex", label: "Codex", status: "active" });
	await db.insert(agentLimitSnapshot).values({ key: claudeId, userId: alex.id, provider: "claude", windows: [{ kind: "five_hour", usedPercent: 92, resetsAt: "2030-01-01T15:00:00.000Z" }], observedAt: new Date() });
	await db.insert(agentUsageLimit).values({ key: claudeId, userId: alex.id, provider: "claude", resetsAt: new Date(Date.now() + 3_600_000) });
	const [ctr] = await db.insert(container).values({ workspaceId: wsId, slug: "rename-buckets", title: "Rename buckets", instructions: "x", status: "draft" }).returning();
	const [c] = await db.insert(chat).values({ workspaceId: wsId, containerId: ctr!.id, userId: alex.id }).returning();
	await db.insert(chatQueue).values([
		{ chatId: c!.id, userId: alex.id, text: "go on", heldBy: claudeId },
		{ chatId: c!.id, userId: alex.id, text: "and this", heldBy: claudeId },
	]);
	await db.insert(workspaceAgent).values([
		{ workspaceId: wsId, provider: "claude", name: "Claude Code", position: 0 },
		{ workspaceId: wsId, provider: "codex", name: "Codex", position: 1 },
	]);
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: hannah.id, role: "editor" }).onConflictDoNothing();
}, 60_000);
afterAll(() => t.close());

test("lists the caller's accounts with their limits, and the chats waiting for one", async () => {
	const res = await alex.get(`/v1/workspaces/${wsId}/agent-usage`);
	expect(res.status).toBe(200);
	const body = (await res.json()) as AgentUsageView;
	expect(body.accounts).toHaveLength(2);
	const claude = body.accounts.find((a) => a.accountId === claudeId)!;
	expect(claude.windows[0]?.usedPercent).toBe(92);
	expect(claude.limited).toBe(true);
	expect(claude.limitedUntil).not.toBeNull();
	expect(body.accounts.find((a) => a.provider === "codex")).toMatchObject({ windows: [], limited: false, observedAt: null });
	expect(body.waiting).toHaveLength(1);
	expect(body.waiting[0]).toMatchObject({ title: "Rename buckets", projectSlug: "rename-buckets", provider: "claude", messages: 2, ask: false });
	expect(body.waiting[0]!.moveTo.map((a) => a.name)).toEqual(["Codex"]);
});

test("another member sees none of it", async () => {
	const body = (await (await hannah.get(`/v1/workspaces/${wsId}/agent-usage`)).json()) as AgentUsageView;
	expect(body).toEqual({ accounts: [], waiting: [] });
});
