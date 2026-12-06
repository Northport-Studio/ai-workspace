/**
 * Direct runner domains: a browser opens a terminal or reads a file on the
 * runner's own address with a one-minute ticket from the API. The runner must
 * refuse anything the API would refuse: a replayed ticket, a ticket for
 * another runner, a person removed after the ticket was issued, a page from
 * another origin.
 */
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let hannah: Person;
let orgId: string;
let runnerId: string;
let wsId: string;
let direct: TestRunner;
let base: string;

/** A runner listening for browsers on a free local port. */
async function startDirectRunner(name: string): Promise<{ runnerId: string; test: TestRunner; base: string }> {
	const created = await alex.json<{ runner: { id: string }; token: string }>(`/v1/orgs/${orgId}/runners`, { json: { name } });
	const test = createTestRunner({ RUNNER_DIRECT_LISTEN: "127.0.0.1:0" });
	await test.runner.connect(stack.url, created.token, { backoffMinMs: 40 }).waitUntilConnected(10_000);
	return { runnerId: created.runner.id, test, base: `http://127.0.0.1:${test.runner.direct!.port}` };
}

const ticketFor = (who: Person, body: Record<string, unknown>) => who.request(`/v1/workspaces/${wsId}/direct`, { json: body });

/** Opens the terminal on the runner's own address; resolves with what happened. */
function openDirect(terminalId: string, ticket: string, origin = ORIGIN): Promise<{ open: boolean; output: () => string; ws: WebSocket }> {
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
	({ runnerId, test: direct, base } = await startDirectRunner("direct-01"));
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
});
afterAll(async () => {
	await direct.stop();
	await stack.stop();
});

describe("direct runner domains", () => {
	test("an admin gives the runner its address, and the API checks it answers as this runner", async () => {
		// No address yet: tickets are refused and the browser stays on the relay.
		expect((await ticketFor(alex, { purpose: "file" })).status).toBe(409);
		expect((await alex.request(`/v1/orgs/${orgId}/runners/${runnerId}/direct`, { method: "PUT", json: { url: `${stack.url}` } })).status).toBe(400);
		expect((await alex.request(`/v1/orgs/${orgId}/runners/${runnerId}/direct`, { method: "PUT", json: { url: "http://runner.example.com" } })).status).toBe(400);
		expect((await hannah.request(`/v1/orgs/${orgId}/runners/${runnerId}/direct`, { method: "PUT", json: { url: base } })).status).toBe(403);
		const set = await alex.json<{ direct: { url: string; status: string } }>(`/v1/orgs/${orgId}/runners/${runnerId}/direct`, { method: "PUT", json: { url: base } });
		expect(set.direct).toMatchObject({ url: base, status: "ok" });

		// Another runner's address does not prove this one.
		const other = await startDirectRunner("direct-02");
		const wrong = await alex.json<{ direct: { status: string; error: string } }>(`/v1/orgs/${orgId}/runners/${other.runnerId}/direct`, { method: "PUT", json: { url: base } });
		expect(wrong.direct).toMatchObject({ status: "unreachable" });
		expect(wrong.direct.error).toContain("another computer");
		await other.test.stop();
	});

	test("a terminal opens straight on the runner with a ticket, once", async () => {
		const term = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} });
		const { ticket, url } = await (await ticketFor(alex, { purpose: "terminal", terminalId: term.id })).json() as { ticket: string; url: string };
		expect(url).toBe(base);
		const first = await openDirect(term.id, ticket);
		expect(first.open).toBe(true);
		first.ws.send(JSON.stringify({ type: "input", data: "echo DIRECT-$((40+2))\n" }));
		await until(() => first.output().includes("DIRECT-42"), 8000, "terminal output");
		// The same ticket again: refused.
		expect((await openDirect(term.id, ticket)).open).toBe(false);
		first.ws.close();
	});

	test("a terminal opened on the runner's own address ends when its person loses access", async () => {
		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "editor" } });
		const term = await hannah.json<{ id: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} });
		const { ticket } = (await (await ticketFor(hannah, { purpose: "terminal", terminalId: term.id })).json()) as { ticket: string };
		const shell = await openDirect(term.id, ticket);
		expect(shell.open).toBe(true);
		let closed = false;
		shell.ws.addEventListener("close", () => (closed = true));
		shell.ws.send(JSON.stringify({ type: "input", data: "echo HERS-$((1+1))\n" }));
		await until(() => shell.output().includes("HERS-2"), 8000, "terminal output");
		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "viewer" } });
		await until(() => closed, 5000, "the direct terminal closed");
		expect(stack.api.deps.terminals.get(term.id)).toBeUndefined();
		await alex.json(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { method: "PUT", json: { role: "editor" } });
	});

	test("refused: another origin, a ticket for another terminal, a forged ticket", async () => {
		const term = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} });
		const fresh = async () => ((await (await ticketFor(alex, { purpose: "terminal", terminalId: term.id })).json()) as { ticket: string }).ticket;
		expect((await openDirect(term.id, await fresh(), "https://evil.example")).open).toBe(false);
		expect((await openDirect("trm_someoneelse", await fresh())).open).toBe(false);
		const [body] = (await fresh()).split(".");
		expect((await openDirect(term.id, `${body}.${Buffer.alloc(64, 1).toString("base64url")}`)).open).toBe(false);
	});

	test("a file is read straight from the runner; someone removed after the ticket was issued is refused", async () => {
		await stack.api.deps.links.call(runnerId, "fs.write", { root: { workspaceId: wsId, scope: "workspace" }, path: "uploads/report.txt", content: "the report", encoding: "utf8" });
		const issue = async (who: Person) => ((await (await ticketFor(who, { purpose: "file" })).json()) as { ticket: string }).ticket;
		const read = (ticket: string) => fetch(`${base}/files?path=uploads/report.txt`, { headers: { authorization: `Yard-Ticket ${ticket}`, origin: ORIGIN } });
		const ok = await read(await issue(alex));
		expect(ok.status).toBe(200);
		expect(ok.headers.get("access-control-allow-origin")).toBe(ORIGIN);
		expect(ok.headers.get("content-security-policy")).toContain("sandbox");
		expect(await ok.text()).toBe("the report");
		expect((await fetch(`${base}/files?path=uploads/report.txt`)).status).toBe(403);

		// Larger than any one read: streamed from the opened file, whole (it was cut at 25 MB).
		const big = randomBytes(30 * 1024 * 1024);
		writeFileSync(join(direct.runner.account(wsId).home, "uploads", "capture.bin"), big);
		const whole = await fetch(`${base}/files?path=uploads/capture.bin`, { headers: { authorization: `Yard-Ticket ${await issue(alex)}`, origin: ORIGIN } });
		expect(whole.status).toBe(200);
		expect(Buffer.from(await whole.arrayBuffer()).equals(big)).toBe(true);
		const missing = await fetch(`${base}/files?path=uploads/nope.bin`, { headers: { authorization: `Yard-Ticket ${await issue(alex)}`, origin: ORIGIN } });
		expect(missing.status).toBe(404);

		const hannahs = await issue(hannah);
		expect((await alex.request(`/v1/orgs/${orgId}/members/${hannah.id}`, { method: "DELETE" })).status).toBe(200);
		expect((await read(hannahs)).status).toBe(403);
	});
});
