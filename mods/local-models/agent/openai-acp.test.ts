/**
 * The Local models agent end to end, as a turn runs it: Yard's real `yard-acp` bridge starts `openai-acp.ts`, which
 * talks to a fake OpenAI-compatible server here (`/v1/models`, streamed `/v1/chat/completions`). Each test scripts
 * what the server answers and reads what the bridge prints, the lines the runner turns into a chat's events.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";

const ROOT = join(import.meta.dir, "..", "..", "..");
const BRIDGE = join(ROOT, "docker", "box", "yard-acp.ts");
const AGENT = join(import.meta.dir, "openai-acp.ts");
/** In a box the SDK is in /opt/yard/node_modules; here, the runner's. */
const NODE_PATH = join(ROOT, "apps", "runner", "node_modules");

interface Request {
	path: string;
	auth: string | null;
	body: { model?: string; messages?: { role: string; content: string | null; tool_call_id?: string; tool_calls?: unknown[] }[]; tools?: unknown[]; stream?: boolean } | null;
}
type Answer = (req: Request) => Response;

let server: ReturnType<typeof Bun.serve>;
let scratch: string;
let work: string;
let requests: Request[] = [];
let answers: Answer[] = [];
let models = ["qwen3:8b", "llama3.2:3b"];

const sse = (chunks: unknown[]) => new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
/** A streamed answer: text in pieces, then the usage. */
const says = (...pieces: string[]): Answer => () =>
	sse([...pieces.map((content) => ({ choices: [{ index: 0, delta: { content }, finish_reason: null }] })), { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }, { choices: [], usage: { prompt_tokens: 120, completion_tokens: 8 } }]);
/** A streamed tool call, its arguments split across chunks as servers send them. */
const calls = (name: string, args: Record<string, unknown>): Answer => () => {
	const json = JSON.stringify(args);
	const half = Math.floor(json.length / 2);
	return sse([
		{ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: `call_${name}`, type: "function", function: { name, arguments: json.slice(0, half) } }] }, finish_reason: null }] },
		{ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: json.slice(half) } }] }, finish_reason: "tool_calls" }] },
		{ choices: [], usage: { prompt_tokens: 100, completion_tokens: 20 } },
	]);
};

/** Runs one turn through the bridge, as the runner does. */
async function turn(prompt: string, flags: string[] = [], env: Record<string, string> = {}) {
	const proc = Bun.spawn(["bun", BRIDGE, "--key-env", "OPENAI_COMPAT_KEY", ...flags, "--", "bun", AGENT], {
		cwd: work,
		stdin: new Blob([prompt]),
		stdout: "pipe",
		stderr: "pipe",
		env: { PATH: process.env.PATH!, HOME: scratch, NODE_PATH, OPENAI_COMPAT_URL: `http://127.0.0.1:${server.port}/v1/`, OPENAI_ACP_DIR: join(scratch, "sessions"), ...env },
	});
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	const lines = out.trim() ? out.trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>) : [];
	return { code: proc.exitCode, lines, err, text: lines.flatMap((l) => (l.type === "text" ? [l.text as string] : [])).join(""), of: (type: string) => lines.filter((l) => l.type === type) };
}

beforeAll(() => {
	scratch = mkdtempSync(join(tmpdir(), "openai-acp-"));
	server = Bun.serve({
		port: 0,
		async fetch(req) {
			const url = new URL(req.url);
			const request: Request = { path: url.pathname, auth: req.headers.get("authorization"), body: req.method === "POST" ? await req.json() : null };
			requests.push(request);
			if (url.pathname === "/v1/models") return Response.json({ object: "list", data: models.map((id) => ({ id, object: "model", owned_by: "local", ...(id === "qwen3:8b" ? { max_model_len: 32768 } : {}) })) });
			if (url.pathname === "/v1/chat/completions") {
				const answer = answers.shift();
				return answer ? answer(request) : Response.json({ error: { message: "the test scripted no answer" } }, { status: 500 });
			}
			return new Response("not found", { status: 404 });
		},
	});
});
afterAll(() => {
	server.stop(true);
	rmSync(scratch, { recursive: true, force: true });
});
beforeEach(() => {
	requests = [];
	answers = [];
	models = ["qwen3:8b", "llama3.2:3b"];
	work = join(scratch, `work-${crypto.randomUUID().slice(0, 8)}`);
	mkdirSync(work, { recursive: true });
});

const chats = () => requests.filter((r) => r.path === "/v1/chat/completions");

