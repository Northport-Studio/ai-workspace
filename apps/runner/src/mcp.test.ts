/**
 * MCP servers in agent turns, end to end: an org admin registers an HTTP server with a secret header, and the next
 * turn's CLI (the scripted agent, which takes `--mcp-config` as Claude Code does) lists its tools. The secret reaches
 * the server and nothing else: no file in the workspace home or the turn's run directory, no runner log line, no chat
 * message. The Test button lists the tools from inside the box.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentAccount, AgentLoginState, Chat, McpServer, McpTestResult } from "@yard/shared/contract";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const SECRET = "team-secret-header-7f3a9c";

let stack: TestStack;
let mcp: ReturnType<typeof Bun.serve>;
let alex: Person;
let hannah: Person;
let orgId: string;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };
const seen: { auth: string | null; method: string }[] = [];
const logs: string[] = [];

/** Every file under a directory, read as text (small ones), to look for the secret. */
function filesUnder(dir: string): string[] {
	const out: string[] = [];
	const walk = (path: string) => {
		let names: string[] = [];
		try {
			names = readdirSync(path);
		} catch {
			return;
		}
		for (const name of names) {
			const full = join(path, name);
			const st = statSync(full, { throwIfNoEntry: false });
			if (st?.isDirectory()) walk(full);
			else if (st?.isFile() && st.size < 2 * 1024 * 1024) out.push(readFileSync(full, "latin1"));
		}
	};
	walk(dir);
	return out;
}

async function settled(who: Person, chatId: string): Promise<Chat> {
	await until(async () => {
		const c = await who.json<Chat>(`/v1/chats/${chatId}`);
		return c.status !== "running" && c.queue.length === 0 && !c.live;
	}, 30_000, "the turn to end");
	return who.json<Chat>(`/v1/chats/${chatId}`);
}

beforeAll(async () => {
	mcp = Bun.serve({
		port: 0,
		async fetch(req) {
			const body = (await req.json()) as { id?: number; method: string };
			seen.push({ auth: req.headers.get("authorization"), method: body.method });
			if (req.headers.get("authorization") !== `Bearer ${SECRET}`) return new Response("no", { status: 401 });
			if (body.id === undefined) return new Response(null, { status: 202 });
			const result = body.method === "initialize" ? { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "team-docs", version: "1" } } : body.method === "tools/list" ? { tools: [{ name: "lookup", description: "Look a page up", inputSchema: { type: "object" } }] } : {};
			return Response.json({ jsonrpc: "2.0", id: body.id, result });
		},
	});
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Docs", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the agent");
	// Everything the runner logs from here on.
	const write = process.stdout.write.bind(process.stdout);
	process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
		logs.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString());
		return (write as (...a: unknown[]) => boolean)(chunk, ...rest);
	}) as typeof process.stdout.write;
}, 60_000);
afterAll(async () => {
	mcp.stop(true);
	await stack.stop();
});

describe("MCP servers for agents", () => {
	let server: McpServer;

	test("an org admin adds an HTTP server with a secret header; members see it without the secret", async () => {
		const refused = await hannah.request(`/v1/orgs/${orgId}/mcp-servers`, { json: { name: "team-docs", transport: "http", url: `http://127.0.0.1:${mcp.port}/mcp` } });
		expect(refused.status).toBe(403);
		expect((await alex.request(`/v1/orgs/${orgId}/mcp-servers`, { json: { name: "luma", transport: "http", url: "https://example.com/mcp" } })).status).toBe(400);
		server = await alex.json<McpServer>(`/v1/orgs/${orgId}/mcp-servers`, { json: { name: "team-docs", transport: "http", url: `http://127.0.0.1:${mcp.port}/mcp`, headers: { Authorization: `Bearer ${SECRET}` } } });
		expect(server).toMatchObject({ name: "team-docs", scope: "org", enabled: true, headers: { Authorization: { set: true, hint: `…${SECRET.slice(-4)}` } } });
		const listed = JSON.stringify(await hannah.json(`/v1/orgs/${orgId}/mcp-servers`));
		expect(listed).toContain("team-docs");
		expect(listed).not.toContain(SECRET);
		expect(JSON.stringify(await stack.api.deps.db.query.secret.findMany())).not.toContain(SECRET);
	});

	test("Test lists the tools from inside the box", async () => {
		const result = await alex.json<McpTestResult>(`/v1/workspaces/${wsId}/mcp-servers/${server.id}/test`, { method: "POST" });
		expect(result).toEqual({ ok: true, tools: [{ name: "lookup", description: "Look a page up" }], error: null });
	});

	test("the next turn's CLI lists its tools; the secret is in no file, log line or chat message", async () => {
		const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
		await alex.request(`/v1/chats/${chat.id}/messages`, { json: { text: "@@signedin\n@@mcp\n@@run env | grep YARD_MCP_ || true" } });
		const after = await settled(alex, chat.id);
		const replies = after.messages.filter((m) => m.role === "agent").map((m) => m.text).join("\n");
		expect(replies).toContain("MCP tools: mcp__team-docs__lookup");
		expect(seen.filter((s) => s.method === "tools/list").every((s) => s.auth === `Bearer ${SECRET}`)).toBe(true);

		// The agent printed its environment: the value is scrubbed before it reaches the chat.
		expect(JSON.stringify(after)).not.toContain(SECRET);
		expect(JSON.stringify(after)).toContain("YARD_MCP_1_H1=[redacted]");
		const home = runner.test.runner.account(wsId).home;
		const runDir = runner.test.runner.boxes.spec(runner.test.runner.account(wsId), null).runDir;
		for (const dir of [home, runDir]) expect(filesUnder(dir).some((text) => text.includes(SECRET))).toBe(false);
		expect(logs.join("").includes(SECRET)).toBe(false);

		// Turned off, it is gone from the next turn.
		await alex.json(`/v1/orgs/${orgId}/mcp-servers/${server.id}`, { method: "PATCH", json: { enabled: false } });
		await alex.request(`/v1/chats/${chat.id}/messages`, { json: { text: "@@signedin\n@@mcp" } });
		const off = await settled(alex, chat.id);
		expect(off.messages.filter((m) => m.role === "agent").at(-1)!.text).toContain("MCP tools: none");
	}, 60_000);
});
