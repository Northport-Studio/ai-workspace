import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentProposalDto, ApprovalRuleDto, ChatSummaryDto, ConversationDto, ConversationMessageDto, ConversationMessages } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { agentAccount, agentProposal, approvalRule, chat, chatMessage, container, conversationMessage, item } from "../db/schema/index.ts";
import { insertMessage } from "../lib/conversations.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

describe("agents in conversations", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let sam: TestUser;
	let wsId: string;
	let ctrId: string;
	const sent: { chatId: string; userId: string; text: string }[] = [];

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		sam = await t.addMember(alex, orgId, "sam@northport.dev", "Sam Ruiz");
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId: await t.addRunner(orgId, { name: "northport-01" }) });
		// Mia's project: Alex's agent may only suggest changes to it.
		const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "history", title: "History page", instructions: "x", status: "ready", createdBy: mia.id }).returning();
		ctrId = ctr!.id;
		// No runner here: what would go to an agent is recorded instead.
		t.deps.chats.send = (async (row: { id: string }, sender: { id: string }, input: { text: string }) => {
			sent.push({ chatId: row.id, userId: sender.id, text: input.text });
			return { id: `que_${sent.length}` };
		}) as never;
	});
	afterAll(() => t.close());

	const settle = () => new Promise((r) => setTimeout(r, 50));

	/** A proposal card in a conversation, as an agent's `yard proposal` posts it. */
	async function card(conversationId: string, values: Partial<typeof agentProposal.$inferInsert> & Pick<typeof agentProposal.$inferInsert, "kind" | "payload" | "askedBy">) {
		const [conv] = await t.deps.db.query.conversation.findMany({ where: (c, { eq }) => eq(c.id, conversationId) });
		const msg = await insertMessage(t.deps, conv!, { userId: values.askedBy, body: "Proposal", agentTurnId: "turn_x", agentMeta: { label: "claude", provider: "claude", read: ["the last 8 messages here"] } }, "c");
		const [row] = await t.deps.db.insert(agentProposal).values({ workspaceId: wsId, messageId: msg.id, ...values }).returning();
		return row!;
	}

	test("@claude without a signed-in Claude: a note says so, and nothing is sent", async () => {
		const dm = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "dm", members: [mia.id] }));
		await alex.post(`/v1/conversations/${dm.id}/messages`, { body: "@claude what did we decide?" });
		await settle();
		const page = await json<ConversationMessages>(alex.get(`/v1/conversations/${dm.id}/messages`));
		const note = page.messages.find((m) => m.agent);
		expect(note?.body).toContain("no claude account");
		expect(note?.agent?.provider).toBe("claude");
		expect(sent).toEqual([]);
		// Mia's `@claude` in Alex's thread is Mia's own agent, never Alex's (and Mia has none either).
		await mia.post(`/v1/conversations/${dm.id}/messages`, { body: "`@claude` in code is not a mention" });
		await settle();
		expect((await json<ConversationMessages>(alex.get(`/v1/conversations/${dm.id}/messages`))).messages.filter((m) => m.agent)).toHaveLength(1);
	});

	test("a project proposal: only the asker edits or cancels it, someone outside gets 404, and an edit shows a diff", async () => {
		const dm = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "dm", members: [mia.id] }));
		const row = await card(dm.id, { kind: "project", askedBy: alex.id, payload: { title: "History page", description: "x", repos: [{ repo: "web", checkout: "worktree", branch: "history" }], context: [], reviewers: [], agent: "Claude" } });
		for (const path of [`/v1/agent-proposals/${row.id}/confirm`, `/v1/agent-proposals/${row.id}/cancel`, `/v1/agent-proposals/${row.id}/undo`]) expect((await sam.post(path, {})).status).toBe(404);
		expect((await sam.patch(`/v1/agent-proposals/${row.id}`, { payload: {} })).status).toBe(404);
		expect((await mia.post(`/v1/agent-proposals/${row.id}/cancel`, {})).status).toBe(403);
		expect((await mia.post(`/v1/agent-proposals/${row.id}/confirm`, {})).status).toBe(403);

		const edited = await json<AgentProposalDto>(alex.patch(`/v1/agent-proposals/${row.id}`, { payload: { ...row.payload, repos: [{ repo: "web", checkout: "worktree", branch: "history-page" }], reviewers: ["Mia"] } }));
		expect((edited.previous as { repos: { branch: string }[] }).repos[0]!.branch).toBe("history");
		expect(edited.mayConfirm).toBe(true);
		// Starting it needs the repository in the workspace: a clear refusal, nothing made.
		expect((await alex.post(`/v1/agent-proposals/${row.id}/confirm`, {})).status).toBe(400);

		const cancelled = await json<AgentProposalDto>(alex.post(`/v1/agent-proposals/${row.id}/cancel`, {}));
		expect(cancelled.state).toBe("cancelled");
		const page = await json<ConversationMessages>(mia.get(`/v1/conversations/${dm.id}/messages`));
		expect(page.messages.find((m) => m.id === edited.id || m.proposal?.id === row.id)?.proposal?.mayConfirm).toBe(false);
	});

	test("a change to Mia's project: only Mia decides; a thread rule lets the next one through; Undo asks her agent", async () => {
		const project = await json<ConversationDto>(alex.get(`/v1/containers/${ctrId}/conversation`));
		const change = { containerId: ctrId, title: "Add empty state", what: "spec", summary: "An empty state", diff: "+ empty state" };
		const row = await card(project.id, { kind: "change", askedBy: alex.id, decidedByRequired: mia.id, targetKey: `project:${ctrId}`, payload: change });
		expect((await alex.post(`/v1/agent-proposals/${row.id}/decide`, { decision: "approve", choice: "once" })).status).toBe(403);
		expect((await alex.post(`/v1/agent-proposals/${row.id}/undo`, {})).status).toBe(403);

		const applied = await json<AgentProposalDto>(mia.post(`/v1/agent-proposals/${row.id}/decide`, { decision: "approve", choice: "project" }));
		expect(applied.state).toBe("applied");
		expect(applied.byRule).toBe(false);
		expect(applied.project?.id).toBe(ctrId);
		const [miaChat] = await t.deps.db.select().from(chat).where(eq(chat.id, sent.at(-1)!.chatId));
		expect(miaChat?.userId).toBe(mia.id);
		expect(miaChat?.containerId).toBe(ctrId);
		expect(sent.at(-1)!.text).toContain("Add empty state");

		const rules = await json<ApprovalRuleDto[]>(mia.get(`/v1/containers/${ctrId}/approval-rules`));
		expect(rules.map((r) => [r.forUser.id, r.scope])).toEqual([[alex.id, "project"]]);
		expect(await json<ApprovalRuleDto[]>(alex.get(`/v1/containers/${ctrId}/approval-rules`))).toEqual([]);
		expect((await alex.delete(`/v1/approval-rules/${rules[0]!.id}`)).status).toBe(404);

		const undone = await json<AgentProposalDto>(mia.post(`/v1/agent-proposals/${row.id}/undo`, {}));
		expect(undone.state).toBe("cancelled");
		expect(sent.at(-1)!.text).toStartWith("Undo the change");

		expect((await mia.delete(`/v1/approval-rules/${rules[0]!.id}`)).status).toBe(200);
		const [revoked] = await t.deps.db.select().from(approvalRule).where(eq(approvalRule.id, rules[0]!.id));
		expect(revoked?.revokedAt).not.toBeNull();
	});

	test("a shared summary: only its owner shares it; everyone on the project reads it", async () => {
		const miaChat = await t.deps.chats.ensure(wsId, ctrId, mia.id);
		expect((await alex.put(`/v1/chats/${miaChat.id}/summary`, { summary: "Alex tries" })).status).toBe(404);
		const shared = await json<ChatSummaryDto>(mia.put(`/v1/chats/${miaChat.id}/summary`, { summary: "Settled on tabs for history." }));
		expect(shared.mine).toBe(true);
		const seen = await json<ChatSummaryDto[]>(alex.get(`/v1/containers/${ctrId}/summaries`));
		expect(seen.map((s) => [s.user.name, s.summary, s.mine])).toEqual([["Mia Chen", "Settled on tabs for history.", false]]);
		expect(await t.deps.conversationAgents.summariesFor(ctrId, alex.id)).toEqual([{ who: "Mia Chen", summary: "Settled on tabs for history." }]);
		expect((await mia.delete(`/v1/chats/${miaChat.id}/summary`)).status).toBe(200);
	});

	test("@fake-agent with a signed-in agent: it gets the last messages and their references, reads more, proposes, and answers signed with what it read", async () => {
		await t.deps.db.insert(agentAccount).values({ userId: alex.id, provider: "fake", label: "Fake", status: "active", isActive: true });
		t.deps.chats.turnOf = ((turnId: string) => (turnId === "turn_live" ? { chatId: sent.at(-1)!.chatId, agent: null, userId: alex.id } : null)) as never;
		const caller = { workspaceId: wsId, userId: alex.id, kind: "turn" as const, ref: "turn_live" };
		// A group DM of its own: in a channel a top-level @agent message makes a task instead (W35, below).
		const [ws] = await t.deps.db.query.workspace.findMany({ where: (w, { eq }) => eq(w.id, wsId) });
		const noa = await t.addMember(alex, ws!.orgId, "noa@northport.dev", "Noa Berg");
		const channel = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "dm", members: [mia.id, noa.id] }));
		for (const body of ["one", "two", "tabs or a list?"]) await mia.post(`/v1/conversations/${channel.id}/messages`, { body });
		await alex.post(`/v1/conversations/${channel.id}/messages`, { body: "@fake-agent start a project for [[task:tsk_0123456789abcdefghjkmnpqrs]](T-44)" });
		await settle();
		const ask = sent.at(-1)!;
		expect(ask.userId).toBe(alex.id);
		expect(ask.text).toContain("Mia Chen, ");
		expect(ask.text).toContain("tabs or a list?");
		expect(ask.text).toContain(`yard conversation read ${channel.id}`);
		const [asked] = await t.deps.db.select().from(chat).where(eq(chat.id, ask.chatId));
		expect([asked?.userId, asked?.scope, asked?.conversationId]).toEqual([alex.id, "conversation", channel.id]);

		// More of it, only as someone in it: Sam's agent would get a 404.
		const more = await t.deps.conversationAgents.read(caller, { conversation: channel.id, before: 2, limit: 50 });
		expect(more.lines).toHaveLength(1);
		await expect(t.deps.conversationAgents.read({ ...caller, userId: sam.id }, { conversation: channel.id })).rejects.toMatchObject({ status: 404 });

		const made = await t.deps.conversationAgents.propose(caller, { kind: "project", payload: { title: "History", description: "A history page", repos: [{ repo: "web", checkout: "worktree", branch: "history" }], context: ["T-44"], reviewers: ["Mia"], agent: "Claude" } });
		expect(made.state).toBe("proposed");

		await t.deps.db.insert(chatMessage).values({ chatId: ask.chatId, seq: 1, role: "agent", text: "Proposed the project above." });
		await (t.deps.conversationAgents as unknown as { onTurnEnd: (end: unknown) => Promise<void> }).onTurnEnd({ itemId: `que_${sent.length}`, turnId: "turn_live", held: false, continues: false, error: null, cancelled: false });
		const page = await json<ConversationMessages>(mia.get(`/v1/conversations/${channel.id}/messages`));
		const answer = page.messages.find((m) => m.body === "Proposed the project above.");
		expect(answer?.author.id).toBe(alex.id);
		expect(answer?.agent?.read).toEqual(["the last 3 messages here", "T-44", "1 older message here before #2 (yard conversation read)"]);
		const proposal = page.messages.find((m) => m.proposal?.id === made.id)!.proposal!;
		expect([proposal.mayConfirm, proposal.askedBy.id]).toEqual([false, alex.id]);
	});

	test("a change proposed from a turn: refused on the asker's own project, let through by the owner's rule", async () => {
		const project = await json<ConversationDto>(alex.get(`/v1/containers/${ctrId}/conversation`));
		await t.deps.db.insert(approvalRule).values({ containerId: ctrId, ownerId: mia.id, forUserId: alex.id, scope: "project" });
		await alex.post(`/v1/conversations/${project.id}/messages`, { body: "@fake-agent suggest an empty state" });
		await settle();
		const ask = sent.at(-1)!;
		expect(ask.text).toContain("this project is Mia Chen's");
		const [asked] = await t.deps.db.select().from(chat).where(eq(chat.id, ask.chatId));
		expect([asked?.userId, asked?.containerId]).toEqual([alex.id, ctrId]);
		const before = sent.length;
		const made = await t.deps.conversationAgents.propose({ workspaceId: wsId, userId: alex.id, kind: "turn", ref: "turn_live" }, { kind: "change", payload: { title: "Empty state", what: "spec", summary: "s", diff: "+ x" } });
		expect(made.state).toBe("applied");
		// Applied through Mia's own agent, in Mia's chat of the project.
		expect(sent.length).toBe(before + 1);
		expect(sent.at(-1)!.userId).toBe(mia.id);
		expect(sent.at(-1)!.text).toContain("approved by one of your approval rules");
	});

	test("a message seen by its conversation's members carries the agent and its card", async () => {
		const dm = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "dm", members: [mia.id] }));
		const page = await json<ConversationMessages>(mia.get(`/v1/conversations/${dm.id}/messages`));
		const agentMessages: ConversationMessageDto[] = page.messages.filter((m) => m.agent);
		expect(agentMessages.every((m) => m.agent!.read.length > 0 || m.body.startsWith("Could not"))).toBe(true);
	});

	test("W35: @agent in a channel makes an item with the message's files, starts work on the sender's account, answers in the thread", async () => {
		// The container start code, without a runner: a ready container row.
		t.deps.containers.create = (async (ws: { id: string }, by: { id: string }, body: { title?: string; instructions?: string }) =>
			(await t.deps.db.insert(container).values({ workspaceId: ws.id, slug: `task-${Date.now()}`, title: body.title ?? "Task", instructions: body.instructions ?? "", status: "ready", createdBy: by.id }).returning())[0]) as never;
		const channel = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "channel", name: "#shed", members: [mia.id, sam.id] }));
		const dir = `uploads/messages/${channel.id}/`;
		const res = await alex.post(`/v1/conversations/${channel.id}/messages`, { body: "@fake-agent fix the empty state", attachments: [`${dir}a.png`, `${dir}b.pdf`] });
		expect(res.status).toBe(200);
		const msg = (await res.json()) as ConversationMessageDto;
		await settle();
		const [m] = await t.deps.db.select().from(conversationMessage).where(eq(conversationMessage.id, msg.id));
		expect(m!.taskItemId).toBeTruthy();
		const [it] = await t.deps.db.select().from(item).where(eq(item.id, m!.taskItemId!));
		expect(it!.title).toBe("fix the empty state");
		expect(it!.body).toContain(`${dir}a.png`);
		expect(it!.body).toContain(`${dir}b.pdf`);
		expect(it!.startedBy).toBe(alex.id);
		expect(it!.containerId).toBeTruthy();
		const replies = await t.deps.db.select().from(conversationMessage).where(eq(conversationMessage.threadRootId, msg.id));
		expect(replies.map((r) => [r.taskItemId, r.body.includes("fix the empty state")])).toEqual([[it!.id, true]]);
	});

	test("W35: someone who cannot edit the project cannot hand work to an agent", async () => {
		const [ws] = await t.deps.db.query.workspace.findMany({ where: (w, { eq }) => eq(w.id, wsId) });
		const vic = await t.addMember(alex, ws!.orgId, "vic@northport.dev", "Vic Viewer", "viewer");
		await t.deps.db.insert(agentAccount).values({ userId: vic.id, provider: "fake", label: "Fake", status: "active", isActive: true });
		const channel = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "channel", name: "#guests", members: [vic.id] }));
		await vic.post(`/v1/conversations/${channel.id}/messages`, { body: "@fake-agent rewrite the pricing page" });
		await settle();
		expect(await t.deps.db.select().from(item).where(eq(item.title, "rewrite the pricing page"))).toEqual([]);
	});

	test("an agent DM: the agent in it answers every message, mentioned or not; elsewhere only a mention asks it", async () => {
		const [ws] = await t.deps.db.query.workspace.findMany({ where: (w, { eq }) => eq(w.id, wsId) });
		const [account] = await t.deps.db.insert(agentAccount).values({ userId: alex.id, provider: "codex", label: "Codex", status: "active", isActive: false }).returning();
		const dm = await json<ConversationDto>(alex.post(`/v1/orgs/${ws!.orgId}/conversations`, { kind: "dm", members: [], visibility: "members" }));
		expect((await alex.post(`/v1/conversations/${dm.id}/agents`, { agentAccountId: account!.id })).status).toBe(200);
		const before = sent.length;
		await alex.post(`/v1/conversations/${dm.id}/messages`, { body: "what is left on the history page?" });
		await settle();
		await alex.post(`/v1/conversations/${dm.id}/messages`, { body: "and after that" });
		await settle();
		const asked = sent.slice(before);
		expect(asked.map((s) => s.text.includes("what is left on the history page?") || s.text.includes("and after that"))).toEqual([true, true]);
		expect(asked.every((s) => s.userId === alex.id)).toBe(true);
		// Mentioning it as well asks it once, not twice.
		await alex.post(`/v1/conversations/${dm.id}/messages`, { body: "@codex one more" });
		await settle();
		expect(sent.length).toBe(before + 3);
		// A DM with a person and no agent in it: a message without a mention asks nobody.
		const people = await json<ConversationDto>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "dm", members: [sam.id] }));
		await alex.post(`/v1/conversations/${people.id}/messages`, { body: "lunch?" });
		await settle();
		expect(sent.length).toBe(before + 3);
	});
});
