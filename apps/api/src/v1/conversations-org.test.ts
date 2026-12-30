import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let other: TestUser;
let outsider: TestUser;
let orgId: string;
let ws: string;

type Conv = { id: string; kind: string; name: string; visibility: string; workspaceId: string; agents: unknown[] };

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@studio.dev", "Owner");
	orgId = await t.createOrg(owner, "Studio");
	member = await t.addMember(owner, orgId, "member@studio.dev", "Member");
	other = await t.addMember(owner, orgId, "other@studio.dev", "Other");
	outsider = await t.signUp("out@elsewhere.dev");
	ws = await t.addWorkspace(orgId, owner, { slug: "web", name: "Web" });
	await t.deps.db.insert(workspaceMember).values({ workspaceId: ws, userId: other.id, role: "viewer" });
});
afterAll(() => t.close());

describe("org-scoped conversations (W34)", () => {
	test("every project has its channel, open to who can open the project", async () => {
		const list = (await (await member.get(`/v1/orgs/${orgId}/conversations`)).json()) as Conv[];
		const channel = list.find((c) => c.kind === "channel" && c.visibility === "project" && c.workspaceId === ws)!;
		expect(channel.name).toBe("web");
		// Listing again does not make a second one.
		const again = (await (await member.get(`/v1/orgs/${orgId}/conversations`)).json()) as Conv[];
		expect(again.filter((c) => c.visibility === "project" && c.workspaceId === ws)).toHaveLength(1);
		expect((await outsider.get(`/v1/orgs/${orgId}/conversations`)).status).toBe(404);
		// Not a member of it, but it is open to the project: readable through the old routes too.
		expect((await other.get(`/v1/conversations/${channel.id}`)).status).toBe(200);
	});

	test("a members-only channel is hidden from others; org visibility opens it to the org", async () => {
		const made = (await (await member.post(`/v1/orgs/${orgId}/conversations`, { kind: "channel", name: "#design" })).json()) as Conv;
		expect(made.name).toBe("design");
		expect(made.visibility).toBe("members");
		const seen = (await (await other.get(`/v1/orgs/${orgId}/conversations`)).json()) as Conv[];
		expect(seen.map((c) => c.id)).not.toContain(made.id);
		expect((await other.patch(`/v1/conversations/${made.id}`, { visibility: "org" })).status).toBe(404);
		const opened = (await (await member.patch(`/v1/conversations/${made.id}`, { visibility: "org", description: "Design talk" })).json()) as Conv & { description: string };
		expect(opened.description).toBe("Design talk");
		const now = (await (await other.get(`/v1/orgs/${orgId}/conversations`)).json()) as Conv[];
		expect(now.map((c) => c.id)).toContain(made.id);
	});

	test("agents join with their person's own account only", async () => {
		const made = (await (await member.post(`/v1/orgs/${orgId}/conversations`, { kind: "channel", name: "bots" })).json()) as Conv;
		const mine = (await (await member.post("/v1/agent-accounts", { provider: "codex" })).json()) as { id: string };
		const theirs = (await (await other.post("/v1/agent-accounts", { provider: "codex" })).json()) as { id: string };
		expect((await member.post(`/v1/conversations/${made.id}/agents`, { agentAccountId: theirs.id })).status).toBe(404);
		const added = (await (await member.post(`/v1/conversations/${made.id}/agents`, { agentAccountId: mine.id })).json()) as { agents: { agentAccountId: string }[] };
		expect(added.agents.map((a) => a.agentAccountId)).toEqual([mine.id]);
		const removed = (await (await member.delete(`/v1/conversations/${made.id}/agents/${mine.id}`)).json()) as { agents: unknown[] };
		expect(removed.agents).toEqual([]);
	});
});
