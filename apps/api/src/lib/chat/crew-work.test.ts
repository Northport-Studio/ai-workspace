/**
 * Agents working together: messages between agents and their limit, second opinions the first agent cannot see,
 * delegation (`yard crew run`: idempotent, limited, the child told only its task, its end waking the parent), handoffs
 * when another session takes a chat on, and proposed steps run as children.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { BoxCliOp, type RunnerCapabilities } from "@yard/shared/protocol";
import { asc, eq } from "drizzle-orm";
import * as Y from "yjs";
import { agentAccount, agentUsageLimit, chat, chatMessage, chatQueue, container, crewRule, remoteRun, remoteRunDecision, runner, workspace, workspaceAgent } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { BoxCli } from "../box-cli.ts";
import { USAGE_CARRY_ON_MARK, USAGE_RESUME_LINE } from "./engine/helpers.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let cli: BoxCli;
let runnerId: string;
let claudeAgent: string;
let codexAgent: string;
let ruleId: string;

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

/** What a turn is opened with; `session` is the remote session it works in (plan 20). */
type Opened = { prompt: string; turnId: string; provider: string; resume?: string; session?: { id: string; sources: unknown[] } };
interface Turn extends Opened {
	/** The runner it was opened on. */
	on: string;
	written: unknown[];
	emit(event: unknown): void;
	/** Writes `text` as the reply, and ends the turn. */
	end(text?: string): void;
	ended: boolean;
}
const turns: Turn[] = [];

const until = async (ok: () => boolean | Promise<boolean>, what: string) => {
	for (let i = 0; i < 800; i++) {
		if (await ok()) return;
		await Bun.sleep(10);
	}
	throw new Error(`timed out waiting for ${what}`);
};
/** The turn number `n` (from 0) of those started since `from`. */
const nextTurn = async (from: number, n = 0): Promise<Turn> => {
	await until(() => turns.length > from + n, `turn ${from + n}`);
	return turns[from + n]!;
};
const working = async (chatId: string) => t.deps.chats.working((await t.deps.chats.byId(chatId))!);
const idle = (chatId: string) => until(async () => !(await working(chatId)), `chat ${chatId} to be idle`);
const finish = (turn: Turn, chatId: string, text?: string) => {
	turn.end(text);
	return idle(chatId);
};
/** Ends every turn started since `from`, and whatever wakes on that, until none of `chatIds` works. */
const endAll = (from: number, ...chatIds: string[]) =>
	until(async () => {
		for (const turn of turns.slice(from)) if (!turn.ended) turn.end();
		return (await Promise.all(chatIds.map(working))).every((busy) => !busy);
	}, "everything to end");

type Answer = { ok: true; data: Record<string, unknown> } | { ok: false; code: string; error: string };
function box(turn: string | null, request: Record<string, unknown>, who: TestUser = alex): Promise<Answer> {
	// A terminal's session holds only while its terminal is open.
	if (!turn) t.deps.terminals.add({ id: "trm_1", workspaceId: wsId, container: null, runnerId, title: "test", userId: who.id, shared: false });
	const session = t.deps.boxSessions.issue({ userId: who.id, workspaceId: wsId, container: null, kind: turn ? "turn" : "terminal", ref: turn ?? "trm_1", ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const run = (cli as any).run.bind(cli);
	return run(runnerId, { workspaceId: wsId, container: null, session, request: BoxCliOp.parse(request) }).then(
		(data: Record<string, unknown>) => ({ ok: true, data }),
		(err: { code: string; message: string }) => ({ ok: false, code: err.code, error: err.message }),
	);
}
const messages = (chatId: string) => t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, chatId)).orderBy(asc(chatMessage.seq));
const say = async (chatId: string, text: string, extra: Record<string, unknown> = {}) => {
	const res = await alex.post(`/v1/chats/${chatId}/messages`, { text, ...extra });
	expect(res.status).toBe(200);
};
/** A conversation in a project of its own: nothing else has a chat without a place. */
let projects = 0;
const newChat = async () => {
	const n = ++projects;
	const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: `work-${n}`, title: `Work ${n}`, instructions: `Work ${n}`, status: "ready", flow: "direct", createdBy: alex.id }).returning();
	return t.deps.chats.create(wsId, ctr!.id, alex.id).then((c) => c.id);
};
/** A new chat where `text` was said, its first turn, and where its turns start in `turns`. */
const start = async (text: string) => {
	const id = await newChat();
	const from = turns.length;
	await say(id, text);
	return { id, from, turn: await nextTurn(from) };
};

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, rooms, agents } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah Berg");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	cli = new BoxCli(t.deps);
	links.isOnline = () => true;
	links.version = () => "0.66.0";
	links.capabilities = () => caps;
	links.call = (async () => ({ ok: true })) as never;
	links.openStream = (async (on: string, _m: string, params: Opened) => {
		let listener: (e: unknown) => void = () => {};
		const turn: Turn = {
			...params,
			on,
			written: [],
			ended: false,
			emit: (e) => listener(e),
			end(text = "Done.") {
				turn.ended = true;
				listener({ type: "session", id: `session-${params.provider}-${turns.indexOf(turn)}` });
				listener({ type: "message", text });
				listener({ type: "done", code: 0 });
			},
		};
		turns.push(turn);
		return {
			sid: params.turnId,
			runnerId,
			write(chunk: { type: string; id?: string }) {
				turn.written.push(chunk);
				if (chunk.type === "user_message") listener({ type: "steered", id: chunk.id, ok: true });
			},
			close() {},
			onData: (fn: (e: unknown) => void) => {
				listener = fn;
				queueMicrotask(() => fn({ type: "started" }));
			},
			onEnd() {},
		};
	}) as never;
	agents.beginTurn = (async (_turn: string, _user: string, agent: unknown) => agent) as never;
	const docs = new Map<string, Y.Doc>();
	rooms.read = (async (id: string, _r: string, read: (doc: Y.Doc) => unknown) => read(docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!)) as never;
	rooms.drop = () => {};
	const [a] = await db.insert(workspaceAgent).values({ workspaceId: wsId, provider: "claude", name: "Claude Code", position: 0 }).returning();
	const [b] = await db.insert(workspaceAgent).values({ workspaceId: wsId, provider: "codex", name: "Codex", position: 1 }).returning();
	claudeAgent = a!.id;
	codexAgent = b!.id;
	const [rule] = await db.insert(crewRule).values({ workspaceId: wsId, name: "Writing code", agentIds: [claudeAgent, codexAgent], isDefault: true, position: 0 }).returning();
	ruleId = rule!.id;
	for (const provider of ["claude", "codex"] as const) {
		const [row] = await db.insert(agentAccount).values({ userId: alex.id, provider, label: provider, status: "active" }).returning();
		await t.deps.secrets.put("user", alex.id, `agent:${row!.id}`, `bundle-${provider}`);
	}
}, 60_000);
afterAll(() => t.close());

