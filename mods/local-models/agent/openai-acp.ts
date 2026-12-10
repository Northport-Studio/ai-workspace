#!/usr/bin/env bun
/**
 * An ACP agent over any OpenAI-compatible server (Ollama, LM Studio, llama.cpp, vLLM): what the Local models mod runs
 * through `yard-acp` in the workspace's box. Each prompt is a chat loop on `POST <base>/v1/chat/completions`
 * (streamed): the model's text goes out as it comes, and each tool call it makes is reported, run in the working
 * folder, and answered, until it stops calling tools.
 *
 * Tools: read_file, write_file, edit_file, run_command and list_files, all inside the folder the session was made in.
 * A model or server that takes no tools (a 400 that names them, or OPENAI_COMPAT_TOOLS=0) answers as a chat only.
 *
 * Environment:
 *   OPENAI_COMPAT_URL     the server, `http://localhost:11434` (a trailing `/v1` is fine)
 *   OPENAI_COMPAT_KEY     sent as a bearer token when set
 *   OPENAI_COMPAT_MODEL   the model when the session asks for none (else the server's first)
 *   OPENAI_COMPAT_TOOLS   `0`: never offer tools
 *   OPENAI_ACP_DIR        where sessions are kept, so a later turn loads them (default ~/.openai-acp)
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";

/** The most model calls one prompt makes before it stops. */
export const MAX_STEPS = 40;
/** The most a tool answers the model with, in characters. */
const MAX_TOOL_OUTPUT = 30_000;
const RUN_TIMEOUT_S = 120;
const MAX_LIST = 500;

export interface ChatMessage {
	role: "system" | "user" | "assistant" | "tool";
	content: string | null;
	tool_calls?: ToolCall[];
	tool_call_id?: string;
}
interface ToolCall {
	id: string;
	type: "function";
	function: { name: string; arguments: string };
}
interface Session {
	cwd: string;
	model: string;
	models: string[];
	contextSize: number | null;
	tools: boolean;
	messages: ChatMessage[];
}

/** The server's base, without `/v1` or a trailing slash. */
export const serverBase = (url: string) => url.trim().replace(/\/+$/, "").replace(/\/v1$/, "");

const env = process.env;
const base = () => {
	if (!env.OPENAI_COMPAT_URL) throw new acp.RequestError(-32603, "No server address: set it on the Local models mod's setup page.");
	return serverBase(env.OPENAI_COMPAT_URL.includes("://") ? env.OPENAI_COMPAT_URL : `http://${env.OPENAI_COMPAT_URL}`);
};
const headers = (): Record<string, string> => ({ "content-type": "application/json", ...(env.OPENAI_COMPAT_KEY ? { authorization: `Bearer ${env.OPENAI_COMPAT_KEY}` } : {}) });

const dir = env.OPENAI_ACP_DIR ?? join(homedir(), ".openai-acp");
const sessionFile = (id: string) => join(dir, `${id.replace(/[^\w-]/g, "")}.json`);
const sessions = new Map<string, Session>();
const save = (id: string, s: Session) => {
	mkdirSync(dir, { recursive: true });
	writeFileSync(sessionFile(id), JSON.stringify(s));
};
const running = new Map<string, AbortController>();

async function serverFailure(res: Response): Promise<acp.RequestError> {
	const text = (await res.text().catch(() => "")).slice(0, 400);
	const why = res.status === 401 || res.status === 403 ? "refused the key (OPENAI_COMPAT_KEY): set the right one on the mod's setup page" : `answered ${res.status}`;
	return new acp.RequestError(-32603, `The model server at ${base()} ${why}${text ? `: ${text}` : ""}`);
}

/** The server's models, and the context size it states for each when it states one (vLLM, llama.cpp). */
async function listModels(): Promise<{ id: string; context: number | null }[]> {
	let res: Response;
	try {
		res = await fetch(`${base()}/v1/models`, { headers: headers(), signal: AbortSignal.timeout(15_000) });
	} catch (err) {
		throw new acp.RequestError(-32603, `Could not reach the model server at ${base()}: ${err instanceof Error ? err.message : String(err)}`);
	}
	if (!res.ok) throw await serverFailure(res);
	const body = (await res.json()) as { data?: { id: string; max_model_len?: number; meta?: { n_ctx_train?: number } }[] };
	return (body.data ?? []).map((m) => ({ id: m.id, context: m.max_model_len ?? m.meta?.n_ctx_train ?? null }));
}

