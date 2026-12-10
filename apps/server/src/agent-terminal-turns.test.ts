import { afterAll, beforeAll, expect, test } from "bun:test";
import type { AgentAccount, AgentLoginState, Chat, ChatMessage } from "@yard/shared/contract";
import { sameTyped } from "./agent/terminal.ts";
import { crewRule, workspaceAgent } from "../../api/src/db/schema/index.ts";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, ORIGIN, type Person, type TestStack, until, plainChat, newPlainChat } from "./testing/stack.ts";

/**
 * A person's own chat on an agent with a terminal (`CHAT_TERMINAL_AGENTS`) runs its turns in the chat's terminal
 * session: the first message starts it, "Open in terminal" attaches to that same session, messages wait for the CLI
 * to finish answering, Stop interrupts it, and End ends it until the next message resumes the CLI's session.
 */
let stack: TestStack;
let alex: Person;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };
/** What the API opened on the runner: the method and its params. */
const opened: { method: string; params: Record<string, unknown> }[] = [];
const written: string[] = [];
const typedOf = (chunk: unknown) => (chunk instanceof Uint8Array ? new TextDecoder().decode(chunk) : typeof chunk === "string" ? chunk : JSON.stringify(chunk));
const turns = () => opened.filter((o) => o.method === "agent.turn");
const terminals = () => opened.filter((o) => o.method === "agent.terminal");

const chatOf = (who: Person, id: string) => who.json<Chat>(`/v1/chats/${id}`);
const say = (who: Person, chatId: string, text: string) => who.request(`/v1/chats/${chatId}/messages`, { json: { text } });
const lastOf = (chat: Chat, role: ChatMessage["role"]) => chat.messages.filter((m) => m.role === role).at(-1);
/** The session's CLI answered everything sent so far. */
async function answered(who: Person, chatId: string, ms = 20_000): Promise<Chat> {
	await until(async () => {
		const c = await chatOf(who, chatId);
		return c.status === "terminal" && c.queue.length === 0 && c.live?.terminal?.busy === false;
	}, ms, "the session to answer");
	return chatOf(who, chatId);
}