beforeEach(async () => {
	await t.deps.db.update(workspace).set({ agentsMayMessage: true, agentTurnLimit: 4, delegateMaxChildren: 5, delegateMaxDepth: 1 }).where(eq(workspace.id, wsId));
});

describe("agents messaging agents", () => {
	test("a card with attachments stays in the chat, its reply wakes the sender, and the exchange stops at the limit", async () => {
		await t.deps.db.update(workspace).set({ agentTurnLimit: 2 }).where(eq(workspace.id, wsId));
		const { id, from, turn: first } = await start("Get a review");
		expect(first.provider).toBe("claude");
		expect(await box(first.turnId, { op: "chat.message", to: "agent:codex", text: "Please review the diff", attachments: ["notes/diff.md"] })).toMatchObject({ ok: true, data: { delivered: "queued" } });
		first.end("Asked Codex.");
		const second = await nextTurn(from, 1);
		expect(second.provider).toBe("codex");
		expect(second.prompt).toContain("Please review the diff");
		expect(second.prompt).toContain("notes/diff.md");
		expect(second.prompt).toContain("Claude Code, another agent of this workspace,");
		const card = (await messages(id)).find((m) => m.text === "Please review the diff")!;
		expect(card).toMatchObject({ fromAgentId: claudeAgent, toAgentId: codexAgent, meta: expect.objectContaining({ attachments: ["notes/diff.md"] }) });
		second.end("Looks good to me.");

		// The reply wakes the sender, as a card the other way.
		const third = await nextTurn(from, 2);
		expect(third.provider).toBe("claude");
		expect(third.prompt).toContain("Looks good to me.");
		// Its reply wakes nobody: that would be agents thanking each other until the limit.
		expect(await box(third.turnId, { op: "chat.message", to: "agent:codex", text: "One more thing" })).toMatchObject({ ok: false, code: "agent_turn_limit" });
		await finish(third, id, "Thanks.");
		expect(turns.length).toBe(from + 3);
		expect((await messages(id)).some((m) => m.meta?.turnLimit === 2)).toBe(true);

		// A person writing starts the count again.
		await say(id, "Ask it again");
		const fourth = await nextTurn(from, 3);
		expect(await box(fourth.turnId, { op: "chat.message", to: "agent:codex", text: "Again?" })).toMatchObject({ ok: true });
		fourth.end();
		const fifth = await nextTurn(from, 4);
		await t.deps.db.update(workspace).set({ agentsMayMessage: false }).where(eq(workspace.id, wsId));
		await finish(fifth, id, "A reply nobody is woken for.");
		expect(turns.length).toBe(from + 5);
	});

	test("switched off, from a terminal, or to nobody: refused; a message that starts with @name is for that agent", async () => {
		const { id, turn } = await start("@codex Hello");
		expect(turn.provider).toBe("codex");
		expect(await box(null, { op: "chat.message", to: "agent:codex", text: "Hi" })).toMatchObject({ ok: false, code: "turn_only" });
		expect(await box(turn.turnId, { op: "chat.message", to: "agent:nobody", text: "Hi" })).toMatchObject({ ok: false, code: "workspace_agent_not_found" });
		await t.deps.db.update(workspace).set({ agentsMayMessage: false }).where(eq(workspace.id, wsId));
		expect(await box(turn.turnId, { op: "chat.message", to: "agent:claude", text: "Hi" })).toMatchObject({ ok: false, code: "agents_may_not_message" });
		await finish(turn, id);
	});
});

