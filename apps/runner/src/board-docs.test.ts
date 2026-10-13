/**
 * A board's docs end to end: moving a board's tabs into docs through the API, naming a doc with a one-shot turn of the
 * caller's (scripted) agent, chats kept per doc, what a turn filed coming back on its reply, and the composer's
 * attachments going to the board's Uploads.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addBlock, docIds, readDocs } from "@yard/shared/canvas";
import type { AgentAccount, AgentLoginState, Chat, ChatSummary } from "@yard/shared/contract";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let wsId: string;
let runnerId: string;
let firstBoard: string;
let docId: string;

const rooms = () => stack.api.deps.rooms;
const board = () => docIds.workspace(wsId);

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const runner = await stack.startRunner(alex, orgId);
	runnerId = runner.runnerId;
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Research", runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in URL");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "signed in");
	firstBoard = (await alex.json<{ boards: { id: string; first: boolean }[] }>(`/v1/workspaces/${wsId}/sheets`)).boards.find((b) => b.first)!.id;
}, 90_000);
afterAll(() => stack.stop());

describe("board docs", () => {
	test("a board's tabs become docs once: the first tab named as people see it, the others by their names", async () => {
		await rooms().edit(board(), runnerId, (doc) => addBlock(doc, { type: "note", x: 0, y: 0, title: "Editors" }));
		await alex.json(`/v1/workspaces/${wsId}/sheets`, { json: { name: "Findings", boardId: firstBoard } });
		const moved = await alex.json<{ made: number }>(`/v1/workspaces/${wsId}/boards/${firstBoard}/migrate-docs`, { method: "POST" });
		expect(moved.made).toBe(2);
		expect((await alex.json<{ made: number }>(`/v1/workspaces/${wsId}/boards/${firstBoard}/migrate-docs`, { method: "POST" })).made).toBe(0);
		await until(() => rooms().read(board(), runnerId, (doc) => readDocs(doc).length === 2), 10_000, "the docs to reach the API's copy of the board");
		const docs = await rooms().read(board(), runnerId, (doc) => readDocs(doc));
		expect(docs.map((d) => d.title)).toEqual(["Main", "Findings"]);
		docId = docs[0]!.id;
		// A board of no workspace of the caller's is not there.
		const res = await alex.request(`/v1/workspaces/${wsId}/boards/brd_nope/migrate-docs`, { method: "POST" });
		expect(res.status).toBe(404);
	}, 60_000);

	test("name suggestions come from a one-shot turn of the caller's agent, cleaned up; a failed one is a 502", async () => {
		const named = await alex.json<{ suggestions: string[] }>(`/v1/workspaces/${wsId}/docs/name-suggestions`, { json: { text: "We compare editors. @@names 1. Editors compared | “Picking an editor” | Editors compared | Editor research" } });
		expect(named.suggestions).toEqual(["Editors compared", "Picking an editor", "Editor research"]);
		const failed = await alex.request(`/v1/workspaces/${wsId}/docs/name-suggestions`, { json: { text: "@@namesfail" } });
		expect(failed.status).toBe(502);
		expect(((await failed.json()) as { code: string }).code).toBe("agent_failed");
		expect((await alex.request(`/v1/workspaces/${wsId}/docs/name-suggestions`, { json: { text: "x".repeat(2001) } })).status).toBe(400);
	}, 60_000);

	test("a chat started from a doc is stored with it and listed per doc; what its turn filed comes back on the reply", async () => {
		const made = await alex.json<Chat>(`/v1/workspaces/${wsId}/chats`, { json: { boardId: firstBoard, docId, title: "Compare editors" } });
		expect(made).toMatchObject({ boardId: firstBoard, docId });
		const ofDoc = await alex.json<{ chats: ChatSummary[] }>(`/v1/workspaces/${wsId}/chats?board=${firstBoard}&doc=${docId}`);
		expect(ofDoc.chats.map((c) => [c.id, c.title])).toEqual([[made.id, "Compare editors"]]);
		expect((await alex.json<{ chats: ChatSummary[] }>(`/v1/workspaces/${wsId}/chats?board=${firstBoard}&doc=none`)).chats.some((c) => c.id === made.id)).toBe(false);
		expect((await alex.request(`/v1/workspaces/${wsId}/chats?board=brd_nope`)).status).toBe(404);

		// The agent writes a file and files it, as `yard-canvas file` does, waiting for the runner's answer.
		const text = [
			"@@write research/editors.md",
			"# Editors",
			"@@end",
			"@@write .yard/run/canvas/filed1.json",
			'{"op":"file","target":"research/editors.md","folder":"Research/editors"}',
			"@@end",
			"@@run until [ -f .yard/run/canvas/filed1.result.json ]; do sleep 0.2; done",
			"@@say Filed it.",
		].join("\n");
		await alex.json(`/v1/chats/${made.id}/messages`, { json: { text, boardId: firstBoard, docId, contextDocs: [{ docId, whole: true }], prototypePrefs: { look: "wireframe" } } });
		await until(async () => (await alex.json<Chat>(`/v1/chats/${made.id}`)).messages.some((m) => m.role === "agent"), 60_000, "the reply");
		const reply = (await alex.json<Chat>(`/v1/chats/${made.id}`)).messages.find((m) => m.role === "agent")!;
		expect(reply.error).toBeNull();
		expect(reply.filed).toEqual({ kind: "filed", items: [{ blockId: expect.any(String), title: "editors.md", folder: "Research/editors" }], docId });
		// The doc given as context is a chip of the message.
		const sent = (await alex.json<Chat>(`/v1/chats/${made.id}`)).messages.find((m) => m.role === "user")!;
		expect(sent.context.some((c) => c.id === docId && c.type === "doc")).toBe(true);
	}, 90_000);

	test("a plain chat takes the doc its first message was written in", async () => {
		const plain = await alex.json<Chat>(`/v1/workspaces/${wsId}/chats`, { method: "POST" });
		expect(plain.docId).toBeNull();
		expect(plain.boardId).toBe(firstBoard);
		await alex.json(`/v1/chats/${plain.id}/messages`, { json: { text: "@@say ok", boardId: firstBoard, docId } });
		await until(async () => (await alex.json<Chat>(`/v1/chats/${plain.id}`)).docId === docId, 20_000, "the chat to take the doc");
	}, 60_000);

	test("a composer's attachment can go to the board's Uploads; the API relays up to 50 MB", async () => {
		const ticket = (body: Record<string, unknown>) => alex.request(`/v1/workspaces/${wsId}/uploads`, { json: { name: "chart.png", size: 10, ...body } });
		const toUploads = (await (await ticket({ purpose: "attachments", place: "uploads" })).json()) as { path: string; mode: string };
		expect(toUploads.path).toMatch(/^uploads\/[0-9a-z]{8}-chart\.png$/);
		expect(toUploads.mode).toBe("relay");
		expect(((await (await ticket({ purpose: "attachments" })).json()) as { path: string }).path).toMatch(/^\.yard\/attachments\//);
		expect((await ticket({ size: 49 * 1024 * 1024 })).status).toBe(200);
		const big = await ticket({ size: 51 * 1024 * 1024 });
		expect(big.status).toBe(413);
		expect(((await big.json()) as { code: string }).code).toBe("too_large");
	}, 30_000);
});
