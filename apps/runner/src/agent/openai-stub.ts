/**
 * A tiny OpenAI-compatible model server for tests and for recording CLI fixtures: `/v1/chat/completions` (streamed or
 * not) and `/v1/responses` (streamed). It plays one scripted turn whatever is asked: a shell call, then a file write,
 * then a final message. Each step is picked by how many tool results the conversation already carries, and the tool
 * names and argument names come from the tools the CLI offered, so the same script works for every CLI.
 *
 * Run it by hand with `bun src/agent/openai-stub.ts [port]` to point a real CLI at it.
 */

export interface StubRequest {
	path: string;
	authorization: string | null;
	model: string | null;
	body: Record<string, unknown>;
}

interface Tool {
	name: string;
	params: string[];
}

interface Step {
	kind: "call";
	id: string;
	name: string;
	args: Record<string, string>;
}

export const STUB_REPLY = "Done: ran a command and wrote hello.txt.";

/** The tools a request offers, in either API's shape. */
function toolsOf(body: Record<string, unknown>): Tool[] {
	const tools = Array.isArray(body.tools) ? (body.tools as Record<string, unknown>[]) : [];
	return tools.flatMap((t) => {
		const fn = (t.function ?? t) as { name?: unknown; parameters?: { properties?: Record<string, unknown> } };
		return typeof fn.name === "string" ? [{ name: fn.name, params: Object.keys(fn.parameters?.properties ?? {}) }] : [];
	});
}

/** How many tool results the conversation already has. */
function resultsIn(body: Record<string, unknown>): number {
	const messages = (Array.isArray(body.messages) ? body.messages : Array.isArray(body.input) ? body.input : []) as { role?: unknown; type?: unknown }[];
	return messages.filter((m) => m.role === "tool" || m.type === "function_call_output").length;
}

function argsFor(tool: Tool, values: { command?: string; path?: string; content?: string; description?: string }): Record<string, string> {
	const args: Record<string, string> = {};
	for (const p of tool.params) {
		if (/^(command|cmd)$/i.test(p) && values.command) args[p] = values.command;
		else if (/path/i.test(p) && values.path) args[p] = values.path;
		else if (/^content$/i.test(p) && values.content !== undefined) args[p] = values.content;
		else if (/^description$/i.test(p)) args[p] = values.description ?? "Step";
	}
	return args;
}

/** The next step of the script, or null for the final message. */
function nextStep(body: Record<string, unknown>, cwd: string): Step | null {
	const tools = toolsOf(body);
	const done = resultsIn(body);
	const shell = tools.find((t) => /^(bash|shell|run_shell_command|exec_command)$/i.test(t.name)) ?? tools.find((t) => /shell|bash/i.test(t.name));
	const write = tools.find((t) => /^(write|write_file)$/i.test(t.name)) ?? tools.find((t) => /write/i.test(t.name));
	if (done === 0 && shell) return { kind: "call", id: "call_stub_1", name: shell.name, args: argsFor(shell, { command: "echo hello from the stub", description: "Print a greeting" }) };
	if (done <= 1 && write) return { kind: "call", id: "call_stub_2", name: write.name, args: argsFor(write, { path: `${cwd}/hello.txt`, content: "hello\n", description: "Write hello.txt" }) };
	return null;
}

const USAGE = { prompt_tokens: 1200, completion_tokens: 40, total_tokens: 1240 };

function sse(chunks: unknown[], done = true): Response {
	const text = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + (done ? "data: [DONE]\n\n" : "");
	return new Response(text, { headers: { "content-type": "text/event-stream" } });
}

