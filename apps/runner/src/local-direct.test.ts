/**
 * Local direct: Yard for desktop's window reaches the runner on its own computer
 * over a loopback listener, with the same one-minute tickets as direct runner
 * domains. The API cannot check a loopback address, so the page checks the
 * runner's device key itself; the listener refuses any other Host (DNS
 * rebinding), any other Origin, a missing or reused ticket.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { directProofMessage } from "@yard/shared/protocol";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let hannah: Person;
let bo: Person;
let orgId: string;
let runnerId: string;
let wsId: string;
let local: TestRunner;
let base: string;

type LocalTicket = { url: string | null; ticket: string; deviceKey?: string };
const ticketFor = (who: Person, body: Record<string, unknown>, ws = wsId) => who.request(`/v1/workspaces/${ws}/direct`, { json: { ...body, local: true } });
const ticket = async (who: Person, body: Record<string, unknown>) => ((await (await ticketFor(who, body)).json()) as LocalTicket).ticket;

function openLocal(terminalId: string, ticket: string, origin = ORIGIN): Promise<{ open: boolean; output: () => string; ws: WebSocket }> {
	return new Promise((resolve) => {
		let output = "";
		const ws = new WebSocket(`${base.replace("http", "ws")}/terminals/${terminalId}`, { protocols: [`yard-ticket.${ticket}`], headers: { origin } } as never);
		ws.addEventListener("message", (e) => {
			const chunk = JSON.parse(String(e.data)) as { type: string; data?: string };
			if (chunk.type === "output" && chunk.data) output += Buffer.from(chunk.data, "base64").toString("utf8");
		});
		ws.addEventListener("open", () => resolve({ open: true, output: () => output, ws }));
		ws.addEventListener("error", () => resolve({ open: false, output: () => output, ws }));
		ws.addEventListener("close", () => resolve({ open: false, output: () => output, ws }));
	});
}

beforeAll(async () => {
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	bo = await stack.signUp("bo@elsewhere.dev", "Bo Berg");
	await bo.json("/v1/orgs", { json: { name: "Elsewhere" } });
	const created = await alex.json<{ runner: { id: string }; token: string }>(`/v1/orgs/${orgId}/runners`, { json: { name: "laptop" } });
	runnerId = created.runner.id;
	local = createTestRunner({ RUNNER_LOCAL_DIRECT: "1" });
	await local.runner.connect(stack.url, created.token, { backoffMinMs: 40 }).waitUntilConnected(10_000);
	base = `http://127.0.0.1:${local.runner.localDirect!.port}`;
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
});
afterAll(async () => {
	await local.stop();
	await stack.stop();
});

describe("local direct", () => {
	test("the runner tells the API it listens on loopback; the API issues local tickets with the pinned device key", async () => {
		const res = await ticketFor(alex, { purpose: "file" });
		expect(res.status).toBe(200);
		const body = (await res.json()) as LocalTicket;
		expect(body.url).toBeNull();
		expect(body.deviceKey).toBeTruthy();
		// No address of its own: the remote direct path stays refused.
		expect((await alex.request(`/v1/workspaces/${wsId}/direct`, { json: { purpose: "file" } })).status).toBe(409);
	});

	test("the listener proves it is this runner with the device key the API pinned", async () => {
		const { deviceKey } = (await (await ticketFor(alex, { purpose: "file" })).json()) as LocalTicket;
		const nonce = "n0nce-for-the-local-proof";
		const proof = (await (await fetch(`${base}/.well-known/yard-runner?nonce=${nonce}`)).json()) as { runner: string; signature: string };
		expect(proof.runner).toBe("yard");
		const key = await crypto.subtle.importKey("raw", Buffer.from(deviceKey!, "base64"), { name: "Ed25519" }, false, ["verify"]);
		expect(await crypto.subtle.verify({ name: "Ed25519" }, key, Buffer.from(proof.signature, "base64"), new TextEncoder().encode(directProofMessage(nonce)))).toBe(true);
		expect(await crypto.subtle.verify({ name: "Ed25519" }, key, Buffer.from(proof.signature, "base64"), new TextEncoder().encode(directProofMessage("another-nonce-entirely")))).toBe(false);
	});

	test("a terminal streams over loopback with a ticket, once", async () => {
		const term = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} });
		const t = await ticket(alex, { purpose: "terminal", terminalId: term.id });
		const first = await openLocal(term.id, t);
		expect(first.open).toBe(true);
		first.ws.send(JSON.stringify({ type: "input", data: "echo LOCAL-$((40+2))\n" }));
		await until(() => first.output().includes("LOCAL-42"), 8000, "terminal output");
		expect((await openLocal(term.id, t)).open).toBe(false);
		first.ws.close();
	});

	test("the same role rules as today: a viewer gets no terminal ticket, another org gets 404", async () => {
		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "viewer" } });
		const term = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} });
		expect((await ticketFor(hannah, { purpose: "terminal", terminalId: term.id })).status).toBe(403);
		expect((await ticketFor(bo, { purpose: "file" })).status).toBe(404);
	});

	test("refused: no ticket, another origin, no origin, another Host", async () => {
		const term = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} });
		const fresh = () => ticket(alex, { purpose: "terminal", terminalId: term.id });
		expect((await openLocal(term.id, "")).open).toBe(false);
		expect((await openLocal(term.id, await fresh(), "https://evil.example")).open).toBe(false);
		const file = await ticket(alex, { purpose: "file" });
		expect((await fetch(`${base}/files?path=x.txt`, { headers: { authorization: `Yard-Ticket ${file}` } })).status).toBe(403);
		// DNS rebinding: a page on attacker.example resolved to 127.0.0.1 sends its own name as Host.
		const rebound = await fetch(`${base}/files?path=x.txt`, { headers: { authorization: `Yard-Ticket ${file}`, origin: ORIGIN, host: "attacker.example" } });
		expect(rebound.status).toBe(421);
	});

	test("private network access preflights are answered for the web origin only", async () => {
		const preflight = (origin: string) => fetch(`${base}/files?path=x.txt`, { method: "OPTIONS", headers: { origin, "access-control-request-method": "GET", "access-control-request-private-network": "true" } });
		expect((await preflight(ORIGIN)).headers.get("access-control-allow-private-network")).toBe("true");
		expect((await preflight("https://evil.example")).headers.get("access-control-allow-private-network")).toBeNull();
	});

	test("an upload goes to the listener with a ticket for its one path, then reads back over loopback", async () => {
		const bytes = new TextEncoder().encode("Shot list, day two\n");
		const up = await alex.json<{ id: string; mode: string; path: string; ticket?: string; deviceKey?: string; url: string }>(`/v1/workspaces/${wsId}/uploads`, { json: { name: "shots.txt", size: bytes.length, local: true } });
		expect(up.mode).toBe("local");
		expect(up.ticket && up.deviceKey).toBeTruthy();
		const put = (path: string, body: Uint8Array, headers: Record<string, string> = {}) =>
			fetch(`${base}/files?path=${encodeURIComponent(path)}`, { method: "PUT", body, headers: { authorization: `Yard-Ticket ${up.ticket}`, origin: ORIGIN, ...headers } });
		// The ticket names the path and the size: another path, another size, a page that is not the web app are refused first.
		expect((await put("uploads/other.txt", bytes)).status).toBe(403);
		expect((await put(up.path, new TextEncoder().encode("longer than announced, by a lot"))).status).toBe(400);
		expect((await fetch(`${base}/files?path=${encodeURIComponent(up.path)}`, { method: "PUT", body: bytes, headers: { authorization: `Yard-Ticket ${up.ticket}` } })).status).toBe(403);
		const sent = await put(up.path, bytes);
		expect(sent.status).toBe(200);
		expect(sent.headers.get("access-control-allow-origin")).toBe(ORIGIN);
		expect(await sent.json()).toEqual({ path: up.path, size: bytes.length });
		// Once only.
		expect((await put(up.path, bytes)).status).toBe(403);
		expect(await alex.json<{ path: string; size: number }>(`/v1/workspaces/${wsId}/uploads/${up.id}/complete`, { method: "POST" })).toEqual({ path: up.path, size: bytes.length });
		const read = await fetch(`${base}/files?path=${encodeURIComponent(up.path)}`, { headers: { authorization: `Yard-Ticket ${await ticket(alex, { purpose: "file" })}`, origin: ORIGIN } });
		expect(read.status).toBe(200);
		expect(await read.text()).toBe("Shot list, day two\n");
		// An upload ticket opens nothing else.
		expect((await fetch(`${base}/files?path=${encodeURIComponent(up.path)}`, { headers: { authorization: `Yard-Ticket ${up.ticket}`, origin: ORIGIN } })).status).toBe(403);
	});

	test("a viewer cannot start an upload; too large for the relay goes the usual way", async () => {
		// Hannah was made a viewer above.
		expect((await hannah.request(`/v1/workspaces/${wsId}/uploads`, { json: { name: "x.txt", size: 3, local: true } })).status).toBe(403);
		const big = await alex.json<{ mode: string }>(`/v1/workspaces/${wsId}/uploads`, { json: { name: "film.mov", size: 60 * 1024 * 1024, local: true } }).catch(() => ({ mode: "refused" }));
		expect(big.mode).not.toBe("local");
	});

	test("the log stream: only a logs ticket for its instance, only from the web app, and a file ticket opens nothing", async () => {
		const logs = (instance: string, ticketText: string, origin: string | null = ORIGIN) =>
			fetch(`${base}/logs?instance=${instance}`, { headers: { authorization: `Yard-Ticket ${ticketText}`, ...(origin ? { origin } : {}) } });
		expect((await logs("inst_1", await ticket(alex, { purpose: "file" }))).status).toBe(403);
		expect((await logs("inst_1", "not.a-ticket")).status).toBe(403);
		expect((await logs("inst_1", await ticket(alex, { purpose: "file" }), null)).status).toBe(403);
		// The workspace has no project app here: the API refuses the ticket itself.
		expect((await ticketFor(alex, { purpose: "logs", project: "ctr_missing", app: { repo: "atlas", name: "web" } })).status).toBe(404);
	});

	test("a runner without the listener: local tickets are refused with 409", async () => {
		const created = await alex.json<{ runner: { id: string }; token: string }>(`/v1/orgs/${orgId}/runners`, { json: { name: "server" } });
		const plain = createTestRunner();
		await plain.runner.connect(stack.url, created.token, { backoffMinMs: 40 }).waitUntilConnected(10_000);
		const ws = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Server work", runnerId: created.runner.id } })).id;
		expect(plain.runner.localDirect).toBeNull();
		expect((await ticketFor(alex, { purpose: "file" }, ws)).status).toBe(409);
		await plain.stop();
	});
});
