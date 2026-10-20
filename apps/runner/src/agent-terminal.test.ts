import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { AgentAccount, AgentLoginState, Chat, ChatMessage } from "@yard/shared/contract";
import { USER_HOME_DIR } from "./fs/layout.ts";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let hannah: Person;
let wsId: string;
let accountId: string;
let runner: { runnerId: string; test: TestRunner };
/** What the API opened on the runner: the method and its params. */
const opened: { method: string; params: Record<string, unknown> }[] = [];

const chatOf = (who: Person, id: string) => who.json<Chat>(`/v1/chats/${id}`);
const say = (who: Person, chatId: string, text: string) => who.request(`/v1/chats/${chatId}/messages`, { json: { text } });
const lastOf = (chat: Chat, role: ChatMessage["role"]) => chat.messages.filter((m) => m.role === role).at(-1);
async function settled(who: Person, chatId: string, ms = 20_000): Promise<Chat> {
	await until(async () => {
		const c = await chatOf(who, chatId);
		return c.status !== "running" && c.queue.length === 0 && !c.live;
	}, ms, "the turn to end");
	return chatOf(who, chatId);
}

/** A browser's terminal socket: what it was shown, and what the API said about it. */
function attach(who: Person, terminalId: string) {
	const ws = new WebSocket(`${stack.url.replace("http", "ws")}/ws/terminals/${terminalId}?cols=100&rows=30`, { headers: { cookie: who.cookie, origin: ORIGIN } } as never);
	const view = { ws, output: "", system: [] as string[], closed: false };
	ws.addEventListener("message", (e) => {
		const chunk = JSON.parse(String(e.data)) as { type: string; data?: string; message?: string };
		if (chunk.type === "output" && chunk.data) view.output += Buffer.from(chunk.data, "base64").toString("utf8");
		if (chunk.type === "system" && chunk.message) view.system.push(chunk.message);
	});
	ws.addEventListener("close", () => (view.closed = true));
	return view;
}
const type = (view: ReturnType<typeof attach>, data: string) => view.ws.send(JSON.stringify({ type: "input", data }));

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");

	// A signed-in agent account: a terminal session runs on its credentials.
	accountId = (await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } })).id;
	await alex.json(`/v1/agent-accounts/${accountId}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login`)).phase === "awaiting_code", 10_000, "the sign-in URL");
	await alex.json(`/v1/agent-accounts/${accountId}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "signed in");

	const links = stack.api.deps.links;
	const open = links.openStream.bind(links);
	links.openStream = ((runnerId, method, params, options) => {
		opened.push({ method, params: params as Record<string, unknown> });
		return open(runnerId, method, params, options);
	}) as typeof links.openStream;
});
afterAll(async () => {
	await stack.stop();
});

test("the chat's agent in a terminal: typed prompts and chat messages reach it and the chat follows; after an exit the chat carries the same session on", async () => {
	const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
	const turns = () => opened.filter((o) => o.method === "agent.turn");
	const terminals = () => opened.filter((o) => o.method === "agent.terminal");
	const digest = async () => (await stack.api.deps.sealed.copies("user", alex.id, `agent:${accountId}`))[0]!.digest;

	// A headless turn first: its CLI session is the chat's from now on.
	await say(alex, chat.id, "@@say First answer.");
	await settled(alex, chat.id);
	const sessionOf = (params: Record<string, unknown>) => params.resume as string | undefined;
	expect(turns().at(-1)!.params.chatId).toBe(chat.id);

	// Opened while a turn runs: nothing is stopped. The turn goes on to its end and its reply is posted once; then the
	// terminal opens by itself, resuming the CLI session that turn wrote.
	await say(alex, chat.id, "@@sleep 3000\n@@say Slow.");
	await until(async () => (await chatOf(alex, chat.id)).status === "running", 10_000, "the slow turn");
	const terminalsBefore = terminals().length;
	expect(await alex.json<{ terminalId: string | null; pending?: boolean }>(`/v1/chats/${chat.id}/terminal`, { json: { cols: 100, rows: 30 } })).toEqual({ terminalId: null, pending: true });
	expect(await chatOf(alex, chat.id)).toMatchObject({ status: "running", terminalPending: true });
	expect(terminals()).toHaveLength(terminalsBefore);
	await until(async () => (await chatOf(alex, chat.id)).status === "terminal", 20_000, "the terminal after the turn");
	const id = sessionOf(turns().at(-1)!.params)!;
	expect(id).toStartWith("fake-");
	const opened1 = await chatOf(alex, chat.id);
	expect(opened1.terminalPending).toBe(false);
	expect(opened1.messages.filter((m) => m.role === "agent" && m.text === "Slow.")).toHaveLength(1);
	expect(opened1.messages.at(-1)).toMatchObject({ role: "agent", text: "Slow." });
	expect(terminals()).toHaveLength(terminalsBefore + 1);
	expect(terminals().at(-1)!.params).toMatchObject({ cols: 100, rows: 30 });

	// The session the chat's turns had, resumed in the TUI; the chat says it is live in the terminal.
	const terminalId = opened1.live!.terminal!.terminalId;
	expect(terminalId).toStartWith("trm_");
	expect(sessionOf(terminals().at(-1)!.params)).toBe(id);
	// The credentials it took back on exit are compared with these, as the headless turn left them.
	const before = await digest();
	const live = await chatOf(alex, chat.id);
	expect(live.status).toBe("terminal");
	expect(live.live?.terminal).toEqual({ terminalId, busy: false });
	// The same terminal while it lives.
	expect((await alex.json<{ terminalId: string }>(`/v1/chats/${chat.id}/terminal`, { json: {} })).terminalId).toBe(terminalId);
	// Listed among the workspace's terminals as the chat's agent, for everyone who may watch.
	expect((await hannah.json<{ terminals: { id: string; agent?: { chatId: string } }[] }>(`/v1/workspaces/${wsId}/terminals`)).terminals).toContainEqual(expect.objectContaining({ id: terminalId, agent: { chatId: chat.id } }));

	const view = attach(alex, terminalId);
	await until(() => view.output.includes(`fake-agent (session ${id})`), 15_000, "the TUI, resuming the chat's session");

	// A prompt typed in the terminal is the owner's message in the chat, marked as from it, within 2 s; then the answer.
	type(view, "typed in the terminal\r");
	const typedAt = Date.now();
	await until(async () => (await chatOf(alex, chat.id)).messages.some((m) => m.role === "user" && m.text === "typed in the terminal"), 2_000, "the typed prompt in the chat");
	expect(Date.now() - typedAt).toBeLessThan(2_000);
	await until(async () => lastOf(await chatOf(alex, chat.id), "agent")?.text === "Echo: typed in the terminal", 5_000, "the answer in the chat");
	let state = await chatOf(alex, chat.id);
	expect(state.messages.find((m) => m.text === "typed in the terminal")).toMatchObject({ role: "user", via: "terminal", author: { id: alex.id, name: "Alex K" } });
	expect(state.status).toBe("terminal");

	// A message sent from the chat is typed into the terminal and answered there and in the chat; no turn of its own.
	const turnCount = turns().length;
	const sent = await say(alex, chat.id, "from the chat");
	expect(sent.status).toBe(200);
	await until(() => view.output.includes("Echo: from the chat"), 5_000, "the chat's message answered in the terminal");
	await until(async () => lastOf(await chatOf(alex, chat.id), "agent")?.text === "Echo: from the chat", 5_000, "and in the chat");
	state = await chatOf(alex, chat.id);
	expect(state.queue).toEqual([]);
	expect(state.messages.filter((m) => m.text === "from the chat")).toEqual([expect.objectContaining({ role: "user" })]);
	expect(state.messages.find((m) => m.text === "from the chat")!.via).toBeUndefined();
	expect(turns().length).toBe(turnCount);

	// Another editor watches it read-only: what they type never reaches the agent.
	const watcher = attach(hannah, terminalId);
	await until(() => watcher.output.includes("Echo: from the chat"), 5_000, "the watcher's replay");
	expect(watcher.system).toContain("You are watching this agent's terminal. Only the chat's owner can type in it.");
	type(watcher, "sneaky\r");
	// Nor can she end it.
	expect((await hannah.request(`/v1/chats/${chat.id}/terminal`, { method: "DELETE" })).status).toBe(409);

	// Closing the tab only detaches: reattaching replays what it showed, and the session still runs.
	view.ws.close();
	await until(() => view.closed, 5_000);
	const back = attach(alex, terminalId);
	await until(() => back.output.includes("Echo: typed in the terminal"), 5_000, "the replay on reattach");
	expect((await chatOf(alex, chat.id)).status).toBe("terminal");

	// Ctrl+C twice: the CLI exits, the chat says so and is free again; the refreshed credentials came back.
	type(back, "\x03");
	type(back, "\x03");
	await until(async () => (await chatOf(alex, chat.id)).status === "idle", 15_000, "the session's end");
	state = await chatOf(alex, chat.id);
	expect(lastOf(state, "system")).toMatchObject({ text: "Terminal session ended. The next message carries on from here.", via: "terminal" });
	expect(state.messages.some((m) => m.text.includes("sneaky"))).toBe(false);
	expect(state.live).toBeNull();
	await until(() => back.closed && watcher.closed, 5_000, "the sockets to close");
	await until(async () => (await digest()) !== before, 5_000, "the refreshed credentials");
	// The credentials are gone from the box; the transcripts stay with the chat.
	const home = runner.test.runner.account(wsId).home;
	const creds = join(runner.test.dataDir, "run", `ws-${wsId}`, "creds");
	expect(existsSync(creds) ? readdirSync(creds) : []).toEqual([]);
	expect(readdirSync(join(home, USER_HOME_DIR, ".yard", "agent-sessions", chat.id, "fake", "projects"), { recursive: true }).some((f) => String(f).endsWith(`${id}.jsonl`))).toBe(true);

	// The next chat message runs a headless turn that resumes the same session, and knows what was said in the terminal.
	await say(alex, chat.id, "@@recall");
	state = await settled(alex, chat.id);
	expect(sessionOf(turns().at(-1)!.params)).toBe(id);
	expect(lastOf(state, "agent")!.text).toBe("Recalled: typed in the terminal | from the chat");

	// Opening it again resumes the latest session, the one the chat just used; ending it from the chat hangs up.
	const again = await alex.json<{ terminalId: string }>(`/v1/chats/${chat.id}/terminal`, { json: {} });
	expect(sessionOf(terminals().at(-1)!.params)).toBe(id);
	await until(async () => !!runner.test.runner.ptys.get(`agent-${chat.id}`), 15_000, "the TUI again");
	expect((await alex.json<{ ended: boolean }>(`/v1/chats/${chat.id}/terminal`, { method: "DELETE" })).ended).toBe(true);
	await until(async () => (await chatOf(alex, chat.id)).status === "idle", 15_000, "ended from the chat");
	expect((await alex.json<{ terminals: { id: string }[] }>(`/v1/workspaces/${wsId}/terminals`)).terminals.some((t) => t.id === again.terminalId)).toBe(false);
}, 120_000);

test("opened while a turn runs, what was sent meanwhile is typed into the terminal once it opens; Don't open takes the request back", async () => {
	const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chats`, { json: {} });
	await say(alex, chat.id, "@@sleep 2000\n@@say Working.");
	await until(async () => (await chatOf(alex, chat.id)).status === "running", 10_000, "the turn");

	// Taken back before the turn ends: the turn goes on as if nothing was asked, and no terminal opens.
	expect((await alex.json<{ pending?: boolean }>(`/v1/chats/${chat.id}/terminal`, { json: {} })).pending).toBe(true);
	// Only its owner asks or takes it back.
	expect((await hannah.request(`/v1/chats/${chat.id}/terminal`, { method: "DELETE" })).status).toBe(409);
	expect((await alex.json<{ ended: boolean }>(`/v1/chats/${chat.id}/terminal`, { method: "DELETE" })).ended).toBe(true);
	expect((await chatOf(alex, chat.id)).terminalPending).toBe(false);
	let state = await settled(alex, chat.id);
	expect([state.status, lastOf(state, "agent")!.text]).toEqual(["idle", "Working."]);
	expect(runner.test.runner.ptys.get(`agent-${chat.id}`)).toBeUndefined();

	// Asked again during the next turn, with a message sent meanwhile: the turn ends, the terminal opens, and the waiting
	// message is typed into it rather than run headless.
	await say(alex, chat.id, "@@sleep 2000\n@@say Second.");
	await until(async () => (await chatOf(alex, chat.id)).status === "running", 10_000, "the second turn");
	expect((await alex.json<{ pending?: boolean }>(`/v1/chats/${chat.id}/terminal`, { json: {} })).pending).toBe(true);
	await say(alex, chat.id, "@@say Meanwhile.");
	const headless = opened.filter((o) => o.method === "agent.turn").length;
	await until(async () => {
		const c = await chatOf(alex, chat.id);
		return c.status === "terminal" && c.queue.length === 0 && c.live?.terminal?.busy === false && lastOf(c, "agent")?.text === "Meanwhile.";
	}, 30_000, "the waiting message answered in the terminal");
	state = await chatOf(alex, chat.id);
	expect(state.messages.filter((m) => m.role !== "system").slice(-4).map((m) => [m.role, m.text])).toEqual([
		["user", "@@sleep 2000\n@@say Second."],
		["agent", "Second."],
		["user", "@@say Meanwhile."],
		["agent", "Meanwhile."],
	]);
	expect(opened.filter((o) => o.method === "agent.turn")).toHaveLength(headless);
	expect((await alex.json<{ ended: boolean }>(`/v1/chats/${chat.id}/terminal`, { method: "DELETE" })).ended).toBe(true);
	await until(async () => (await chatOf(alex, chat.id)).status === "idle", 15_000, "the end");
}, 60_000);