describe("a second opinion", () => {
	test("is hidden from the first agent until sent, then reaches it; follow-up and dismiss work on the child", async () => {
		const { id, from, turn } = await start("Plan the cache");
		await finish(turn, id, "Use Redis for the cache.");

		const res = await alex.post(`/v1/chats/${id}/second-opinions`, { text: "Is Redis right here?", agentId: codexAgent });
		expect(res.status).toBe(200);
		const childId = ((await res.json()) as { chat: { id: string; kind: string; parentChatId: string } }).chat;
		expect(childId).toMatchObject({ kind: "second_opinion", parentChatId: id });
		const asked = await nextTurn(from, 1);
		expect(asked.provider).toBe("codex");
		// It reads the conversation so far; the first agent's own chat lists it only as a card.
		expect(asked.prompt).toContain("Use Redis for the cache.");
		expect(asked.prompt).toContain("Is Redis right here?");
		await finish(asked, childId.id, "SECRET-OPINION: an in-process LRU is enough.");
		await until(async () => (await messages(id)).some((m) => m.meta?.secondOpinion?.state === "answered"), "the card to say answered");

		await say(id, "And what about eviction?");
		const hidden = await nextTurn(from, 2);
		expect(hidden.provider).toBe("claude");
		expect(hidden.prompt).not.toContain("SECRET-OPINION");
		expect(hidden.prompt).not.toContain("Is Redis right here?");
		await finish(hidden, id);

		expect((await alex.post(`/v1/chats/${id}/second-opinions/${childId.id}/send`, { note: "Weigh this." })).status).toBe(200);
		const told = await nextTurn(from, 3);
		expect(told.prompt).toContain("SECRET-OPINION");
		expect(told.prompt).toContain("Weigh this.");
		await finish(told, id);
		expect((await alex.post(`/v1/chats/${id}/second-opinions/${childId.id}/send`, {})).status).toBe(409);

		expect((await alex.post(`/v1/chats/${id}/second-opinions/${childId.id}/follow-up`, { text: "How big an LRU?" })).status).toBe(200);
		const follow = await nextTurn(from, 4);
		expect(follow.prompt).toContain("How big an LRU?");
		await finish(follow, childId.id);
		expect((await alex.post(`/v1/chats/${id}/second-opinions/${childId.id}/dismiss`)).status).toBe(200);
		expect((await t.deps.chats.byId(childId.id))?.closedAt).toBeTruthy();
		// Under its parent, not among the workspace's chats.
		expect((await t.deps.chats.list(wsId, null, alex.id)).map((c) => c.id)).not.toContain(childId.id);
		expect(((await (await alex.get(`/v1/chats/${id}/children`)).json()) as { children: { id: string }[] }).children.map((c) => c.id)).toContain(childId.id);
		expect((await hannah.post(`/v1/chats/${id}/second-opinions`, { text: "Mine?" })).status).toBe(409);
	});
});

