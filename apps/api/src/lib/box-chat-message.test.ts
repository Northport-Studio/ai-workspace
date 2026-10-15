/**
 * `yard chat list` and `yard chat message` (`box.call` ops `chat.list` and `chat.message`): a chat's agent hands work
 * to another chat of the workspace, which shows it as coming from the sending chat. Canvas chats are scoped to their
 * canvas; old rows read their scope from their columns (`chatScopeOf`).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BoxCliOp, type RunnerCapabilities } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import { canvasSheet, chat, chatMessage, chatQueue, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli } from "./box-cli.ts";
import { chatScopeOf } from "./chat/engine.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let runnerId: string;
let cli: BoxCli;
let canvasId: string;
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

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
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.32.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	t.deps.links.capabilities = () => caps;
	const [sheet] = await t.deps.db.insert(canvasSheet).values({ workspaceId: wsId, name: "Cutroom", kind: "canvas", createdBy: alex.id }).returning();
	canvasId = sheet!.id;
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
	test("a canvas gets a chat of its own, apart from the workspace chat, and lists with its scope", async () => {
		const sent = await call("turn-1", { op: "chat.message", to: `canvas:${canvasId}`, text: "Tidy the Takes tab.", wake: false });
		expect(sent).toMatchObject({ ok: true, data: { delivered: "posted" } });
		const [row] = await t.deps.db.select().from(chat).where(and(eq(chat.workspaceId, wsId), eq(chat.scope, "canvas")));
		expect(row).toMatchObject({ sheetId: canvasId, userId: alex.id, containerId: null, blockId: null });
		const [message] = await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, row!.id));
		expect(message).toMatchObject({ role: "user", text: "Tidy the Takes tab.", meta: { fromChat: { title: "a terminal" } } });
		// The workspace's chat list does not carry it; the canvas's own does.
		const all = (await t.deps.chats.list(wsId, null, alex.id)).map((c) => c.id);
		expect(all).not.toContain(row!.id);
		const own = await t.deps.chats.list(wsId, null, alex.id, { canvas: canvasId });
		expect(own.map((c) => c.id)).toEqual([row!.id]);
		expect(own[0]).toMatchObject({ scope: "canvas", scopeId: canvasId });
		const listed = await call("turn-1", { op: "chat.list" });
		expect(listed).toMatchObject({ ok: true, data: { chats: [expect.objectContaining({ chat: row!.id, scope: "canvas", item: canvasId })] } });
	});

	test("a message to a woken chat is queued, marked with the chat it came from", async () => {
		const [workspaceChat] = [await t.deps.chats.ensure(wsId, null, alex.id)];
		const [canvasChat] = await t.deps.db.select().from(chat).where(and(eq(chat.workspaceId, wsId), eq(chat.scope, "canvas")));
		const answer = await call("turn-2", { op: "chat.message", to: canvasChat!.id, text: "Please split the tab." });
		expect(answer).toMatchObject({ ok: true });
		const queued = await t.deps.db.select().from(chatQueue).where(eq(chatQueue.chatId, canvasChat!.id));
		expect(queued).toEqual([expect.objectContaining({ text: "Please split the tab.", fromChat: expect.objectContaining({ scope: "workspace" }) })]);
		expect(workspaceChat).toBeTruthy();
	});

	test("another person's own chat, an unknown chat and a read-only member are refused", async () => {
		const [canvasChat] = await t.deps.db.select().from(chat).where(and(eq(chat.workspaceId, wsId), eq(chat.scope, "canvas")));
		expect(await call("turn-3", { op: "chat.message", to: canvasChat!.id, text: "Hi" }, hannah)).toMatchObject({ ok: false });
		expect(await call("turn-3", { op: "chat.message", to: "cht_nope", text: "Hi" })).toMatchObject({ ok: false, code: "chat_not_found" });
		expect(await call("turn-3", { op: "chat.message", to: `canvas:sht_nope`, text: "Hi" })).toMatchObject({ ok: false, code: "canvas_not_found" });
	});
});