function chatCompletion(body: Record<string, unknown>, cwd: string): Response {
	const model = String(body.model ?? "stub-model");
	const step = toolsOf(body).length ? nextStep(body, cwd) : null;
	const base = { id: `chatcmpl-${Date.now()}`, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model };
	if (!body.stream) {
		const message = step ? { role: "assistant", content: null, tool_calls: [{ id: step.id, type: "function", function: { name: step.name, arguments: JSON.stringify(step.args) } }] } : { role: "assistant", content: toolsOf(body).length ? STUB_REPLY : "Stub" };
		return Response.json({ ...base, object: "chat.completion", choices: [{ index: 0, message, finish_reason: step ? "tool_calls" : "stop" }], usage: USAGE });
	}
	const chunks: unknown[] = [];
	if (step) {
		chunks.push({ ...base, choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: step.id, type: "function", function: { name: step.name, arguments: "" } }] }, finish_reason: null }] });
		chunks.push({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(step.args) } }] }, finish_reason: null }] });
		chunks.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
	} else {
		const reply = toolsOf(body).length ? STUB_REPLY : "Stub";
		chunks.push({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: reply.slice(0, 6) }, finish_reason: null }] });
		chunks.push({ ...base, choices: [{ index: 0, delta: { content: reply.slice(6) }, finish_reason: null }] });
		chunks.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
	}
	chunks.push({ ...base, choices: [], usage: USAGE });
	return sse(chunks);
}

/** The Responses API, as Codex speaks it: streamed events, one output item per step. */
function responses(body: Record<string, unknown>, cwd: string): Response {
	const model = String(body.model ?? "stub-model");
	const step = nextStep(body, cwd);
	const id = `resp_${Date.now()}`;
	const item = step
		? { type: "function_call", id: `fc_${step.id}`, call_id: step.id, name: step.name, arguments: JSON.stringify(step.args), status: "completed" }
		: { type: "message", id: `msg_${id}`, role: "assistant", status: "completed", content: [{ type: "output_text", text: STUB_REPLY, annotations: [] }] };
	const response = { id, object: "response", created_at: Math.floor(Date.now() / 1000), model, status: "completed", output: [item], usage: { input_tokens: 1200, input_tokens_details: { cached_tokens: 0 }, output_tokens: 40, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 1240 } };
	const events: Record<string, unknown>[] = [{ type: "response.created", response: { ...response, status: "in_progress", output: [] } }, { type: "response.output_item.added", output_index: 0, item: { ...item, status: "in_progress" } }];
	if (!step) events.push({ type: "response.output_text.delta", output_index: 0, content_index: 0, item_id: item.id, delta: STUB_REPLY });
	events.push({ type: "response.output_item.done", output_index: 0, item }, { type: "response.completed", response });
	const text = events.map((e, i) => `event: ${e.type}\ndata: ${JSON.stringify({ ...e, sequence_number: i })}\n\n`).join("");
	return new Response(text, { headers: { "content-type": "text/event-stream" } });
}

/** Starts the stub on `port` (0: any free one). `cwd` is where the scripted write goes. */
export function startOpenAiStub(options: { port?: number; cwd: string; hostname?: string }) {
	const requests: StubRequest[] = [];
	const server = Bun.serve({
		port: options.port ?? 0,
		hostname: options.hostname ?? "127.0.0.1",
		async fetch(req) {
			const url = new URL(req.url);
			const body = req.method === "POST" ? ((await req.json().catch(() => ({}))) as Record<string, unknown>) : {};
			requests.push({ path: url.pathname, authorization: req.headers.get("authorization"), model: typeof body.model === "string" ? body.model : null, body });
			if (url.pathname.endsWith("/chat/completions")) return chatCompletion(body, options.cwd);
			if (url.pathname.endsWith("/responses")) return responses(body, options.cwd);
			if (url.pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "stub-model", object: "model", owned_by: "stub" }] });
			return new Response("not found", { status: 404 });
		},
	});
	return { url: `http://${server.hostname}:${server.port}/v1`, requests, stop: () => server.stop(true) };
}

if (import.meta.main) {
	const stub = startOpenAiStub({ port: Number(process.argv[2] ?? 0), cwd: process.argv[3] ?? process.cwd() });
	console.log(stub.url);
	process.on("SIGTERM", () => {
		for (const r of stub.requests) console.error(JSON.stringify({ path: r.path, model: r.model, tools: toolsOf(r.body).map((t) => t.name), results: resultsIn(r.body) }));
		process.exit(0);
	});
}
