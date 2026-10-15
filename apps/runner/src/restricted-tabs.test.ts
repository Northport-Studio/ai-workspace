import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Chat } from "@yard/shared/contract";
import { HubSocket, type HubEvent } from "@yard/shared/realtime";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

/*
 * A restricted tab (or board) holds for everything on it, not only its document: its chats (read, list, send, the
 * live channel) and its files under `sheets/<id>/`. Hannah edits the workspace but is not on the tab's list.
 */
let stack: TestStack;
let alex: Person;
let hannah: Person;
let wsId: string;
let secret: { id: string; docId: string };
let blockChat: string;
const sockets: HubSocket[] = [];

const hub = (who: Person) => {
	const socket = new HubSocket({ url: `${stack.url.replace("http", "ws")}/ws`, headers: { cookie: who.cookie, origin: ORIGIN }, backoffMinMs: 50, pingEveryMs: 60_000 });
	socket.start();
	sockets.push(socket);
	return socket;
};

/** Subscribes and says how it went: `ok`, or the refusal's code. */
const subscribe = (socket: HubSocket, channel: string, events: HubEvent[] = []) =>
	new Promise<string>((resolve) => socket.subscribe(channel, (event) => events.push(event), { onReady: () => resolve("ok"), onError: (code) => resolve(code) }));

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	const runner = await stack.startRunner(alex, orgId, "northport-01");
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "editor" } });

	secret = await alex.json(`/v1/workspaces/${wsId}/sheets`, { json: { name: "Secret" } });
	await alex.json(`/v1/sheets/${secret.id}/access`, { method: "PUT", json: { access: "restricted" } });
	blockChat = (await alex.json<Chat>(`/v1/workspaces/${wsId}/block-chats`, { json: { blockId: "stat1", sheetId: secret.id, title: "Revenue" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=${encodeURIComponent(`sheets/${secret.id}/canvas/plan.md`)}`, { method: "PUT", json: { content: "# Layoffs\n" } });
});
afterAll(async () => {
	for (const s of sockets) s.stop();
	await stack.stop();
});

describe("a restricted tab's chats", () => {
	test("are not found by someone who may not open the tab: read, send, list", async () => {
		expect((await alex.request(`/v1/chats/${blockChat}`)).status).toBe(200);
		expect((await hannah.request(`/v1/chats/${blockChat}`)).status).toBe(404);
		expect((await hannah.request(`/v1/chats/${blockChat}/messages`, { json: { text: "hello" } })).status).toBe(404);
		const listed = await hannah.json<{ chats: { chatId: string }[] }>(`/v1/workspaces/${wsId}/block-chats`);
		expect(listed.chats.map((c) => c.chatId)).not.toContain(blockChat);
	});

	test("a chat of a restricted board is not found, nor listed, for someone not on its list", async () => {
		const { board } = await alex.json<{ board: { id: string } }>(`/v1/workspaces/${wsId}/boards`, { json: { name: "Board", tab: "Tab" } });
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chats`, { json: { boardId: board.id, title: "Board chat" } });
		await alex.json(`/v1/chats/${chat.id}/messages`, { json: { text: "@@say ok" } });
		// Boards are no longer restricted from the app; one restricted before that still holds.
		const { canvasBoard } = await import("../../api/src/db/schema/index.ts");
		const { eq } = await import("../../api/node_modules/drizzle-orm/index.js");
		await stack.api.deps.db.update(canvasBoard).set({ access: "restricted" }).where(eq(canvasBoard.id, board.id));
		expect((await hannah.request(`/v1/chats/${chat.id}`)).status).toBe(404);
		const listed = await hannah.json<{ chats: { id: string }[] }>(`/v1/workspaces/${wsId}/chats`);
		expect(listed.chats.map((c) => c.id)).not.toContain(chat.id);
		expect((await alex.json<{ chats: { id: string }[] }>(`/v1/workspaces/${wsId}/chats`)).chats.map((c) => c.id)).toContain(chat.id);
	});

	test("its live channel is refused to her, and the workspace channel carries none of its text", async () => {
		const hers = hub(hannah);
		const mine = hub(alex);
		const onWorkspace: HubEvent[] = [];
		const onChat: HubEvent[] = [];
		expect(await subscribe(hers, `chat:${blockChat}`)).toBe("forbidden");
		expect(await subscribe(hers, `ws:${wsId}`, onWorkspace)).toBe("ok");
		expect(await subscribe(mine, `chat:${blockChat}`, onChat)).toBe("ok");

		await alex.json(`/v1/chats/${blockChat}/messages`, { json: { text: "Quarterly layoffs plan\n@@say Cutting the design team" } });
		await until(() => onChat.some((e) => e.name === "chat.message" && JSON.stringify(e.payload).includes("Cutting the design team")), 30_000, "the reply on the chat's channel");
		await Bun.sleep(300);
		// The workspace heard that the chat changed, never what was said.
		expect(onWorkspace.some((e) => e.name === "chat.message" || e.name === "chat.status")).toBe(true);
		const heard = JSON.stringify(onWorkspace);
		expect(heard).not.toContain("layoffs");
		expect(heard).not.toContain("Cutting the design team");
		expect(heard).not.toContain("Revenue");
		expect(onWorkspace.some((e) => e.name === "chat.delta" || e.name === "chat.queue")).toBe(false);
	});
});

describe("a restricted tab's files", () => {
	const q = (path: string) => `scope=workspace&path=${encodeURIComponent(path)}`;

	test("are not found by someone who may not open the tab, however the path is written", async () => {
		const path = `sheets/${secret.id}/canvas/plan.md`;
		expect((await alex.json<{ content: string }>(`/v1/workspaces/${wsId}/fs/file?${q(path)}`)).content).toBe("# Layoffs\n");
		for (const p of [path, `./${path}`, `canvas/../${path}`]) expect((await hannah.request(`/v1/workspaces/${wsId}/fs/file?${q(p)}`)).status).toBe(404);
		expect((await hannah.request(`/v1/workspaces/${wsId}/fs/file?${q(path)}`, { method: "PUT", json: { content: "mine" } })).status).toBe(404);
		expect((await hannah.request(`/v1/workspaces/${wsId}/file?path=${encodeURIComponent(path)}`)).status).toBe(404);
		expect((await hannah.request(`/v1/workspaces/${wsId}/fs/remove?scope=workspace`, { json: { paths: [path] } })).status).toBe(404);
		expect((await hannah.request(`/v1/workspaces/${wsId}/fs/transfer`, { json: { from: { scope: "workspace", path }, to: { scope: "workspace" }, dir: "uploads", move: false } })).status).toBe(404);
		expect((await alex.json<{ content: string }>(`/v1/workspaces/${wsId}/fs/file?${q(path)}`)).content).toBe("# Layoffs\n");
	});

	test("are left out of her listings and searches", async () => {
		const listed = await hannah.json<{ files: string[] }>(`/v1/workspaces/${wsId}/fs/files?scope=workspace`);
		expect(listed.files.some((f) => f.startsWith(`sheets/${secret.id}/`))).toBe(false);
		expect((await alex.json<{ files: string[] }>(`/v1/workspaces/${wsId}/fs/files?scope=workspace`)).files).toContain(`sheets/${secret.id}/canvas/plan.md`);
		const found = await hannah.json<{ matches: { path: string }[] }>(`/v1/workspaces/${wsId}/fs/grep?scope=workspace&q=Layoffs`);
		expect(found.matches).toEqual([]);
	});
});