describe("yard crew", () => {
	test("a child gets only its task; a retry with the same key returns it; its end wakes the parent without ending its turn", async () => {
		const { id, from, turn: parent } = await start("The password is PARENT-HISTORY. Do the big thing.");
		const started = await box(parent.turnId, { op: "crew.run", rule: "Writing code", task: "Write the migration", role: "migrator", key: "k1" });
		expect(started).toMatchObject({ ok: true, data: { existing: false, state: "running", title: "migrator: Write the migration" } });
		const childId = (started as unknown as { data: { child: string } }).data.child;
		const child = await nextTurn(from, 1);
		expect(child.prompt).toContain("Write the migration");
		expect(child.prompt).toContain("migrator");
		expect(child.prompt).not.toContain("PARENT-HISTORY");

		expect(await box(parent.turnId, { op: "crew.run", rule: "Writing code", task: "Write the migration", key: "k1" })).toMatchObject({ ok: true, data: { existing: true, child: childId } });
		expect(turns.length).toBe(from + 2);
		expect(await t.deps.chats.byId(childId)).toMatchObject({ kind: "child", parentChatId: id, userId: alex.id });

		// It ends while the parent runs: the parent's turn goes on, and hears of it.
		child.end("Migration written.");
		await until(() => parent.written.some((w) => (w as { type: string; text?: string }).type === "user_message" && JSON.stringify(w).includes("Migration written.")), "the parent to be told");
		expect(parent.ended).toBe(false);
		expect(t.deps.chats.isRunning(id)).toBe(true);
		await finish(parent, id);

		// Later, with the parent's turn over, a child's end queues a turn.
		const later = turns.length;
		await say(id, "More");
		const parent2 = await nextTurn(later);
		expect(await box(parent2.turnId, { op: "crew.run", rule: "writing-code", task: "Write the docs", agent: "Codex" })).toMatchObject({ ok: true });
		const child2 = await nextTurn(later, 1);
		expect(child2.provider).toBe("codex");
		await finish(parent2, id);
		child2.end("Docs written.");
		const woken = await nextTurn(later, 2);
		expect(woken.prompt).toContain("Docs written.");
		await finish(woken, id);
	});

	test("limits: children at once, depth, a known rule, and only from a running turn", async () => {
		await t.deps.db.update(workspace).set({ delegateMaxChildren: 1 }).where(eq(workspace.id, wsId));
		const { id, from, turn: parent } = await start("Go");
		expect(await box(null, { op: "crew.run", rule: "Writing code", task: "x" })).toMatchObject({ ok: false, code: "turn_only" });
		expect(await box("turn-gone", { op: "crew.status" })).toMatchObject({ ok: false, code: "turn_only" });
		expect(await box(parent.turnId, { op: "crew.run", rule: "Nope", task: "x" })).toMatchObject({ ok: false, code: "crew_rule_not_found" });

		const first = await box(parent.turnId, { op: "crew.run", rule: "Writing code", task: "First" });
		expect(first).toMatchObject({ ok: true });
		const firstId = (first as unknown as { data: { child: string } }).data.child;
		const child = await nextTurn(from, 1);
		expect(await box(parent.turnId, { op: "crew.run", rule: "Writing code", task: "Second" })).toMatchObject({ ok: false, code: "delegate_limit" });
		// A child cannot delegate at the default depth; changing the setting lets it.
		expect(await box(child.turnId, { op: "crew.run", rule: "Writing code", task: "Deeper" })).toMatchObject({ ok: false, code: "delegate_depth" });
		await t.deps.db.update(workspace).set({ delegateMaxDepth: 2 }).where(eq(workspace.id, wsId));
		expect(await box(child.turnId, { op: "crew.run", rule: "Writing code", task: "Deeper" })).toMatchObject({ ok: true });
		const deeper = await nextTurn(from, 2);
		deeper.end();
		await until(() => child.written.some((w) => (w as { type: string }).type === "user_message"), "its parent, the child, to be told");

		// Stopped by its parent: it reports nothing back.
		expect(await box(parent.turnId, { op: "crew.status", child: firstId })).toMatchObject({ ok: true, data: { children: [expect.objectContaining({ child: firstId })] } });
		expect(await box(parent.turnId, { op: "crew.cancel", child: "cht_nope" })).toMatchObject({ ok: false, code: "child_not_found" });
		await endAll(from, id, firstId);
	});

	test("agent picks: the prompt offers the rule's list, the pick does the work, and an agent off the list is refused", async () => {
		await t.deps.db.update(crewRule).set({ mode: "agent_picks" }).where(eq(crewRule.id, ruleId));
		const [outsider] = await t.deps.db.insert(workspaceAgent).values({ workspaceId: wsId, provider: "claude", name: "Off the list", position: 9 }).returning();
		const { id, from, turn: parent } = await start("Go");
		expect(parent.prompt).toContain("- Writing code (the default): Claude Code, Codex (you choose one of them with --agent)");
		expect(await box(parent.turnId, { op: "crew.run", rule: "Writing code", task: "x", agent: outsider!.name })).toMatchObject({ ok: false, code: "agent_not_in_rule" });
		expect(await box(parent.turnId, { op: "crew.run", rule: "Writing code", task: "x", agent: outsider!.id })).toMatchObject({ ok: false, code: "agent_not_in_rule" });
		expect(await box(parent.turnId, { op: "crew.run", rule: "Writing code", task: "Picked", agent: "Codex" })).toMatchObject({ ok: true });
		const child = await nextTurn(from, 1);
		expect(child.provider).toBe("codex");
		await t.deps.db.delete(workspaceAgent).where(eq(workspaceAgent.id, outsider!.id));
		await t.deps.db.update(crewRule).set({ mode: "in_order" }).where(eq(crewRule.id, ruleId));
		await endAll(from, id);
	});

	test("--wait: a question ends the wait and is reported; what it read does not wake the parent again", async () => {
		const { id, from, turn: parent } = await start("Go");
		const childId = ((await box(parent.turnId, { op: "crew.run", rule: "Writing code", task: "Choose" })) as unknown as { data: { child: string } }).data.child;
		const child = await nextTurn(from, 1);
		expect(await box(parent.turnId, { op: "crew.status", child: childId, waiting: true })).toMatchObject({ ok: true, data: { children: [expect.objectContaining({ state: "running" })] } });
		await finish(child, childId, 'Which?\n\n```json chat-questions\n[{ "id": "q1", "question": "Which table?", "type": "text" }]\n```');
		expect(await box(parent.turnId, { op: "crew.status", child: childId, waiting: true })).toMatchObject({ ok: true, data: { children: [expect.objectContaining({ state: "awaiting_input", questions: [expect.objectContaining({ question: "Which table?" })] })] } });
		await finish(parent, id);
		await Bun.sleep(30);
		expect(turns.length).toBe(from + 2);
	});
});

describe("handing a chat over", () => {
	test("the next agent is told what it has not seen, the chat shows it, and each keeps its own session", async () => {
		const { id, from, turn } = await start("Start");
		await finish(turn, id, "Claude did the first part.");
		await say(id, "Second part", { agentId: codexAgent });
		const codex = await nextTurn(from, 1);
		expect(codex.provider).toBe("codex");
		expect(codex.resume).toBeUndefined();
		expect(codex.prompt).toContain("# What happened here while you were away");
		expect(codex.prompt).toContain("Claude did the first part.");
		expect((await messages(id)).find((m) => m.meta?.handoff)?.meta.handoff).toMatchObject({ to: "Codex" });
		await finish(codex, id, "Codex did the second part.");
		// Back to the first: it resumes its own session, and hears only what it missed.
		await say(id, "Third part", { agentId: claudeAgent });
		const back = await nextTurn(from, 2);
		expect(back.provider).toBe("claude");
		expect(back.resume).toBeDefined();
		const section = back.prompt.split("# What happened here while you were away")[1]!;
		expect(section).toContain("Codex did the second part.");
		expect(section.split("<conversation>")[0]).not.toContain("Claude did the first part.");
		await finish(back, id);
		// The same agent again: nothing to hand over.
		await say(id, "Fourth part", { agentId: claudeAgent });
		const same = await nextTurn(from, 3);
		expect(same.prompt).not.toContain("# What happened here while you were away");
		await finish(same, id);
	});
});

