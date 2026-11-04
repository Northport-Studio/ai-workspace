import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addDoc, docIds } from "@yard/shared/canvas";
import type { Chat } from "@yard/shared/contract";
import { HubSocket, type HubEvent } from "@yard/shared/realtime";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

/* Restrictions went: everything on a sheet (its chats, its files, a document of docs) is open to every member of the workspace. What a workspace's channel carries of a chat's text does not change. */
let stack: TestStack;
let alex: Person;
let hannah: Person;
let wsId: string;
let sheet: { id: string; docId: string };
let blockChat: string;
let runnerId: string;
const sockets: HubSocket[] = [];

const hub = (who: Person) => {
	const socket = new HubSocket({ url: `${stack.url.replace("http", "ws")}/ws`, headers: { cookie: who.cookie, origin: ORIGIN }, backoffMinMs: 50, pingEveryMs: 60_000 });
	socket.start();
	sockets.push(socket);
	return socket;
};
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
	runnerId = runner.runnerId;
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "editor" } });
	sheet = await alex.json(`/v1/workspaces/${wsId}/sheets`, { json: { name: "Plans" } });
	blockChat = (await alex.json<Chat>(`/v1/workspaces/${wsId}/block-chats`, { json: { blockId: "stat1", sheetId: sheet.id, title: "Revenue" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=${encodeURIComponent(`sheets/${sheet.id}/canvas/plan.md`)}`, { method: "PUT", json: { content: "# Plan\n" } });
});
afterAll(async () => {
	for (const s of sockets) s.stop();
	await stack.stop();
});

describe("nothing is restricted within a workspace", () => {
	test("every member reads a sheet's chats and files", async () => {
		expect((await hannah.request(`/v1/chats/${blockChat}`)).status).toBe(200);
		expect((await hannah.json<{ chats: { chatId: string }[] }>(`/v1/workspaces/${wsId}/block-chats`)).chats.map((c) => c.chatId)).toContain(blockChat);
		const path = `sheets/${sheet.id}/canvas/plan.md`;
		expect((await hannah.json<{ content: string }>(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`)).content).toBe("# Plan\n");
		expect((await hannah.json<{ files: string[] }>(`/v1/workspaces/${wsId}/fs/files?scope=workspace`)).files).toContain(path);
	});

	test("a document of docs kept apart joins the workspace's on the next read, its doc whole", async () => {
		const { canvasSheet } = await import("../../api/src/db/schema/index.ts");
		const [store] = await stack.api.deps.db.insert(canvasSheet).values({ workspaceId: wsId, name: "Hiring", kind: "tab", createdBy: alex.id }).returning();
		const docId = await stack.api.deps.rooms.edit(docIds.sheet(wsId, store!.id), runnerId, (doc) => addDoc(doc, { title: "Candidates" }).id);
		await alex.json(`/v1/workspaces/${wsId}/sheets`);
		const library = await hannah.json<{ docs: { id: string; sheetId: string | null }[] }>(`/v1/workspaces/${wsId}/library`);
		expect(library.docs.find((d) => d.id === docId)).toMatchObject({ sheetId: null });
	});

	test("a person outside the workspace still finds nothing", async () => {
		const eve = await stack.signUp("eve@elsewhere.dev", "Eve");
		expect((await eve.request(`/v1/chats/${blockChat}`)).status).toBe(404);
		expect((await eve.request(`/v1/workspaces/${wsId}/sheets`)).status).toBe(404);
	});

	test("the workspace channel carries none of a chat's text", async () => {
		const mine = hub(alex);
		const onWorkspace: HubEvent[] = [];
		const onChat: HubEvent[] = [];
		expect(await subscribe(hub(hannah), `ws:${wsId}`, onWorkspace)).toBe("ok");
		expect(await subscribe(mine, `chat:${blockChat}`, onChat)).toBe("ok");
		const account = await alex.json<{ id: string }>("/v1/agent-accounts", { json: { provider: "fake" } });
		await alex.json(`/v1/agent-accounts/${account.id}/login`, { json: {} });
		await until(async () => (await alex.json<{ phase: string }>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
		await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
		await until(async () => (await alex.json<{ accounts: { status: string }[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "signed in");
		await alex.json(`/v1/chats/${blockChat}/messages`, { json: { text: "Quarterly plan\n@@say Cutting the design team" } });
		await until(() => onChat.some((e) => e.name === "chat.message" && JSON.stringify(e.payload).includes("Cutting the design team")), 30_000, "the reply");
		await Bun.sleep(300);
		const heard = JSON.stringify(onWorkspace);
		expect(heard).not.toContain("Cutting the design team");
		expect(onWorkspace.some((e) => e.name === "chat.delta" || e.name === "chat.queue")).toBe(false);
	}, 60_000);
});
