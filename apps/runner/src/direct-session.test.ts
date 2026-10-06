/**
 * Direct sessions (private content mode): what a private runner refuses on the link, a browser gets straight from the
 * runner over one WebSocket, with a ticket that has to be renewed every minute. The runner must refuse anything the
 * API would: another workspace, a viewer changing things, a person removed after the session opened.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { bootPrivateOrg, openSession, type PrivateOrg, sessionTicket } from "./testing/private.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let hannah: Person;
let vault: PrivateOrg;

const root = () => ({ workspaceId: vault.wsId, scope: "workspace" as const });

beforeAll(async () => {
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	vault = await bootPrivateOrg(stack, alex);
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${vault.orgId}/invites`, { json: { role: "member" } });
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
});
afterAll(() => stack.stop());

describe("direct session", () => {
	test("the workspace says it is private, and where its runner is", async () => {
		const ws = await alex.json<{ privateContent: { directUrl: string } | null }>(`/v1/workspaces/${vault.wsId}`);
		expect(ws.privateContent).toEqual({ directUrl: vault.base });
	});

	test("files are written, read and listed over the session, in the person's name", async () => {
		const { ticket } = await sessionTicket(alex, vault.wsId);
		const session = await openSession(vault.base, ticket);
		await session.call("fs.write", { root: root(), path: "notes/plan.md", content: "the plan", encoding: "utf8", actor: { kind: "person", name: "Mallory", userId: "usr_mallory" } });
		expect((await session.call("fs.read", { root: root(), path: "notes/plan.md" })).content).toBe("the plan");
		expect((await session.call<{ files: string[] }>("git.files", { root: root() })).files).toContain("notes/plan.md");
		// What the API used to relay is refused on the link.
		await expect(stack.api.deps.links.call(vault.runnerId, "fs.read", { root: root(), path: "notes/plan.md" })).rejects.toMatchObject({ code: "private_runner" });
		session.close();
	});

	test("a call for another workspace, or outside the session's list, is refused", async () => {
		const { ticket } = await sessionTicket(alex, vault.wsId);
		const session = await openSession(vault.base, ticket);
		await expect(session.call("fs.read", { root: { workspaceId: "ws_other", scope: "workspace" }, path: "a" })).rejects.toMatchObject({ code: "forbidden" });
		await expect(session.call("fs.transfer", { from: root(), fromPath: "notes/plan.md", to: { workspaceId: "ws_other", scope: "workspace" }, toDir: "x", move: false })).rejects.toMatchObject({ code: "forbidden" });
		await expect(session.call("workspace.remove", { workspaceId: vault.wsId })).rejects.toMatchObject({ code: "not_allowed" });
		await expect(session.call("fs.remove", { root: root(), path: ".yard" })).rejects.toMatchObject({ code: "protected_path" });
		session.close();
	});

	test("a ticket is good once, and only for its own runner's session", async () => {
		const { ticket } = await sessionTicket(alex, vault.wsId);
		(await openSession(vault.base, ticket)).close();
		await expect(openSession(vault.base, ticket)).rejects.toThrow();
		const other = await sessionTicket(alex, vault.wsId);
		await expect(openSession(vault.base, other.ticket, "https://evil.example")).rejects.toThrow();
	});

	test("a terminal runs over the session", async () => {
		const term = await alex.json<{ id: string }>(`/v1/workspaces/${vault.wsId}/terminals`, { json: {} });
		const { ticket } = await sessionTicket(alex, vault.wsId);
		const session = await openSession(vault.base, ticket);
		const pty = await session.stream("pty.open", { workspaceId: vault.wsId, terminalId: term.id, cols: 80, rows: 24 });
		pty.send({ type: "input", data: "echo SESSION-$((40+2))\n" });
		const output = () => pty.chunks.map((c) => (c as { type: string; data?: string }).data ?? "").map((d) => Buffer.from(d, "base64").toString("utf8")).join("");
		await until(() => output().includes("SESSION-42"), 8000, "terminal output");
		session.close();
	});

	test("a member removed from the organization loses the session within a ticket's lifetime", async () => {
		stack.api.deps.direct.ttlMs = 3000;
		try {
			const { ticket } = await sessionTicket(hannah, vault.wsId);
			const session = await openSession(vault.base, ticket);
			expect((await session.call("fs.read", { root: root(), path: "notes/plan.md" })).content).toBe("the plan");
			// Renewed while still a member: the session goes on past the first ticket.
			session.renew((await sessionTicket(hannah, vault.wsId)).ticket);
			await Bun.sleep(1500);
			session.renew((await sessionTicket(hannah, vault.wsId)).ticket);
			await Bun.sleep(2000);
			expect(session.isClosed()).toBe(false);

			expect((await alex.request(`/v1/orgs/${vault.orgId}/members/${hannah.id}`, { method: "DELETE" })).status).toBe(200);
			// No new ticket, and the one she has runs out.
			expect((await hannah.request(`/v1/workspaces/${vault.wsId}/direct`, { json: { purpose: "session" } })).status).toBe(404);
			const started = Date.now();
			const { code } = await session.closed;
			expect(code).toBe(4401);
			expect(Date.now() - started).toBeLessThan(stack.api.deps.direct.ttlMs + 1500);
		} finally {
			stack.api.deps.direct.ttlMs = 60_000;
		}
	}, 20_000);

	test("a renewal with another person's ticket ends the session", async () => {
		const { ticket } = await sessionTicket(alex, vault.wsId);
		const session = await openSession(vault.base, ticket);
		const bob = await stack.signUp("bob@northport.dev", "Bob");
		const invite = await alex.json<{ url: string }>(`/v1/orgs/${vault.orgId}/invites`, { json: { role: "member" } });
		await bob.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
		session.renew((await sessionTicket(bob, vault.wsId)).ticket);
		expect((await session.closed).code).toBe(4403);
	});
});