describe("out of usage", () => {
	test("mid-turn the message falls through to the next agent; with nobody left it asks, and a reset does not start it", async () => {
		const { db, chats } = t.deps;
		const { id, from, turn: first } = await start("Work");
		expect(first.provider).toBe("claude");
		first.emit({ type: "error", message: "usage limit reached", auth: false, usageLimit: true });
		first.emit({ type: "done", code: 1 });
		// The same message, on the next agent of the rule; the chat says why.
		const next = await nextTurn(from, 1);
		expect(next.provider).toBe("codex");
		expect(next.prompt).toContain("Work");
		next.emit({ type: "error", message: "usage limit reached", auth: false, usageLimit: true, resetsAt: new Date(Date.now() + 3600_000).toISOString() });
		next.emit({ type: "done", code: 1 });
		await until(async () => (await chats.byId(id))?.status === "awaiting_input", "the chat to ask");
		const [held] = await chats.queue(id);
		expect(held).toMatchObject({ held: true, text: "Work" });
		// Codex's reset came and went: the message still waits for a person, who picks Claude's account back up.
		await db.update(agentUsageLimit).set({ resetsAt: new Date(Date.now() - 1000) });
		await chats.resumeDue();
		await Bun.sleep(30);
		expect(turns.length).toBe(from + 2);
		expect((await chats.queue(id))[0]).toMatchObject({ held: true });
		await db.delete(agentUsageLimit);
		expect((await alex.post(`/v1/chats/${id}/held/choose`, { agentId: claudeAgent })).status).toBe(200);
		const chosen = await nextTurn(from, 2);
		expect(chosen.provider).toBe("claude");
		await finish(chosen, id);
		expect((await messages(id)).some((m) => m.meta?.crewFallthrough?.to === "Codex")).toBe(true);
	});
});

describe("proposed steps", () => {
	test("run as children in order and side by side, through the resolver, and starting again starts nothing twice", async () => {
		const { id, from, turn } = await start("Plan it");
		const steps = [{ id: "a", title: "One", task: "Do one" }, { id: "b", title: "Two", task: "Do two", agent: "Codex" }, { id: "c", title: "Three", task: "Do three", after: ["a", "b"] }];
		const findings = [{ finding: "It leaks", by: "Codex", verdict: "confirmed" }];
		await finish(turn, id, `Here.\n\n\`\`\`json chat-steps\n${JSON.stringify(steps)}\n\`\`\`\n\n\`\`\`json chat-findings\n${JSON.stringify(findings)}\n\`\`\``);
		const message = (await messages(id)).find((m) => m.role === "agent")!;
		expect(message.meta.findings).toEqual([{ finding: "It leaks", by: "Codex", verdict: "confirmed" }]);
		expect(message.meta.steps?.map((s) => s.state)).toEqual(["proposed", "proposed", "proposed"]);

		const res = await alex.post(`/v1/chats/${id}/steps/start`, { messageId: message.id });
		expect(res.status).toBe(200);
		const started = ((await res.json()) as { steps: { id: string; state: string; chatId: string }[] }).steps;
		expect(started.map((s) => s.state)).toEqual(["running", "running", "waiting"]);
		const one = await nextTurn(from, 1);
		const two = await nextTurn(from, 2);
		expect(new Set([one.provider, two.provider])).toEqual(new Set(["claude", "codex"]));
		expect((await alex.post(`/v1/chats/${id}/steps/start`, { messageId: message.id })).status).toBe(200);
		expect(turns.length).toBe(from + 3);
		one.end();
		two.end();
		const three = await nextTurn(from, 3);
		expect(three.prompt).toContain("Do three");
		expect(three.prompt).not.toContain("Plan it");
		three.end();
		await until(async () => (await messages(id)).find((m) => m.id === message.id)?.meta.steps?.every((s) => s.state === "done") ?? false, "the steps to be done");
		const kids = await t.deps.db.select().from(chat).where(eq(chat.parentChatId, id));
		expect(kids.map((k) => k.stepId).sort()).toEqual(["a", "b", "c"]);
	});
});

