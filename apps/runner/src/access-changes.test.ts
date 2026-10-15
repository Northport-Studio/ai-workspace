import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Chat } from "@yard/shared/contract";
import { DocProvider, HubSocket } from "@yard/shared/realtime";
import * as Y from "yjs";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

/*
 * Access is checked at subscribe, and again whenever it changes: a member removed, a role or a tab's list changed,
 * sessions ended. What no longer holds ends within a second: hub subscriptions, doc rooms, terminals.
 */
let stack: TestStack;
let alex: Person;
let hannah: Person;
let sam: Person;
let orgId: string;
let wsId: string;
let secret: { id: string; docId: string };
let chatId: string;
const sockets: HubSocket[] = [];

const hub = (who: Person) => {
	const socket = new HubSocket({ url: `${stack.url.replace("http", "ws")}/ws`, headers: { cookie: who.cookie, origin: ORIGIN }, backoffMinMs: 50, pingEveryMs: 60_000 });
	socket.start();
	sockets.push(socket);
	return socket;
};

/** A subscription that remembers whether it was ended (`forbidden`) after it was granted. */
function follow(socket: HubSocket, channel: string) {
	const state = { ready: false, refused: "" };
	socket.subscribe(channel, () => {}, { onReady: () => (state.ready = true), onError: (code) => (state.refused = code) });
	return state;
}

async function join(who: Person) {
	const s = { ws: hub(who) };
	const subs = { ws: follow(s.ws, `ws:${wsId}`), org: follow(s.ws, `org:${orgId}`), chat: follow(s.ws, `chat:${chatId}`) };
	const doc = new DocProvider(s.ws, secret.docId, new Y.Doc());
	await until(() => subs.ws.ready && subs.org.ready && subs.chat.ready, 8000, "subscribed");
	await doc.whenSynced(8000);
	return { ...subs, doc };
}

beforeAll(async () => {
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	sam = await stack.signUp("sam@northport.dev", "Sam Ito");
	for (const who of [hannah, sam]) {
		const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
		await who.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	}
	const runner = await stack.startRunner(alex, orgId, "northport-01");
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	for (const who of [hannah, sam]) await alex.json(`/v1/workspaces/${wsId}/share/members/${who.id}`, { method: "PUT", json: { role: "editor" } });
	// A restricted tab with both of them on its list, and a chat on it.
	secret = await alex.json(`/v1/workspaces/${wsId}/sheets`, { json: { name: "Secret" } });
	await alex.json(`/v1/sheets/${secret.id}/access`, { method: "PUT", json: { access: "restricted" } });
	for (const who of [hannah, sam]) await alex.json(`/v1/sheets/${secret.id}/members/${who.id}`, { method: "PUT", json: { role: "editor" } });
	chatId = (await alex.json<Chat>(`/v1/workspaces/${wsId}/block-chats`, { json: { blockId: "stat1", sheetId: secret.id, title: "Revenue" } })).id;
});
afterAll(async () => {
	for (const s of sockets) s.stop();
	await stack.stop();
});

describe("losing access", () => {
	test("taken off a tab's list: its chat and its document end within a second, the workspace stays", async () => {
		const hers = await join(hannah);
		await alex.request(`/v1/sheets/${secret.id}/members/${hannah.id}`, { method: "DELETE" });
		await until(() => hers.chat.refused === "forbidden" && hers.doc.state === "unavailable", 1000, "chat and doc dropped");
		expect(hers.ws.refused).toBe("");
		expect(hers.org.refused).toBe("");
		await alex.json(`/v1/sheets/${secret.id}/members/${hannah.id}`, { method: "PUT", json: { role: "editor" } });
	});

	test("made a viewer: the terminal she opened ends and her socket on it closes", async () => {
		const term = await hannah.json<{ id: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} });
		const ws = new WebSocket(`${stack.url.replace("http", "ws")}/ws/terminals/${term.id}?cols=80&rows=24`, { headers: { cookie: hannah.cookie, origin: ORIGIN } } as never);
		let output = "";
		let closed = false;
		ws.addEventListener("message", (e) => {
			const chunk = JSON.parse(String(e.data)) as { type: string; data?: string };
			if (chunk.type === "output" && chunk.data) output += Buffer.from(chunk.data, "base64").toString("utf8");
		});
		ws.addEventListener("close", () => (closed = true));
		await until(() => ws.readyState === WebSocket.OPEN, 12_000, "terminal socket");
		ws.send(JSON.stringify({ type: "input", data: "echo UP-$((1+1))\n" }));
		await until(() => output.includes("UP-2"), 8000, "the shell");

		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "viewer" } });
		await until(() => closed, 1000, "the terminal socket closed");
		expect(stack.api.deps.terminals.get(term.id)).toBeUndefined();
		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "editor" } });
	});

	test("removed from the organization: ws:, org:, chat: and the document all end within a second", async () => {
		const hers = await join(hannah);
		await alex.request(`/v1/orgs/${orgId}/members/${hannah.id}`, { method: "DELETE" });
		await until(() => [hers.ws, hers.org, hers.chat].every((s) => s.refused === "forbidden") && hers.doc.state === "unavailable", 1000, "everything dropped");
	});

	test("signed out: a socket opened with that session closes within a second", async () => {
		await join(sam);
		const raw = new WebSocket(`${stack.url.replace("http", "ws")}/ws`, { headers: { cookie: sam.cookie, origin: ORIGIN } } as never);
		let code = 0;
		raw.addEventListener("close", (e) => (code = (e as CloseEvent).code));
		await until(() => raw.readyState === WebSocket.OPEN, 8000, "socket open");
		expect((await sam.request("/v1/auth/signout", { json: {} })).status).toBe(200);
		await until(() => code !== 0, 1000, "socket closed");
		expect(code).toBe(4401);
	});
});
