import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Chat } from "@yard/shared/contract";
import { DocProvider, HubSocket } from "@yard/shared/realtime";
import * as Y from "yjs";
import { existsSync, readFileSync } from "node:fs";
import { join as pathJoin } from "node:path";
import type { TestRunner } from "./testing/harness.ts";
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
let runner: { runnerId: string; test: TestRunner };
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
	runner = await stack.startRunner(alex, orgId, "northport-01");
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	for (const who of [hannah, sam]) await alex.json(`/v1/workspaces/${wsId}/share/members/${who.id}`, { method: "PUT", json: { role: "editor" } });
	// A tab, and a chat on it.
	secret = await alex.json(`/v1/workspaces/${wsId}/sheets`, { json: { name: "Secret" } });
	chatId = (await alex.json<Chat>(`/v1/workspaces/${wsId}/block-chats`, { json: { blockId: "stat1", sheetId: secret.id, title: "Revenue" } })).id;
});
afterAll(async () => {
	for (const s of sockets) s.stop();
	await stack.stop();
});

describe("losing access", () => {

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

	/** A terminal socket that remembers whether it was closed. */
	const attachTerminal = async (id: string, headers: Record<string, string>) => {
		const ws = new WebSocket(`${stack.url.replace("http", "ws")}/ws/terminals/${id}?cols=80&rows=24`, { headers } as never);
		const state = { ws, closed: false, output: "" };
		ws.addEventListener("message", (e) => {
			const chunk = JSON.parse(String(e.data)) as { type: string; data?: string };
			if (chunk.type === "output" && chunk.data) state.output += Buffer.from(chunk.data, "base64").toString("utf8");
		});
		ws.addEventListener("close", () => (state.closed = true));
		await until(() => ws.readyState === WebSocket.OPEN, 12_000, "terminal socket");
		ws.send(JSON.stringify({ type: "input", data: "echo UP-$((1+1))\n" }));
		await until(() => state.output.includes("UP-2"), 8000, "the shell");
		return state;
	};

	test("an API key revoked: the shell opened with it (yard workspace shell) ends", async () => {
		const created = await alex.json<{ key: { id: string }; secret: string }>("/v1/me/api-keys", { json: { name: "laptop", scopes: ["read", "write"] } });
		const bearer = { authorization: `Bearer ${created.secret}` };
		const made = await fetch(`${stack.url}/v1/workspaces/${wsId}/terminals`, { method: "POST", headers: { ...bearer, "content-type": "application/json" }, body: JSON.stringify({ new: true }) });
		expect(made.status).toBe(200);
		const term = (await made.json()) as { id: string };
		const shell = await attachTerminal(term.id, bearer);
		expect((await alex.request(`/v1/me/api-keys/${created.key.id}`, { method: "DELETE" })).status).toBe(200);
		await until(() => shell.closed, 1000, "the shell's socket closed");
		await until(() => stack.api.deps.terminals.get(term.id) === undefined, 1000, "the terminal ended");
	});

	test("the organization deleted: shells in its workspaces end", async () => {
		const otherOrg = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Side project" } })).id;
		const other = await stack.startRunner(alex, otherOrg, "side-01");
		const otherWs = (await alex.json<{ id: string }>(`/v1/orgs/${otherOrg}/workspaces`, { json: { name: "Sketches", runnerId: other.runnerId } })).id;
		await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${otherWs}`)).status === "ready", 10_000, "workspace");
		const term = await alex.json<{ id: string }>(`/v1/workspaces/${otherWs}/terminals`, { json: {} });
		const shell = await attachTerminal(term.id, { cookie: alex.cookie, origin: ORIGIN });
		expect((await alex.request(`/v1/orgs/${otherOrg}`, { method: "DELETE" })).status).toBe(200);
		await until(() => shell.closed, 1000, "the shell's socket closed");
		await until(() => stack.api.deps.terminals.get(term.id) === undefined, 1000, "the terminal ended");
	}, 30_000);

	test("disabled: their shell ends with what it left running, and their box session is refused at once", async () => {
		const dana = await stack.signUp("dana@northport.dev", "Dana Ruiz");
		const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
		await dana.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
		await alex.json(`/v1/workspaces/${wsId}/share/members/${dana.id}`, { method: "PUT", json: { role: "editor" } });
		const term = await dana.json<{ id: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} });
		const ws = new WebSocket(`${stack.url.replace("http", "ws")}/ws/terminals/${term.id}?cols=80&rows=24`, { headers: { cookie: dana.cookie, origin: ORIGIN } } as never);
		let closed = false;
		let output = "";
		ws.addEventListener("message", (e) => {
			const chunk = JSON.parse(String(e.data)) as { type: string; data?: string };
			if (chunk.type === "output" && chunk.data) output += Buffer.from(chunk.data, "base64").toString("utf8");
		});
		ws.addEventListener("close", () => (closed = true));
		await until(() => ws.readyState === WebSocket.OPEN, 12_000, "terminal socket");
		ws.send(JSON.stringify({ type: "input", data: "echo UP-$((1+1))\n" }));
		await until(() => output.includes("UP-2"), 8000, "the shell");
		// Something left running in the background, outside the shell's process group, with what the shell inherited.
		const home = runner.test.runner.account(wsId).home;
		const pidFile = pathJoin(home, "dana-bg.pid");
		ws.send(JSON.stringify({ type: "input", data: `setsid sh -c 'echo $$ > ${pidFile}; exec sleep 300' &\n` }));
		await until(() => existsSync(pidFile) && readFileSync(pidFile, "utf8").trim() !== "", 8000, "the background process");
		const pid = Number(readFileSync(pidFile, "utf8").trim());
		const alive = () => {
			try {
				process.kill(pid, 0);
				return true;
			} catch {
				return false;
			}
		};
		expect(alive()).toBe(true);
		const session = stack.api.deps.boxSessions.issue({ userId: dana.id, workspaceId: wsId, container: null, kind: "turn", ref: "turn_dana", ttlMs: 60_000 });

		const { user } = await import("../../api/src/db/schema/index.ts");
		const { eq } = await import("../../api/node_modules/drizzle-orm/index.js");
		await stack.api.deps.db.update(user).set({ isAdmin: true }).where(eq(user.id, alex.id));
		expect((await alex.request(`/v1/admin/users/${dana.id}`, { method: "PATCH", json: { disabled: true } })).status).toBe(200);

		await until(() => closed, 1000, "the terminal socket closed");
		await until(() => stack.api.deps.terminals.get(term.id) === undefined, 1000, "the terminal ended");
		await until(() => !alive(), 5000, "the background process ended");
		// The box session she had is refused, as it would be from any box (her access is gone, not only her sign-ins).
		const { BoxCli } = await import("../../api/src/lib/box-cli.ts");
		const cli = new BoxCli(stack.api.deps) as unknown as { run(r: string, p: unknown): Promise<unknown> };
		const answer = await cli.run(runner.runnerId, { workspaceId: wsId, container: null, session, request: { op: "whoami" } }).then(
			() => "answered",
			(err: { code: string }) => err.code,
		);
		expect(answer).toBe("not_found");
	}, 30_000);
});