describe("yard agent (plan 10)", () => {
	const runners = (list: { id: string; name: string; online: boolean; platform: string; spec?: string; state?: string }[]) => {
		t.deps.remoteRuns.eligibleRunners = (async () => list.map((r) => ({ spec: "", state: "confirmed", outdated: false, ...r }))) as never;
	};

	test("the lead calls an agent by name: a child under its name, its end wakes the lead; list shows tags and first tasks", async () => {
		await t.deps.db.update(workspaceAgent).set({ tags: ["review"], firstFor: ["Second opinions"] }).where(eq(workspaceAgent.id, codexAgent));
		const { id, from, turn: lead } = await start("Build it, then have it reviewed");
		// The prompt lists the agents with what they get first, and offers yard agent call.
		expect(lead.prompt).toContain("- codex (codex");
		expect(lead.prompt).toContain("give it first: Second opinions");
		expect(lead.prompt).toContain("yard agent call <agent> --task <file>");
		const listed = await box(lead.turnId, { op: "agent.list" });
		expect(listed).toMatchObject({ ok: true, data: { agents: expect.arrayContaining([expect.objectContaining({ name: "Codex", cli: "codex", tags: ["review"], firstFor: ["Second opinions"] })]) } });
		expect(await box(lead.turnId, { op: "agent.call", agent: "codex", task: "Review the diff\nAll of it", computer: "any", key: "r1" })).toMatchObject({ ok: true, data: { existing: false, agent: "Codex", computer: null, title: "Codex: Review the diff" } });
		const child = await nextTurn(from, 1);
		expect(child.provider).toBe("codex");
		expect(child.prompt).toContain("Review the diff");
		expect(await box(lead.turnId, { op: "agent.call", agent: "codex", task: "Review the diff", key: "r1" })).toMatchObject({ ok: true, data: { existing: true } });
		child.end("Reviewed: fine.");
		await until(() => lead.written.some((w) => JSON.stringify(w).includes("Reviewed: fine.")), "the lead to be told");
		await finish(lead, id);
		expect(await box(lead.turnId, { op: "agent.call", agent: "nobody", task: "x" })).toMatchObject({ ok: false });
	});

	/** Codex needs a Windows computer while `fn` runs, in a new chat whose lead turn has started. */
	const onWindows = async (fn: (id: string, lead: Turn, from: number) => Promise<void>) => {
		await t.deps.db.update(workspaceAgent).set({ computer: "windows" }).where(eq(workspaceAgent.id, codexAgent));
		try {
			const { id, turn, from } = await start("Ship the Windows build");
			await fn(id, turn, from);
		} finally {
			t.deps.links.version = () => "0.66.0";
			await t.deps.db.update(workspaceAgent).set({ computer: null }).where(eq(workspaceAgent.id, codexAgent));
		}
	};
	/** A Windows computer of the org at `version`, online. */
	const windows = async (name: string, version: string) => {
		const [{ orgId }] = (await t.deps.db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, wsId))) as [{ orgId: string }];
		const [win] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name, tokenHash: `h-${name}`, version, capabilities: { ...caps, os: "windows" } }).returning();
		t.deps.links.version = (id: string) => (id === win!.id ? version : "0.66.0");
		runners([{ id: win!.id, name, online: true, platform: "windows x64" }]);
		return win!.id;
	};
	const remoteRunnerOf = async (chatId: string) => {
		const [row] = await t.deps.db.select({ remote: container.remoteRunnerId }).from(chat).innerJoin(container, eq(container.id, chat.containerId)).where(eq(chat.id, chatId));
		return row!.remote;
	};

	test("an agent that needs a computer: none online is no_computer; one that fits becomes the project's remote computer", () =>
		onWindows(async (id, lead, from) => {
			runners([{ id: "run_win", name: "win-01", online: false, platform: "windows x64" }, { id: "run_mac", name: "mac-01", online: true, platform: "darwin arm64" }]);
			const refused = await box(lead.turnId, { op: "agent.call", agent: "codex", task: "Build the installer" });
			expect(refused).toMatchObject({ ok: false, code: "no_computer" });
			expect((refused as { error: string }).error).toContain("win-01 fits but is offline");

			// Older than remote sessions (0.62.0): the agent runs here and sends its work over with yard remote run.
			const win = await windows("win-01", "0.61.0");
			expect(await box(lead.turnId, { op: "agent.call", agent: "codex", task: "Build the installer" })).toMatchObject({ ok: true, data: { computer: "win-01" } });
			const child = await nextTurn(from, 1);
			expect(child.prompt).toContain("yard remote run");
			expect(await remoteRunnerOf(id)).toBe(win);
			child.end("Built.");
			await until(() => lead.written.some((w) => JSON.stringify(w).includes("Built.")), "the lead to be told");
			await finish(lead, id);
		}));

	/** The permission prompts asked of computers (`remote.ask`), as the stubbed link saw them. */
	const asking = () => {
		const asked: { on: string; preview: { runId: string; session?: Record<string, unknown>; commands: string[]; timeoutMinutes: number } }[] = [];
		const call = t.deps.links.call;
		t.deps.links.call = (async (on: string, method: string, params: { preview: (typeof asked)[number]["preview"] }) => {
			if (method === "remote.ask") asked.push({ on, preview: params.preview });
			return { ok: true, shown: true };
		}) as never;
		return { asked, restore: () => (t.deps.links.call = call) };
	};
	/** The session's permission prompt, as its row keeps it. */
	const sessionRun = async (chatId: string) => {
		const runId = (await t.deps.chats.byId(chatId))!.remoteSession!.permission!.runId;
		return (await t.deps.db.select().from(remoteRun).where(eq(remoteRun.id, runId)))[0]!;
	};

	test("on a computer from 0.62.0 it is a live session: its owner is asked first; once allowed its turn runs there in its own folder, and its card in the lead's chat follows it", () =>
		onWindows(async (id, lead, from) => {
			const win = await windows("win-02", "0.62.0");
			const { asked, restore } = asking();
			try {
				expect(await box(lead.turnId, { op: "agent.call", agent: "codex", task: "Build the installer" })).toMatchObject({ ok: true, data: { computer: "win-02", permission: "waiting", state: "running" } });
			} finally {
				restore();
			}
			const [waiting] = await t.deps.db.select().from(chat).where(eq(chat.parentChatId, id));
			// The same prompt as a remote run's, on that computer, with the agent, its model, the task and the time limit.
			expect(asked).toEqual([{ on: win, preview: expect.objectContaining({ computer: { id: win, name: "win-02" }, commands: [], session: expect.objectContaining({ chatId: waiting!.id, agentId: codexAgent, agent: "Codex", task: "Build the installer" }), timeoutMinutes: 120 }) }]);
			const run = await sessionRun(waiting!.id);
			expect(run).toMatchObject({ state: "queued", needKey: "session", approval: { state: "waiting", approvers: [alex.id] } });
			expect((await t.deps.remoteRuns.pendingFor((await t.deps.db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, wsId)))[0]!.orgId, alex.id)).map((r) => r.id)).toContain(run.id);
			// Nothing went there yet; the card says it waits.
			await Bun.sleep(50);
			expect(turns.length).toBe(from + 1);
			expect((await messages(id)).find((m) => m.meta.remoteSession)?.meta.remoteSession?.text).toContain("Waiting for permission on win-02");

			await t.deps.remoteRuns.decide(run.id, "once", { userId: alex.id, via: "web" });
			expect(await sessionRun(waiting!.id)).toMatchObject({ state: "passed", approval: { state: "approved", choice: "once" } });
			expect(await t.deps.db.select().from(remoteRunDecision).where(eq(remoteRunDecision.remoteRunId, run.id))).toEqual([expect.objectContaining({ choice: "once", via: "web", decidedBy: alex.id })]);
			const child = await nextTurn(from, 1);
			const [childRow] = await t.deps.db.select().from(chat).where(eq(chat.parentChatId, id));
			// Over the same stream as any turn, to that computer, in a session named after the child chat.
			expect(child.on).toBe(win);
			expect(child.session).toEqual({ id: childRow!.id, sources: [] });
			expect(child.prompt).toContain("sessions/<session>");
			expect(await remoteRunnerOf(id)).toBeNull();

			const card = async () => (await messages(id)).find((m) => m.meta.remoteSession)?.meta.remoteSession;
			expect(await card()).toMatchObject({ chatId: childRow!.id, agent: "Codex", computer: "win-02", folder: null });
			expect((await messages(id)).some((m) => m.text.startsWith("Started a child"))).toBe(false);

			const folder = `/home/yard/sessions/${childRow!.id}`;
			child.emit({ type: "folder", path: folder, repos: [] });
			await until(async () => (await card())?.folder === folder, "the card to show the folder");
			expect((await t.deps.chats.byId(childRow!.id))!.remoteSession).toMatchObject({ runnerId: win, folder });
			child.emit({ type: "text.delta", text: "Building the installer" });
			child.emit({ type: "tool", id: "t1", phase: "start", kind: "command", label: "msbuild installer.sln" });
			child.emit({ type: "tool", id: "t1", phase: "end", kind: "command", label: "msbuild installer.sln", ok: true, output: "Build succeeded.\n0 Warning(s)" });
			await until(async () => (await card())?.output.includes("Build succeeded.") ?? false, "the card to follow the session");
			expect(await card()).toMatchObject({ state: "running", text: "Building the installer", steps: [{ label: "msbuild installer.sln", done: true, ok: true }] });

			child.end("Built: installer.msi");
			await until(async () => (await card())?.state === "done", "the card to end");
			expect(await card()).toMatchObject({ state: "done", summary: "Built: installer.msi", folder });
			await until(() => lead.written.some((w) => JSON.stringify(w).includes("Built: installer.msi")), "the lead to be told");
			await finish(lead, id);
		}));

	test("a live session denied, or not answered in time, never reaches the computer and the lead is told; Always on this computer starts the next at once", () =>
		onWindows(async (id, lead, from) => {
			await windows("win-03", "0.62.0");
			const call = () => box(lead.turnId, { op: "agent.call", agent: "codex", task: "Sign the installer" });
			const newest = async () => (await t.deps.db.select().from(chat).where(eq(chat.parentChatId, id)).orderBy(asc(chat.createdAt))).at(-1)!;

			expect(await call()).toMatchObject({ ok: true, data: { permission: "waiting" } });
			const denied = await newest();
			await t.deps.remoteRuns.decide((await sessionRun(denied.id)).id, "deny", { userId: alex.id, via: "inbox" });
			expect(await sessionRun(denied.id)).toMatchObject({ state: "cancelled", approval: { state: "denied", choice: "deny" } });
			expect((await t.deps.chats.byId(denied.id))!.closedAt).not.toBeNull();
			await until(() => lead.written.some((w) => JSON.stringify(w).includes("was not started on win-03: Denied by Alex Kim")), "the lead to be told of the denial");
			expect(await box(lead.turnId, { op: "crew.status", child: denied.id })).toMatchObject({ ok: true, data: { children: [{ state: "stopped", reply: expect.stringContaining("Denied") }] } });
			// A message a person sends it meanwhile does not go there either.
			expect(turns.length).toBe(from + 1);

			expect(await call()).toMatchObject({ ok: true, data: { permission: "waiting" } });
			const silent = await newest();
			await (t.deps.remoteRuns as unknown as { expire(runId: string): Promise<void> }).expire((await sessionRun(silent.id)).id);
			expect(await sessionRun(silent.id)).toMatchObject({ state: "cancelled", approval: { state: "expired" } });
			expect((await t.deps.chats.byId(silent.id))!.remoteSession!.permission).toMatchObject({ state: "refused", why: expect.stringContaining("Nobody answered") });
			expect(turns.length).toBe(from + 1);

			expect(await call()).toMatchObject({ ok: true, data: { permission: "waiting" } });
			const allowed = await newest();
			await t.deps.remoteRuns.decide((await sessionRun(allowed.id)).id, "computer", { userId: alex.id, via: "desktop" });
			const first = await nextTurn(from, 1);
			expect(first.session?.id).toBe(allowed.id);
			first.end("Signed.");
			await idle(allowed.id);

			// The standing answer covers the next one: it starts without asking.
			const next = await call();
			expect(next).toMatchObject({ ok: true, data: { state: "running" } });
			expect((next as { data: Record<string, unknown> }).data.permission).toBeUndefined();
			const again = await newest();
			expect(await sessionRun(again.id)).toMatchObject({ state: "passed", approval: { state: "standing", choice: "computer" } });
			(await nextTurn(from, 2)).end("Signed again.");
			await idle(again.id);
			await endAll(from, id);
		}));

	test("crew rules become tags and first tasks once; one lead per workspace", async () => {
		const [rule] = await t.deps.db.insert(crewRule).values({ workspaceId: wsId, name: "3D models", instructions: "Blender work and renders.\nMore.", agentIds: [claudeAgent], isDefault: false, position: 5 }).returning();
		try {
			const read = async () => (await t.deps.crew.agents(wsId)).find((a) => a.id === claudeAgent)!;
			const first = await read();
			expect(first.tags).toContain("3d-models");
			expect(first.firstFor).toContain("Blender work and renders.");
			await t.deps.crew.agents(wsId);
			expect((await read()).firstFor.filter((f) => f === "Blender work and renders.")).toHaveLength(1);
			// A person removing a migrated tag keeps it removed.
			await alex.patch(`/v1/workspace-agents/${claudeAgent}`, { tags: [] });
			expect((await read()).tags).toEqual([]);

			expect((await alex.patch(`/v1/workspace-agents/${claudeAgent}`, { lead: true })).status).toBe(200);
			expect((await alex.patch(`/v1/workspace-agents/${codexAgent}`, { lead: true })).status).toBe(200);
			expect((await t.deps.crew.agents(wsId)).filter((a) => a.lead).map((a) => a.id)).toEqual([codexAgent]);
			expect((await t.deps.crew.lead(wsId))?.id).toBe(codexAgent);
		} finally {
			await t.deps.db.update(workspaceAgent).set({ lead: false }).where(eq(workspaceAgent.workspaceId, wsId));
			await t.deps.db.delete(crewRule).where(eq(crewRule.id, rule!.id));
		}
	});
});

