#!/usr/bin/env bun
/**
 * `yard-mcp <server>`: one MCP server over stdio for an agent CLI, answered by Yard. It knows no service: `tools/list`
 * and `tools/call` go as requests into `$YARD_RUN_DIR/cli/` (as the `yard` command's do), the runner relays them to
 * the API with this box's session, and the API answers for the services connected for the turn's person. Keys stay in
 * the API and files never travel through here: a request is small JSON.
 *
 * Messages are newline-delimited JSON-RPC 2.0 on stdin and stdout; nothing else is written to stdout.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const server = process.argv[2] ?? "";
const session = process.env.YARD_BOX_SESSION;
const runDir = process.env.YARD_RUN_DIR;
/** How long one call may keep going while its service works (a video can take over ten minutes). */
const CALL_MS = 25 * 60_000;

if (!/^[a-z][a-z0-9_-]{0,31}$/.test(server)) {
	process.stderr.write("usage: yard-mcp <server>\n");
	process.exit(2);
}

type Answer = { ok: boolean; data?: any; code?: string; error?: string };

/** Leaves a request for the runner and waits for Yard's answer. */
async function ask(request: Record<string, unknown>, waitMs = 60_000): Promise<Answer> {
	if (!session || !runDir) return { ok: false, code: "no_session", error: "yard-mcp works only in a Yard agent turn or terminal." };
	const dir = join(runDir, "cli");
	mkdirSync(dir, { recursive: true });
	const id = `mcp-${Date.now()}-${randomBytes(6).toString("hex")}`;
	// Written aside, then renamed: the runner never reads half a request.
	const tmp = join(dir, `.${id}.tmp`);
	writeFileSync(tmp, JSON.stringify({ session, request }), { mode: 0o600 });
	renameSync(tmp, join(dir, `${id}.json`));
	const resultFile = join(dir, `${id}.result.json`);
	const until = Date.now() + waitMs;
	while (Date.now() < until) {
		if (existsSync(resultFile)) {
			try {
				const result = JSON.parse(readFileSync(resultFile, "utf8")) as Answer;
				rmSync(resultFile, { force: true });
				return result;
			} catch {
				// Not all there yet.
			}
		}
		await Bun.sleep(150);
	}
	rmSync(join(dir, `${id}.json`), { force: true });
	return { ok: false, code: "no_answer", error: "Yard did not answer. Is the runner connected?" };
}

const send = (message: Record<string, unknown>): void => void process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const text = (value: unknown) => [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }];

/** One tool call: when Yard answers that it goes on (`next`), the follow-up is called until it is done. */
async function callTool(tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
	const until = Date.now() + CALL_MS;
	let next = { tool, args };
	for (;;) {
		const answer = await ask({ op: "mcp.call", server, tool: next.tool, args: next.args });
		if (!answer.ok) return { content: text(answer.error ?? "The call failed."), isError: true };
		const data = answer.data as { result: unknown; isError?: boolean; next?: { tool: string; args: Record<string, unknown> } };
		if (!data.next || Date.now() > until) return { content: text(data.result), isError: !!data.isError };
		next = data.next;
		await Bun.sleep(1_000);
	}
}

async function handle(message: { id?: string | number; method?: string; params?: Record<string, any> }): Promise<void> {
	const { id, method, params } = message;
	// Notifications (`notifications/initialized`, cancellations) need no answer.
	if (id === undefined || id === null) return;
	try {
		if (method === "initialize") return send({ id, result: { protocolVersion: params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: server, version: "1" } } });
		if (method === "ping") return send({ id, result: {} });
		if (method === "tools/list") {
			const answer = await ask({ op: "mcp.tools", server });
			if (!answer.ok) return send({ id, error: { code: -32000, message: answer.error ?? "No tools." } });
			return send({ id, result: { tools: answer.data.tools } });
		}
		if (method === "tools/call") return send({ id, result: await callTool(String(params?.name ?? ""), (params?.arguments as Record<string, unknown>) ?? {}) });
		send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
	} catch (err) {
		send({ id, error: { code: -32603, message: String(err) } });
	}
}

const decoder = new TextDecoder();
let buffer = "";
for await (const chunk of Bun.stdin.stream()) {
	buffer += decoder.decode(chunk, { stream: true });
	let nl: number;
	while ((nl = buffer.indexOf("\n")) !== -1) {
		const line = buffer.slice(0, nl).trim();
		buffer = buffer.slice(nl + 1);
		if (!line) continue;
		try {
			// Calls run side by side: a long generation does not hold up a `tools/list`.
			void handle(JSON.parse(line));
		} catch {
			send({ id: null, error: { code: -32700, message: "Parse error" } });
		}
	}
}