describe("the Local models agent through yard-acp", () => {
	test("streams the model's text, says its model and usage, and stops on stop", async () => {
		answers = [says("Hel", "lo ", "there")];
		const r = await turn("Say hello");
		expect(r.code).toBe(0);
		expect(r.text).toBe("Hello there");
		expect(r.of("session")[0]).toMatchObject({ model: "qwen3:8b" });
		expect(r.of("usage")[0]).toMatchObject({ used: 128, size: 32768 });
		expect(r.of("stop")[0]).toMatchObject({ stopReason: "end_turn", tokens: { inputTokens: 120, outputTokens: 8 } });
		const [chat] = chats();
		expect(chat!.body).toMatchObject({ model: "qwen3:8b", stream: true });
		expect(chat!.body!.tools!.length).toBe(5);
		expect(chat!.body!.messages!.at(-1)).toEqual({ role: "user", content: "Say hello" });
		expect(chat!.auth).toBeNull();
	});

	test("asks for the model the turn names when the server has it", async () => {
		answers = [says("ok")];
		const r = await turn("hi", ["--model", "llama3.2:3b"]);
		expect(r.of("session")[0]).toMatchObject({ model: "llama3.2:3b" });
		expect(chats()[0]!.body!.model).toBe("llama3.2:3b");
	});

	test("runs a tool call in the working folder, reports it, and gives the model its answer", async () => {
		answers = [calls("write_file", { path: "notes/plan.md", content: "# Plan\n" }), calls("run_command", { command: "cat notes/plan.md" }), says("Wrote the plan.")];
		const r = await turn("Write a plan");
		expect(r.code).toBe(0);
		expect(readFileSync(join(work, "notes", "plan.md"), "utf8")).toBe("# Plan\n");
		const tools = r.of("tool");
		expect(tools.some((l) => l.status === "completed" && JSON.stringify(l).includes("notes/plan.md"))).toBe(true);
		expect(r.of("permission").length).toBe(2);
		const third = chats()[2]!.body!.messages!;
		expect(third.filter((m) => m.role === "tool").map((m) => m.content)).toEqual(["wrote notes/plan.md", "exit 0\n# Plan\n"]);
		expect(third.find((m) => m.role === "assistant")?.tool_calls?.length).toBe(1);
		expect(r.text).toBe("Wrote the plan.");
		expect(r.of("stop")[0]).toMatchObject({ stopReason: "end_turn", tokens: { inputTokens: 320, outputTokens: 48 } });
	});

	test("edits a file once, and never reaches outside the working folder", async () => {
		writeFileSync(join(work, "a.txt"), "one two three");
		writeFileSync(join(scratch, "secret.txt"), "not yours");
		answers = [calls("edit_file", { path: "a.txt", old_text: "two", new_text: "2" }), calls("read_file", { path: "../secret.txt" }), calls("list_files", {}), says("done")];
		const r = await turn("Edit");
		expect(readFileSync(join(work, "a.txt"), "utf8")).toBe("one 2 three");
		const answered = chats()[3]!.body!.messages!.filter((m) => m.role === "tool").map((m) => m.content);
		expect(answered[0]).toBe("edited a.txt");
		expect(answered[1]).toContain("outside the working folder");
		expect(answered[1]).not.toContain("not yours");
		expect(answered[2]).toBe("a.txt");
		expect(r.of("tool").some((l) => l.status === "failed")).toBe(true);
	});

	test("a model that takes no tools answers as a chat", async () => {
		answers = [() => Response.json({ error: { message: "registry.ollama.ai/library/gemma:2b does not support tools" } }, { status: 400 }), says("Just chatting.")];
		const r = await turn("Hi");
		expect(r.code).toBe(0);
		expect(r.text).toBe("Just chatting.");
		const [first, second] = chats();
		expect(first!.body!.tools).toBeDefined();
		expect(second!.body!.tools).toBeUndefined();
	});

	test("sends the key when there is one, and says plainly when the server refuses it", async () => {
		answers = [says("ok")];
		await turn("hi", [], { OPENAI_COMPAT_KEY: "sk-local-test" });
		expect(chats()[0]!.auth).toBe("Bearer sk-local-test");
		answers = [() => new Response("bad key", { status: 401 })];
		const r = await turn("hi", [], { OPENAI_COMPAT_KEY: "wrong" });
		expect(r.code).not.toBe(0);
		expect(JSON.stringify(r.of("error"))).toContain("refused the key");
		expect(JSON.stringify(r.lines) + r.err).not.toContain("wrong");
	});

	test("a later turn loads the session and the model sees the conversation", async () => {
		answers = [says("I am a local model.")];
		const first = await turn("Who are you?");
		const id = first.of("session")[0]!.id as string;
		answers = [says("As I said.")];
		const second = await turn("Again?", ["--resume", id]);
		expect(second.text).toBe("As I said.");
		const messages = chats()[1]!.body!.messages!.map((m) => `${m.role}: ${m.content}`);
		expect(messages.slice(1)).toEqual(["user: Who are you?", "assistant: I am a local model.", "user: Again?"]);
		expect(existsSync(join(scratch, "sessions", `${id}.json`))).toBe(true);
	});

	test("a server with no models says so", async () => {
		models = [];
		const r = await turn("hi");
		expect(r.code).not.toBe(0);
		expect(JSON.stringify(r.of("error"))).toContain("no models");
	});
});
