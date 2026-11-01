/** D2: every chat with no place of its own becomes a project, once, and the chats beside something stay where they are. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { canvasSheet, chat, chatMessage, container, runner, workspace } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { convertOldChats } from "./chat-conversion.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
const calls: string[] = [];

const say = async (chatId: string, text: string) => {
	const [row] = await t.deps.db.select({ seq: chat.nextSeq }).from(chat).where(eq(chat.id, chatId));
	await t.deps.db.insert(chatMessage).values({ chatId, seq: row!.seq, role: "user", userId: alex.id, text });
	await t.deps.db.update(chat).set({ nextSeq: row!.seq + 1 }).where(eq(chat.id, chatId));
};
const oldChat = async (values: Partial<typeof chat.$inferInsert> = {}) => (await t.deps.db.insert(chat).values({ workspaceId: wsId, userId: alex.id, ...values }).returning())[0]!;
const read = async (id: string) => (await t.deps.db.select().from(chat).where(eq(chat.id, id)))[0]!;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.41.0" }).returning();
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	t.deps.links.isOnline = () => true;
	t.deps.links.version = () => "0.41.0";
	t.deps.links.call = (async (_id: string, method: string) => {
		calls.push(method);
		return {};
	}) as never;
}, 60_000);
afterAll(() => t.close());

describe("convertOldChats", () => {
	test("a workspace chat and an investigation become projects with no directory, an empty one closes, a closed one is a closed project", async () => {
		const plain = await oldChat({ cliSession: { provider: "claude", accountId: null, sessionId: "old" } as never });
		await say(plain.id, "Why do thumbnails take so long to generate on upload?");
		await say(plain.id, "And can it be faster?");
		const closed = await oldChat({ closedAt: new Date("2026-01-02") });
		await say(closed.id, "An old question");
		const empty = await oldChat();
		const [sheet] = await t.deps.db.insert(canvasSheet).values({ workspaceId: wsId, name: "Why slow?", kind: "investigation" }).returning();
		const investigation = await oldChat({ sheetId: sheet!.id, blockTitle: "Why slow?" });
		await say(investigation.id, "Look into it");

		const first = await convertOldChats(t.deps);
		expect(first).toEqual({ converted: 3, closed: 1 });
		expect(calls).toEqual([]);

		const moved = await read(plain.id);
		expect(moved.cliSession).toBeNull();
		const [project] = await t.deps.db.select().from(container).where(eq(container.id, moved.containerId!));
		expect(project).toMatchObject({ flow: "direct", status: "draft", unstarted: true, createdBy: alex.id, closedAt: null });
		expect(project!.title).toContain("thumbnails");
		expect(project!.convertedAt).toBeInstanceOf(Date);
		// The history is the chat's, whole.
		expect((await t.deps.db.select().from(chatMessage).where(eq(chatMessage.chatId, plain.id))).length).toBe(2);
		// Its next session is told what the old one had seen.
		expect(Object.values(moved.cliSessions ?? {})[0]?.seq).toBe(moved.nextSeq - 1);

		const [wasClosed] = await t.deps.db.select().from(container).where(eq(container.id, (await read(closed.id)).containerId!));
		expect(wasClosed!.closedAt).toBeInstanceOf(Date);

		expect((await read(empty.id))).toMatchObject({ containerId: null });
		expect((await read(empty.id)).closedAt).toBeInstanceOf(Date);

		const inv = await read(investigation.id);
		expect(inv.sheetId).toBeNull();
		const [fromInv] = await t.deps.db.select().from(container).where(eq(container.id, inv.containerId!));
		expect(fromInv).toMatchObject({ title: "Why slow?", sourceSheetId: sheet!.id });
	});

	test("running it twice changes nothing", async () => {
		const before = await t.deps.db.select().from(container).where(eq(container.workspaceId, wsId));
		const chatsBefore = await t.deps.db.select().from(chat).where(eq(chat.workspaceId, wsId));
		expect(await convertOldChats(t.deps)).toEqual({ converted: 0, closed: 0 });
		expect(await t.deps.db.select().from(container).where(eq(container.workspaceId, wsId))).toEqual(before);
		expect(await t.deps.db.select().from(chat).where(eq(chat.workspaceId, wsId))).toEqual(chatsBefore);
	});

	test("chats beside a doc, a canvas or a block are untouched", async () => {
		const [canvas] = await t.deps.db.insert(canvasSheet).values({ workspaceId: wsId, name: "Board", kind: "canvas" }).returning();
		const doc = await oldChat({ docId: "doc_1" });
		const onCanvas = await oldChat({ sheetId: canvas!.id, scope: "canvas" });
		const onBlock = await oldChat({ blockId: "blk_1", sheetId: canvas!.id });
		for (const row of [doc, onCanvas, onBlock]) await say(row.id, "Hello");
		const [kept] = await Promise.all([t.deps.db.insert(chat).values({ workspaceId: wsId, userId: alex.id, docId: "doc_2", scope: "doc", sheetId: canvas!.id }).returning()]);
		await say(kept[0]!.id, "In a kept doc");
		expect(await convertOldChats(t.deps)).toEqual({ converted: 0, closed: 0 });
		for (const row of [doc, onCanvas, onBlock, kept[0]!]) {
			const now = await read(row.id);
			expect(now.containerId).toBeNull();
			expect(now.closedAt).toBeNull();
		}
	});

	test("nothing can make a workspace chat: the route, the engine and `yard chat message workspace` refuse", async () => {
		expect((await alex.get(`/v1/workspaces/${wsId}/chat`)).status).toBe(410);
		expect((await alex.post(`/v1/workspaces/${wsId}/chats`)).status).toBe(410);
		await expect(t.deps.chats.ensure(wsId, null, alex.id)).rejects.toMatchObject({ code: "workspace_chat_removed" });
	});

	test("the next message makes the directory and moves it out of Earlier", async () => {
		const row = await oldChat();
		await say(row.id, "Carry on");
		await convertOldChats(t.deps);
		const moved = await read(row.id);
		const [before] = await t.deps.db.select().from(container).where(eq(container.id, moved.containerId!));
		calls.length = 0;
		await t.deps.containers.begin(before!, { id: alex.id, name: "Alex", email: "alex@example.com" });
		for (let i = 0; i < 200 && !calls.includes("container.create"); i++) await Bun.sleep(5);
		expect(calls).toContain("container.create");
		const [after] = await t.deps.db.select().from(container).where(eq(container.id, moved.containerId!));
		expect(after).toMatchObject({ convertedAt: null, unstarted: false, status: "ready" });
	});
});
