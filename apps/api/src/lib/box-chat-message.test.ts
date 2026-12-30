/**
 * `yard chat list` and `yard chat message` (`box.call` ops `chat.list` and `chat.message`): a chat's agent hands work
 * to another chat of the workspace, which shows it as coming from the sending chat. Old rows read their scope from
 * their columns (`chatScopeOf`).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BoxCliOp } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import { chat, chatMessage, chatQueue } from "../db/schema/index.ts";
import { caps, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli } from "./box-cli.ts";
import { chatScopeOf } from "./chat/engine.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let runnerId: string;
let cli: BoxCli;

type Answer = { ok: true; data: Record<string, unknown> } | { ok: false; code: string; error: string };
function call(turn: string, request: Record<string, unknown>, who: TestUser = alex): Promise<Answer> {
	const session = t.deps.boxSessions.issue({ userId: who.id, workspaceId: wsId, container: null, kind: "turn", ref: turn, ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const run = (cli as any).run.bind(cli);
	return run(runnerId, { workspaceId: wsId, container: null, session, request: BoxCliOp.parse(request) }).then(
		(data: Record<string, unknown>) => ({ ok: true, data }),
		(err: { code: string; message: string }) => ({ ok: false, code: err.code, error: err.message }),
	);
}

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Lee");
	runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { runnerId });
	t.deps.links.capabilities = () => caps;
	cli = new BoxCli(t.deps);
});
afterAll(() => t.close());

describe("chat scope", () => {
	test("old rows read their scope from their columns", () => {
		const row = { blockId: null, sheetId: null, containerId: null, scope: null, docId: null };
		expect(chatScopeOf(row)).toEqual({ scope: "workspace", id: null });
		expect(chatScopeOf({ ...row, containerId: "ctr_1" })).toEqual({ scope: "project", id: "ctr_1" });
		expect(chatScopeOf({ ...row, blockId: "blk_1", sheetId: "sht_1" })).toEqual({ scope: "prototype", id: "blk_1" });
		expect(chatScopeOf({ ...row, sheetId: "sht_1" })).toEqual({ scope: "investigation", id: "sht_1" });
		expect(chatScopeOf({ ...row, sheetId: "sht_1", scope: "canvas" })).toEqual({ scope: "canvas", id: "sht_1" });
		expect(chatScopeOf({ ...row, docId: "doc_1" })).toEqual({ scope: "doc", id: "doc_1" });
	});
});

describe("yard chat message", () => {
	test("a doc gets a chat of its own, marked as coming from the sender", async () => {
		const sent = await call("turn-1", { op: "chat.message", to: "doc:doc_cutroom", text: "Tidy the Takes section.", wake: false });
		expect(sent).toMatchObject({ ok: true, data: { delivered: "posted" } });
		const [row] = await t.deps.db.select().from(chat).where(and(eq(chat.workspaceId, wsId), eq(chat.docId, "doc_cutroom")));
		expect(row).toMatchObject({ userId: alex.id, containerId: null, blockId: null });
		const [message] = await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, row!.id));
		expect(message).toMatchObject({ role: "user", text: "Tidy the Takes section.", meta: { fromChat: { title: "a terminal" } } });
	});

	test("a message to a woken chat is queued, marked with the chat it came from", async () => {
		const [docChat] = await t.deps.db.select().from(chat).where(and(eq(chat.workspaceId, wsId), eq(chat.docId, "doc_cutroom")));
		const answer = await call("turn-2", { op: "chat.message", to: docChat!.id, text: "Please split the section." });
		expect(answer).toMatchObject({ ok: true });
		const queued = await t.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, docChat!.id));
		expect(queued).toEqual([expect.objectContaining({ text: "Please split the section.", fromChat: expect.objectContaining({ scope: "project" }) })]);
	});

	test("another person's own chat, an unknown chat and the removed canvas target are refused", async () => {
		const [docChat] = await t.deps.db.select().from(chat).where(and(eq(chat.workspaceId, wsId), eq(chat.docId, "doc_cutroom")));
		expect(await call("turn-3", { op: "chat.message", to: docChat!.id, text: "Hi" }, hannah)).toMatchObject({ ok: false });
		expect(await call("turn-3", { op: "chat.message", to: "cht_nope", text: "Hi" })).toMatchObject({ ok: false, code: "chat_not_found" });
		expect(await call("turn-3", { op: "chat.message", to: "canvas:sht_nope", text: "Hi" })).toMatchObject({ ok: false, code: "chat_not_found" });
	});
});