const configOptions = (s: Session): acp.SessionConfigOption[] => [{ id: "model", name: "Model", category: "model", type: "select", currentValue: s.model, options: s.models.map((m) => ({ value: m, name: m })) }];

// --- Tools -------------------------------------------------------------------------------------------------------

const TOOLS = [
	{ name: "read_file", description: "Read a text file in the working folder.", parameters: { type: "object", properties: { path: { type: "string", description: "Relative to the working folder" } }, required: ["path"] } },
	{ name: "write_file", description: "Write a whole file in the working folder, making its folders. Overwrites.", parameters: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
	{ name: "edit_file", description: "Replace old_text, which must occur exactly once in the file, with new_text.", parameters: { type: "object", properties: { path: { type: "string" }, old_text: { type: "string" }, new_text: { type: "string" } }, required: ["path", "old_text", "new_text"] } },
	{ name: "run_command", description: "Run a shell command in the working folder and get its exit code and output.", parameters: { type: "object", properties: { command: { type: "string" } }, required: ["command"] } },
	{ name: "list_files", description: "List the files under a folder of the working folder (default: all of it), skipping .git and node_modules.", parameters: { type: "object", properties: { path: { type: "string" } } } },
] as const;
type ToolName = (typeof TOOLS)[number]["name"];
const KINDS: Record<ToolName, acp.ToolKind> = { read_file: "read", write_file: "edit", edit_file: "edit", run_command: "execute", list_files: "search" };
/** Tools that change something ask first; reading does not. */
const ASKS: ReadonlySet<string> = new Set(["write_file", "edit_file", "run_command"]);

/** A path inside `cwd`, or an error: never outside it, through `..`, an absolute path or a link. */
export function inside(cwd: string, path: unknown): string {
	if (typeof path !== "string" || !path) throw new Error("path is required");
	const root = realpathSync(cwd);
	const full = resolve(root, path);
	let real = full;
	// The nearest part that exists, resolved, so a link cannot lead out.
	for (let at = full; ; at = dirname(at)) {
		if (existsSync(at)) {
			real = join(realpathSync(at), relative(at, full));
			break;
		}
		if (dirname(at) === at) break;
	}
	const rel = relative(root, real);
	if (rel.startsWith("..") || isAbsolute(rel)) throw new Error(`${path} is outside the working folder`);
	return real;
}

const clip = (text: string) => (text.length > MAX_TOOL_OUTPUT ? `${text.slice(0, MAX_TOOL_OUTPUT)}\n… (${text.length - MAX_TOOL_OUTPUT} more characters)` : text);

function runCommand(command: string, cwd: string, signal: AbortSignal): Promise<string> {
	return new Promise((done) => {
		const child = spawn("bash", ["-lc", command], { cwd, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
		let out = "";
		const add = (chunk: Buffer) => {
			if (out.length < MAX_TOOL_OUTPUT * 2) out += chunk.toString();
		};
		child.stdout.on("data", add);
		child.stderr.on("data", add);
		const stop = () => child.kill("SIGTERM");
		const timer = setTimeout(stop, RUN_TIMEOUT_S * 1000);
		signal.addEventListener("abort", stop, { once: true });
		child.on("close", (code, sig) => {
			clearTimeout(timer);
			signal.removeEventListener("abort", stop);
			done(clip(`exit ${code ?? sig}\n${out}`));
		});
		child.on("error", (err) => done(`could not run: ${err.message}`));
	});
}

async function listFiles(root: string, cwd: string): Promise<string> {
	const found: string[] = [];
	const walk = async (at: string) => {
		for (const entry of await readdir(at, { withFileTypes: true })) {
			if (found.length >= MAX_LIST) return;
			if (entry.name === ".git" || entry.name === "node_modules") continue;
			const path = join(at, entry.name);
			if (entry.isDirectory()) await walk(path);
			else found.push(relative(cwd, path));
		}
	};
	await walk(root);
	return found.length ? found.sort().join("\n") + (found.length >= MAX_LIST ? `\n… (stopped at ${MAX_LIST})` : "") : "(no files)";
}

/** Runs one tool call and answers what the model is told. Throws when it failed. */
export async function runTool(name: string, args: Record<string, unknown>, cwd: string, signal: AbortSignal): Promise<string> {
	const root = realpathSync(cwd);
	switch (name) {
		case "read_file":
			return clip(await readFile(inside(cwd, args.path), "utf8"));
		case "write_file": {
			const path = inside(cwd, args.path);
			await mkdir(dirname(path), { recursive: true });
			await writeFile(path, String(args.content ?? ""));
			return `wrote ${relative(root, path)}`;
		}
		case "edit_file": {
			const path = inside(cwd, args.path);
			const text = await readFile(path, "utf8");
			const old = String(args.old_text ?? "");
			if (!old) throw new Error("old_text is required");
			const count = text.split(old).length - 1;
			if (count !== 1) throw new Error(count ? `old_text occurs ${count} times: give more of it` : "old_text is not in the file");
			await writeFile(path, text.replace(old, () => String(args.new_text ?? "")));
			return `edited ${relative(root, path)}`;
		}
		case "run_command":
			if (typeof args.command !== "string" || !args.command) throw new Error("command is required");
			return runCommand(args.command, root, signal);
		case "list_files":
			return listFiles(args.path ? inside(cwd, args.path) : root, root);
		default:
			throw new Error(`no tool ${name}`);
	}
}

const titleOf = (name: string, args: Record<string, unknown>) => {
	if (name === "run_command") return `Run ${String(args.command ?? "").slice(0, 120)}`;
	if (name === "list_files") return `List ${String(args.path ?? ".")}`;
	const verb = name === "read_file" ? "Read" : name === "write_file" ? "Write" : "Edit";
	return `${verb} ${String(args.path ?? "")}`;
};

// --- The model ---------------------------------------------------------------------------------------------------

interface Step {
	text: string;
	calls: ToolCall[];
	finish: string | null;
	usage: { prompt_tokens?: number; completion_tokens?: number } | null;
}

/** One call to the model, streamed: text and thoughts go out through `say` as they come. */
async function complete(s: Session, signal: AbortSignal, say: (text: string, thought: boolean) => Promise<void>): Promise<Step> {
	const ask = (tools: boolean) =>
		fetch(`${base()}/v1/chat/completions`, {
			method: "POST",
			headers: headers(),
			signal,
			body: JSON.stringify({ model: s.model, messages: s.messages, stream: true, stream_options: { include_usage: true }, ...(tools ? { tools: TOOLS.map((t) => ({ type: "function", function: t })) } : {}) }),
		});
	let res = await ask(s.tools);
	if (!res.ok && s.tools && (res.status === 400 || res.status === 422)) {
		const text = await res.text().catch(() => "");
		if (!/tool|function/i.test(text)) throw new acp.RequestError(-32603, `The model server answered ${res.status}: ${text.slice(0, 400)}`);
		// This model takes no tools: a chat only, from now on in this session.
		s.tools = false;
		res = await ask(false);
	}
	if (!res.ok) throw await serverFailure(res);

	const step: Step = { text: "", calls: [], finish: null, usage: null };
	const take = async (choice: { delta?: Delta; message?: Delta; finish_reason?: string | null } | undefined) => {
		const delta = choice?.delta ?? choice?.message;
		if (!delta) return;
		const thought = delta.reasoning_content ?? delta.reasoning;
		if (thought) await say(thought, true);
		if (delta.content) {
			step.text += delta.content;
			await say(delta.content, false);
		}
		for (const [i, call] of (delta.tool_calls ?? []).entries()) {
			const at = call.index ?? i;
			const known = (step.calls[at] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
			if (call.id) known.id = call.id;
			if (call.function?.name) known.function.name += call.function.name;
			if (call.function?.arguments) known.function.arguments += typeof call.function.arguments === "string" ? call.function.arguments : JSON.stringify(call.function.arguments);
		}
		if (choice?.finish_reason) step.finish = choice.finish_reason;
	};

	if (!(res.headers.get("content-type") ?? "").includes("text/event-stream")) {
		// A server that does not stream answers the whole message at once.
		const body = (await res.json()) as Chunk;
		await take(body.choices?.[0]);
		step.usage = body.usage ?? null;
	} else {
		const decoder = new TextDecoder();
		let buffer = "";
		for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
			buffer += decoder.decode(bytes, { stream: true });
			let end: number;
			while ((end = buffer.indexOf("\n")) >= 0) {
				const line = buffer.slice(0, end).trim();
				buffer = buffer.slice(end + 1);
				if (!line.startsWith("data:")) continue;
				const data = line.slice(5).trim();
				if (data === "[DONE]") continue;
				const chunk = JSON.parse(data) as Chunk;
				if (chunk.usage) step.usage = chunk.usage;
				await take(chunk.choices?.[0]);
			}
		}
	}
	step.calls = step.calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${i}_${crypto.randomUUID().slice(0, 8)}` }));
	return step;
}
interface Delta {
	content?: string | null;
	reasoning_content?: string;
	reasoning?: string;
	tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string | object } }[];
}
interface Chunk {
	choices?: { delta?: Delta; message?: Delta; finish_reason?: string | null }[];
	usage?: { prompt_tokens?: number; completion_tokens?: number };
}

const SYSTEM = (cwd: string, tools: boolean) =>
	tools
		? `You are a coding agent working in ${cwd}. Use the tools to read, change and run what is there; paths are relative to that folder. Do the work, then say briefly what you did.`
		: `You are a helpful assistant for a software project in ${cwd}. You cannot read or change files here: answer from what you are told.`;

const promptText = (blocks: acp.ContentBlock[]) =>
	blocks
		.map((b) => {
			if (b.type === "text") return b.text;
			if (b.type === "resource_link") return `[${b.name}](${b.uri})`;
			if (b.type === "resource" && "text" in b.resource) return `${b.resource.uri}:\n${b.resource.text}`;
			return "";
		})
		.filter(Boolean)
		.join("\n\n");

// --- ACP ---------------------------------------------------------------------------------------------------------

async function newSession(cwd: string): Promise<Session> {
	const models = await listModels();
	const wanted = env.OPENAI_COMPAT_MODEL;
	const model = wanted && (!models.length || models.some((m) => m.id === wanted)) ? wanted : models[0]?.id;
	if (!model) throw new acp.RequestError(-32603, `The model server at ${base()} has no models: pull or load one first.`);
	const tools = env.OPENAI_COMPAT_TOOLS !== "0";
	return { cwd, model, models: models.length ? models.map((m) => m.id) : [model], contextSize: models.find((m) => m.id === model)?.context ?? null, tools, messages: [{ role: "system", content: SYSTEM(cwd, tools) }] };
}

const app = acp
	.agent({ name: "openai-acp" })
	.onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: { loadSession: true, promptCapabilities: { embeddedContext: true } }, authMethods: [] }))
	.onRequest(acp.methods.agent.session.new, async ({ params }) => {
		const sessionId = `oa-${crypto.randomUUID()}`;
		const s = await newSession(params.cwd);
		sessions.set(sessionId, s);
		save(sessionId, s);
		return { sessionId, configOptions: configOptions(s) };
	})
	.onRequest(acp.methods.agent.session.load, async ({ params, client }) => {
		if (!existsSync(sessionFile(params.sessionId))) throw new acp.RequestError(-32002, "Session not found");
		const s = JSON.parse(readFileSync(sessionFile(params.sessionId), "utf8")) as Session;
		s.cwd = params.cwd;
		sessions.set(params.sessionId, s);
		// As the protocol asks: the conversation again, before answering.
		for (const m of s.messages) {
			if (!m.content || (m.role !== "user" && m.role !== "assistant")) continue;
			await client.notify("session/update", { sessionId: params.sessionId, update: { sessionUpdate: m.role === "user" ? "user_message_chunk" : "agent_message_chunk", content: { type: "text", text: m.content } } });
		}
		return { configOptions: configOptions(s) };
	})
	.onRequest(acp.methods.agent.session.setConfigOption, ({ params }) => {
		const s = sessions.get(params.sessionId);
		if (!s) throw new acp.RequestError(-32002, "Session not found");
		if (params.configId === "model") {
			s.model = String(params.value);
			save(params.sessionId, s);
		}
		return { configOptions: configOptions(s) };
	})
	.onNotification(acp.methods.agent.session.cancel, ({ params }) => running.get(params.sessionId)?.abort())
	.onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
		const { sessionId } = params;
		const s = sessions.get(sessionId);
		if (!s) throw new acp.RequestError(-32002, "Session not found");
		const update = (u: acp.SessionUpdate) => client.notify("session/update", { sessionId, update: u });
		const abort = new AbortController();
		running.set(sessionId, abort);
		s.messages.push({ role: "user", content: promptText(params.prompt) });
		const usage = { inputTokens: 0, outputTokens: 0 };
		const done = (stopReason: acp.StopReason) => {
			running.delete(sessionId);
			save(sessionId, s);
			return { stopReason, usage: { ...usage, totalTokens: usage.inputTokens + usage.outputTokens } };
		};
		try {
			for (let step = 0; step < MAX_STEPS; step++) {
				const said = await complete(s, abort.signal, (text, thought) => update({ sessionUpdate: thought ? "agent_thought_chunk" : "agent_message_chunk", content: { type: "text", text } }));
				if (said.usage) {
					usage.inputTokens += said.usage.prompt_tokens ?? 0;
					usage.outputTokens += said.usage.completion_tokens ?? 0;
					if (s.contextSize) await update({ sessionUpdate: "usage_update", used: (said.usage.prompt_tokens ?? 0) + (said.usage.completion_tokens ?? 0), size: s.contextSize });
				}
				s.messages.push({ role: "assistant", content: said.text || null, ...(said.calls.length ? { tool_calls: said.calls } : {}) });
				if (!said.calls.length) return done(said.finish === "length" ? "max_tokens" : "end_turn");

				for (const call of said.calls) {
					const name = call.function.name;
					let args: Record<string, unknown> = {};
					let answer: string;
					try {
						args = call.function.arguments ? (JSON.parse(call.function.arguments) as Record<string, unknown>) : {};
					} catch {
						args = {};
					}
					const toolCallId = call.id;
					const kind = KINDS[name as ToolName] ?? "other";
					const path = typeof args.path === "string" ? args.path : undefined;
					await update({ sessionUpdate: "tool_call", toolCallId, title: titleOf(name, args), kind, status: "pending", rawInput: args, ...(path ? { locations: [{ path: join(s.cwd, path) }] } : {}) });
					let allowed = true;
					if (ASKS.has(name)) {
						const choice = await client.request("session/request_permission", { sessionId, toolCall: { toolCallId }, options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }, { optionId: "reject", name: "Reject", kind: "reject_once" }] });
						allowed = choice.outcome.outcome === "selected" && choice.outcome.optionId === "allow";
					}
					let ok = false;
					if (!allowed) answer = "The person declined this tool call.";
					else {
						await update({ sessionUpdate: "tool_call_update", toolCallId, status: "in_progress" });
						try {
							answer = await runTool(name, args, s.cwd, abort.signal);
							ok = true;
						} catch (err) {
							answer = `error: ${err instanceof Error ? err.message : String(err)}`;
						}
					}
					await update({ sessionUpdate: "tool_call_update", toolCallId, status: ok ? "completed" : "failed", content: [{ type: "content", content: { type: "text", text: answer } }] });
					s.messages.push({ role: "tool", tool_call_id: toolCallId, content: answer });
					if (abort.signal.aborted) return done("cancelled");
				}
			}
			return done("max_turn_requests");
		} catch (err) {
			if (abort.signal.aborted) return done("cancelled");
			running.delete(sessionId);
			save(sessionId, s);
			throw err;
		}
	});

if (import.meta.main) {
	const connection = app.connect(acp.ndJsonStream(Writable.toWeb(process.stdout) as WritableStream<Uint8Array>, Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>));
	await connection.closed;
	process.exit(0);
}