describe("out of usage partway through the work", () => {
	test("at the reset the agent carries on where it stopped, told to resume its run and how little usage is left", async () => {
		const { db, chats } = t.deps;
		const id = await newChat();
		const from = turns.length;
		// Pinned to Claude: nobody else takes the message, so it waits for the reset.
		await say(id, "Now the runner", { agentId: claudeAgent });
		const working = await nextTurn(from);
		working.emit({ type: "text.delta", text: "Started workflow wf_1234abcd-5ef; 12 of 90 reviewers done." });
		working.emit({ type: "limits", windows: [{ kind: "five_hour", usedPercent: 100, resetsAt: new Date(Date.now() + 3600_000).toISOString(), status: "rejected" }, { kind: "seven_day", usedPercent: 81, resetsAt: new Date(Date.now() + 5 * 86400_000).toISOString() }] });
		working.emit({ type: "error", message: "You've hit your 5-hour limit · resets 4:20am (UTC)", auth: false, usageLimit: true, resetsAt: new Date(Date.now() + 3600_000).toISOString() });
		working.emit({ type: "done", code: 1 });
		await until(async () => (await chats.queue(id)).some((q) => q.held), "the message to be held");
		expect((await chats.queue(id))[0]).toMatchObject({ held: true, text: "Carry on after the usage limit", editable: false });
		const [row] = await db.select().from(chatQueue).where(eq(chatQueue.chatId, id));
		expect(row!.text.startsWith(USAGE_CARRY_ON_MARK)).toBe(true);
		expect(row!.text).toContain("Now the runner");
		// Usage is back, and Alex picks Claude's account back up (this workspace asks when nobody is left).
		await db.delete(agentUsageLimit);
		expect((await alex.post(`/v1/chats/${id}/held/choose`, { agentId: claudeAgent })).status).toBe(200);
		const next = await nextTurn(from, 1);
		expect(next.provider).toBe("claude");
		expect(next.prompt).toContain("resumeFromRunId");
		expect(next.prompt).toContain("Carry on where you stopped");
		// Resumed before the reset: both windows are told as last seen.
		expect(next.prompt).toContain("# AI usage left");
		expect(next.prompt).toContain("- 5-hour window: 100% used, resets ");
		expect(next.prompt).toContain("- weekly window: 81% used");
		await finish(next, id);
		const said = await messages(id);
		expect(said.filter((m) => m.role === "user" && m.text === "Now the runner")).toHaveLength(1);
		expect(said.some((m) => m.role === "system" && m.text === USAGE_RESUME_LINE)).toBe(true);
		await db.delete(agentUsageLimit);
	});
});