function attach(who: Person, terminalId: string) {
	const ws = new WebSocket(`${stack.url.replace("http", "ws")}/ws/terminals/${terminalId}?cols=100&rows=30`, { headers: { cookie: who.cookie, origin: ORIGIN } } as never);
	const view = { ws, output: "", closed: false };
	ws.addEventListener("message", (e) => {
		const chunk = JSON.parse(String(e.data)) as { type: string; data?: string };
		if (chunk.type === "output" && chunk.data) view.output += Buffer.from(chunk.data, "base64").toString("utf8");
	});
	ws.addEventListener("close", () => (view.closed = true));
	return view;
}

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1", CHAT_TERMINAL_AGENTS: "fake" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");

	const accountId = (await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } })).id;
	await alex.json(`/v1/agent-accounts/${accountId}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login`)).phase === "awaiting_code", 10_000, "the sign-in URL");
	await alex.json(`/v1/agent-accounts/${accountId}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "signed in");

	const links = stack.api.deps.links;
	const open = links.openStream.bind(links);
	links.openStream = ((runnerId, method, params, options) => {
		opened.push({ method, params: params as Record<string, unknown> });
		// What is typed into a terminal session: a turn's prompt, in pieces.
		return open(runnerId, method, params, options).then((stream) => {
			const write = stream.write.bind(stream);
			stream.write = (chunk: unknown) => {
				if (method === "agent.terminal") written.push(typedOf(chunk));
				return write(chunk as never);
			};
			return stream;
		});
	}) as typeof links.openStream;
});
afterAll(async () => {
	await stack.stop();
});

test("a chat's turns run in its terminal session; opening it attaches to that session, closing keeps it, End ends it and the next message resumes it", async () => {
	const chat = await plainChat<Chat>(alex, wsId);

	// The first message starts the chat's terminal session and is answered there, with no headless turn.
	expect((await say(alex, chat.id, "@@say First answer.")).status).toBe(200);
	let state = await answered(alex, chat.id);
	expect(turns()).toHaveLength(0);
	expect(terminals()).toHaveLength(1);
	expect(state.messages.filter((m) => m.role !== "system").map((m) => [m.role, m.text])).toEqual([
		["user", "@@say First answer."],
		["agent", "First answer."],
	]);
	// What was typed in carries the turn's prompt; the chat shows the person's own words, not marked as typed in the terminal.
	expect(state.messages.find((m) => m.role === "user")!.via).toBeUndefined();
	const terminalId = state.live!.terminal!.terminalId;

	// "Open in terminal" is the same session: nothing is stopped and no second CLI starts.
	const { terminalId: shown } = await alex.json<{ terminalId: string }>(`/v1/chats/${chat.id}/terminal`, { json: { cols: 100, rows: 30 } });
	expect(shown).toBe(terminalId);
	expect(terminals()).toHaveLength(1);
	const view = attach(alex, terminalId);
	await until(() => view.output.includes("First answer."), 10_000, "the session's answer in the terminal");

	// Two messages sent one after the other: the second waits for the first answer, so the chat keeps their order.
	await say(alex, chat.id, "@@say One.");
	await say(alex, chat.id, "@@say Two.");
	state = await answered(alex, chat.id);
	expect(state.messages.filter((m) => m.role !== "system").slice(-4).map((m) => m.text)).toEqual(["@@say One.", "One.", "@@say Two.", "Two."]);
	await until(() => view.output.includes("Two."), 5_000, "both answered in the terminal");
	// Its history is not typed in again: the live session has it.
	expect(turns()).toHaveLength(0);

	// Stop while it answers interrupts the CLI: the answer is cut short, the session goes on and takes the next message.
	await say(alex, chat.id, "@@sleep 20000\n@@say Late.");
	await until(async () => (await chatOf(alex, chat.id)).live?.terminal?.busy === true && view.output.split("[Pasted text").length > 4, 10_000, "the long answer");
	await new Promise((r) => setTimeout(r, 300));
	expect((await alex.json<{ stopped: boolean }>(`/v1/chats/${chat.id}/cancel`, { json: {} })).stopped).toBe(true);
	await until(() => view.output.includes("(interrupted)"), 5_000, "the CLI interrupted");
	state = await chatOf(alex, chat.id);
	expect([state.status, state.live?.terminal?.busy]).toEqual(["terminal", false]);
	await say(alex, chat.id, "@@say After.");
	state = await answered(alex, chat.id);
	expect(lastOf(state, "agent")!.text).toBe("After.");
	expect(state.messages.some((m) => m.text === "Late.")).toBe(false);

	// Stop with nothing to stop leaves the session alone.
	expect((await alex.json<{ stopped: boolean }>(`/v1/chats/${chat.id}/cancel`, { json: {} })).stopped).toBe(false);
	expect((await chatOf(alex, chat.id)).status).toBe("terminal");

	// Closing the terminal only detaches: the session keeps running on the runner.
	view.ws.close();
	await until(() => view.closed, 5_000);
	await new Promise((r) => setTimeout(r, 500));
	expect((await chatOf(alex, chat.id)).status).toBe("terminal");
	expect(runner.test.runner.ptys.get(`agent-${chat.id}`)).toBeDefined();

	// End stops it; the next message starts it again on the same CLI session.
	expect((await alex.json<{ ended: boolean }>(`/v1/chats/${chat.id}/terminal`, { method: "DELETE" })).ended).toBe(true);
	await until(async () => (await chatOf(alex, chat.id)).status === "idle", 15_000, "the end");
	const kept = (await stack.api.deps.chats.byId(chat.id))!.cliSession!.sessionId;
	expect(kept).toBeTruthy();
	await say(alex, chat.id, "@@say Back.");
	state = await answered(alex, chat.id);
	expect(terminals()).toHaveLength(2);
	expect(terminals()[1]!.params.resume).toBe(kept);
	expect(lastOf(state, "agent")!.text).toBe("Back.");
	const again = attach(alex, state.live!.terminal!.terminalId);
	await until(() => again.output.includes(`fake-agent (session ${kept})`), 10_000, "the resumed session");
	expect(turns()).toHaveLength(0);

	// Closing the chat's tab takes its session with it.
	expect((await alex.request(`/v1/chats/${chat.id}`, { method: "DELETE" })).status).toBeLessThan(300);
	await until(() => !runner.test.runner.ptys.get(`agent-${chat.id}`), 15_000, "the session to end with its chat");
}, 120_000);

test("the reply streams into the chat as the session's CLI draws it, and the finished block takes its place once", async () => {
	const chat = await newPlainChat<Chat>(alex, wsId);
	const reply = ["Here is the plan for the **bulk bar**:", "", "1. Add it above the grid.", "2. Keep the selection.", "3. Count what is selected.", "That is all."];
	await say(alex, chat.id, `@@rowms 500\n@@reply\n${reply.join("\n")}\n@@end`);

	// What the chat shows while the CLI is still answering: it grows a row at a time, before the transcript has the block.
	const seen: string[] = [];
	await until(async () => {
		const c = await chatOf(alex, chat.id);
		const text = c.live?.terminal?.busy ? c.live.text : "";
		if (text && seen.at(-1) !== text) seen.push(text);
		return c.messages.some((m) => m.role === "agent");
	}, 20_000, "the reply");
	const streamed = seen.filter((text) => !text.includes("That is all."));
	expect(streamed.length).toBeGreaterThanOrEqual(2);
	expect(streamed[0]).toStartWith("Here is the plan for the bulk bar:\n");
	for (const [i, text] of streamed.entries()) if (i) expect(text.startsWith(streamed[i - 1]!)).toBe(true);
	expect(streamed.at(-1)).toContain("2. Keep the selection.\n");

	// Once the block is whole, the transcript's copy is the reply: Markdown as written, nothing twice.
	const state = await answered(alex, chat.id);
	expect(lastOf(state, "agent")!.text).toBe(reply.join("\n"));
	expect(state.messages.filter((m) => m.role === "agent")).toHaveLength(1);
}, 60_000);

test("a turn the session cannot take ends the session first and runs headless, on the same chat", async () => {
	const chat = await newPlainChat<Chat>(alex, wsId);
	await say(alex, chat.id, "@@say In the terminal.");
	await answered(alex, chat.id);
	const before = turns().length;

	// A message another chat's agent sends (`yard chat message`) is not a turn of the session: it ends the session, then
	// runs as a headless turn. Specs, implementations and Yard's own resumes go the same way.
	const engine = stack.api.deps.chats;
	const other = await newPlainChat<Chat>(alex, wsId);
	const row = (await engine.byId(chat.id))!;
	await engine.send(row, { id: alex.id, name: "Alex K" } as never, { text: "@@say Headless now.", fromChat: await engine.describe((await engine.byId(other.id))!) });
	await until(async () => turns().length > before, 20_000, "the headless turn");
	await until(async () => {
		const c = await chatOf(alex, chat.id);
		return c.status === "idle" && c.queue.length === 0 && c.messages.some((m) => m.role === "agent" && m.text === "Headless now.");
	}, 20_000, "its answer");
	const state = await chatOf(alex, chat.id);
	expect(state.messages.some((m) => m.role === "system" && m.text.startsWith("Terminal session ended"))).toBe(true);
	expect(runner.test.runner.ptys.get(`agent-${chat.id}`)).toBeUndefined();
	expect(turns().at(-1)!.params.chatId).toBe(chat.id);
}, 60_000);

test("while the session's CLI answers, its steps show in the chat's live turn as they happen, not only once it is done", async () => {
	const chat = await newPlainChat<Chat>(alex, wsId);
	await say(alex, chat.id, "@@run echo one\n@@hold 4000\n@@say Done.");
	let live: Chat["live"] = null;
	await until(async () => {
		live = (await chatOf(alex, chat.id)).live;
		return !!live?.terminal?.busy && live.activity.length > 0;
	}, 15_000, "the step while the agent works");
	expect(live!.activity[0]).toMatchObject({ kind: "run", done: false });
	const state = await answered(alex, chat.id);
	expect(lastOf(state, "agent")!.text).toBe("Done.");
	expect(lastOf(state, "agent")!.activity.map((a) => a.done)).toEqual([true]);
}, 60_000);

test("a prompt the transcript records is matched with the one typed in, whitespace aside and a long one by its start", () => {
	expect(sameTyped("hello world", "hello world")).toBe(true);
	expect(sameTyped("hello world", "hello")).toBe(false);
	const long = "x".repeat(400);
	expect(sameTyped(long, `${long.slice(0, 350)} [cut]`)).toBe(true);
	expect(sameTyped(long, "x".repeat(299))).toBe(false);
});

test("a terminal turn carries its agent's and its rule's instructions, on the first message and on a later one", async () => {
	const db = stack.api.deps.db;
	const [agent] = await db.insert(workspaceAgent).values({ workspaceId: wsId, provider: "fake", name: "Scripted", instructions: "Name the file you changed.", position: 90 }).returning();
	const [rule] = await db.insert(crewRule).values({ workspaceId: wsId, name: "Terminal work", instructions: "Run the tests first.", agentIds: [agent!.id], position: 90 }).returning();
	const from = opened.length;
	const writtenBefore = written.length;
	const chat = await newPlainChat<Chat>(alex, wsId);
	const send = (text: string) => alex.request(`/v1/chats/${chat.id}/messages`, { json: { text, agentId: agent!.id, ruleId: rule!.id } });
	expect((await send("@@say Alpha.")).status).toBe(200);
	await answered(alex, chat.id);
	expect((await send("@@say Beta.")).status).toBe(200);
	await answered(alex, chat.id);
	expect(opened.slice(from).filter((o) => o.method === "agent.turn")).toHaveLength(0);
	const typed = written.slice(writtenBefore).join("");
	const first = typed.slice(0, typed.indexOf("@@say Alpha."));
	const second = typed.slice(typed.indexOf("@@say Alpha."), typed.indexOf("@@say Beta."));
	for (const prompt of [first, second]) {
		expect(prompt).toContain("Name the file you changed.");
		expect(prompt).toContain("Run the tests first.");
		expect(prompt).toContain("You are Scripted");
	}
});
