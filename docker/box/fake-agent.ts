#!/usr/bin/env bun
/**
 * A scripted agent for tests and demos. It reads the prompt from stdin and
 * prints Claude Code's stream-json events, so the rest of the system cannot
 * tell it from the real CLI.
 *
 * It recognises the mode marker Yard puts at the top of every prompt
 * (`<!-- yard:mode=… -->`) and behaves sensibly for each, and it obeys
 * explicit directives anywhere in the prompt, one per line:
 *
 *   @@say <text>                 reply with this text
 *   @@write <path>               write a file; content follows until @@end
 *   @@append <path> <text>       append a line to a file
 *   @@todo a | b | c             announce a plan
 *   @@step <n>                   mark the first n plan items done
 *   @@run <command>              run a shell command
 *   @@yard <args>                run the box's `yard` command, and say its exit code and output
 *   @@bg <command>               start a shell command in the background and leave it running (output in
 *                                `.yard/bg/<n>.log`); the turn ends without waiting for it
 *   @@ask <question> | a | b     ask the user (ends the turn)
 *   @@sleep <ms>                 wait
 *   @@fail <message>             end the turn with an error
 *   @@oom                        die as the kernel ends a CLI for memory: SIGKILL, with the box's oom_kill count
 *                                raised (the process driver's stand-in cgroup, `$YARD_OOM_CGROUP`)
 *   @@sigkill                    die of SIGKILL with no memory kill (stopped from outside)
 *   @@history                    reply with the earlier messages the prompt carries (`<conversation>`)
 *   @@authfail                   fail as if the account were signed out
 *   @@usagelimit [seconds]       fail as if the account ran out of usage (resetting in that many seconds)
 *   @@usagelimitonce <flag> [s]  the same, the first time only: it leaves the file <flag> behind and goes on next time
 *   @@failonce <flag> <message>  fail the first time only (as above)
 *   @@limits <5h %> <week %>     report plan limits as Claude Code's rate_limit_event does
 *   @@mcp                        list the tools of the MCP servers it was started with (`--mcp-config`, as Claude Code)
 *   @@mcpcall <server> <tool> <json>  call one MCP tool and say what it answered
 *   @@subagent <description> | <ms> [| background]
 *                                hand work to a subagent that runs a step for <ms> and answers; in the
 *                                background the turn goes on and takes a second turn once it is done
 *
 * Started with `--input-format stream-json` (as the runner starts Claude
 * Code), it reads the prompt as a `user` line, honours `stop_task` control
 * requests while it runs, and exits only once stdin is closed. Further
 * `user` lines written while it works are answered before its `result`
 * (`Steered: <text>`), with the `command_lifecycle` lines Claude Code prints
 * for a message that carries a uuid.
 */
import { spawn } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const streamInput = process.argv.includes("--input-format");
/** Task id → stops that subagent. */
const stoppers = new Map<string, () => void>();
let inputClosed: Promise<void> = Promise.resolve();
/** User messages written into the turn after the prompt, not answered yet. */
const steered: { uuid?: string; text: string }[] = [];
let steeredArrived: () => void = () => {};

async function readStreamInput(): Promise<string> {
	let first: (text: string) => void = () => {};
	const prompt = new Promise<string>((resolve) => (first = resolve));
	let gotPrompt = false;
	const onLine = (line: string) => {
		let msg: { type?: string; uuid?: string; message?: { content?: unknown }; request_id?: string; request?: { subtype?: string; task_id?: string } };
		try {
			msg = JSON.parse(line);
		} catch {
			return;
		}
		const content = msg.message?.content;
		const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((b: { text?: string }) => b.text ?? "").join("") : "";
		if (msg.type === "user" && !gotPrompt) {
			gotPrompt = true;
			first(text);
		} else if (msg.type === "user") {
			steered.push({ uuid: msg.uuid, text });
			const uuid = msg.uuid;
			// Later, as the stop answer is: the prompt may still be on its way to the script below.
			if (uuid) setTimeout(() => emit({ type: "command_lifecycle", command_uuid: uuid, state: "queued", session_id: session }), 0);
			steeredArrived();
		} else if (msg.type === "control_request" && msg.request?.subtype === "stop_task") {
			const stop = stoppers.get(msg.request.task_id ?? "");
			stop?.();
			// After the task's own events, as Claude Code answers.
			setTimeout(() => emit(stop ? { type: "control_response", response: { subtype: "success", request_id: msg.request_id, response: {} } } : { type: "control_response", response: { subtype: "error", request_id: msg.request_id, error: "No such task" } }), 5);
		}
	};
	inputClosed = (async () => {
		const decoder = new TextDecoder();
		let buffer = "";
		for await (const chunk of Bun.stdin.stream()) {
			buffer += decoder.decode(chunk, { stream: true });
			let nl: number;
			while ((nl = buffer.indexOf("\n")) !== -1) {
				onLine(buffer.slice(0, nl));
				buffer = buffer.slice(nl + 1);
			}
		}
		if (buffer.trim()) onLine(buffer);
		if (!gotPrompt) first("");
	})();
	return prompt;
}

const prompt = streamInput ? await readStreamInput() : await Bun.stdin.text();
const session = process.argv.includes("--resume") ? process.argv[process.argv.indexOf("--resume") + 1]! : `fake-${Date.now().toString(36)}`;
const delay = Number(process.env.FAKE_AGENT_DELAY_MS ?? 15);
let tool = 0;

const emit = (obj: unknown) => process.stdout.write(`${JSON.stringify(obj)}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// `@@signedin` makes the turn need an account, as a real CLI always does.
if (process.env.FAKE_AGENT_REQUIRE_CREDS === "1" || /^@@signedin\b/m.test(prompt)) {
	const creds = process.env.FAKE_AGENT_CREDS;
	if (!creds || !existsSync(join(creds, "credentials.json"))) {
		process.stderr.write("fake-agent: not signed in\n");
		emit({ type: "result", subtype: "error", is_error: true, result: "fake-agent: not signed in", session_id: session });
		await inputClosed;
		process.exit(1);
	}
	// A real CLI refreshes its tokens as it runs; do the same so the round trip is exercised.
	writeFileSync(join(creds, "credentials.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(creds, "credentials.json"), "utf8")), refreshedAt: Date.now() }));
}

emit({ type: "system", subtype: "init", cwd: process.cwd(), session_id: session, model: "fake", permissionMode: "bypassPermissions" });

async function say(text: string) {
	for (const word of text.split(/(?<=\s)/)) {
		emit({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: word } }, session_id: session });
		if (delay) await sleep(delay);
	}
	emit({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] }, session_id: session });
}

async function useTool(name: string, input: Record<string, unknown>, run: () => string | void | Promise<string | void> = () => {}) {
	const id = `toolu_fake_${++tool}`;
	emit({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] }, session_id: session });
	if (delay) await sleep(delay);
	let content = "ok";
	let isError = false;
	try {
		content = (await run()) ?? "ok";
	} catch (err) {
		content = String(err);
		isError = true;
	}
	emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }] }, session_id: session });
}

const write = (path: string, content: string) =>
	useTool("Write", { file_path: path, content }, () => {
		mkdirSync(dirname(path) || ".", { recursive: true });
		writeFileSync(path, content);
	});

/** The box's `yard` command: the one beside this file (the box's tools), else the PATH's. Null without a box session. */
const yardCli: string[] | null = !process.env.YARD_BOX_SESSION || !process.env.YARD_RUN_DIR ? null : existsSync(join(import.meta.dir, "yard.ts")) ? ["bun", join(import.meta.dir, "yard.ts")] : Bun.which("yard") ? ["yard"] : null;

/** Runs `yard <args>`; its exit code and what it printed. */
async function yard(...args: string[]): Promise<{ code: number; out: string; err: string }> {
	const proc = Bun.spawn([...yardCli!, ...args], { stdout: "pipe", stderr: "pipe" });
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	return { code: await proc.exited, out, err };
}

/**
 * Ticks (`["tick", …flags]`) or opens (`["open", "<reason>"]`) the criterion with this text through `yard criteria`,
 * as a Bash tool use. False when the CLI is not there or it did not work.
 */
async function viaCli(text: string, action: string[]): Promise<boolean> {
	if (!yardCli) return false;
	const list = await yard("criteria", "--json").catch(() => null);
	let index: number | undefined;
	try {
		index = JSON.parse(list?.out ?? "").data?.items?.find((item: { text: string }) => item.text === text)?.index;
	} catch {
		return false;
	}
	if (!index) return false;
	const [verb, ...rest] = action;
	const argv = ["criteria", verb!, String(index), ...rest];
	let ok = false;
	await useTool("Bash", { command: `yard ${argv.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(" ")}` }, async () => {
		const res = await yard(...argv);
		ok = res.code === 0;
		return res.out;
	});
	return ok;
}

let todos: string[] = [];
const plan = (done: number) =>
	useTool("TodoWrite", { todos: todos.map((content, i) => ({ content, status: i < done ? "completed" : i === done ? "in_progress" : "pending", activeForm: content })) });

const sh = (command: string) =>
	useTool("Bash", { command }, () => {
		const res = Bun.spawnSync(["sh", "-c", command], { stdout: "pipe", stderr: "pipe" });
		if (res.exitCode !== 0) throw new Error(res.stderr.toString() || `exit ${res.exitCode}`);
		return res.stdout.toString();
	});

/** Like a `run_in_background` Bash call whose process outlives the CLI: detached, its output in a file, not waited for. */
let bgCount = 0;
const bg = (command: string) =>
	useTool("Bash", { command, run_in_background: true }, () => {
		mkdirSync(".yard/bg", { recursive: true });
		const log = `.yard/bg/${++bgCount}.log`;
		const fd = openSync(log, "a");
		const child = spawn("sh", ["-c", command], { detached: true, stdio: ["ignore", fd, fd] });
		child.unref();
		closeSync(fd);
		return `Command running in background with ID: bg${bgCount}. Output is being written to: ${log}`;
	});

const result = (text: string, isError: boolean) =>
	emit({ type: "result", subtype: isError ? "error" : "success", is_error: isError, result: text, session_id: session, total_cost_usd: 0, usage: { input_tokens: prompt.length >> 2, output_tokens: 64 } });

/** Answers the messages written into the turn so far, each the way Claude Code reports it. */
async function answerSteered(): Promise<void> {
	while (steered.length) {
		const { uuid, text } = steered.shift()!;
		if (uuid) emit({ type: "command_lifecycle", command_uuid: uuid, state: "started", session_id: session });
		const message = text.match(/<message>\n?([\s\S]*?)\n?<\/message>/)?.[1] ?? text;
		await say(`Steered: ${message.trim()}`);
		if (uuid) emit({ type: "command_lifecycle", command_uuid: uuid, state: "completed", session_id: session });
	}
}

// --- MCP servers, as Claude Code takes them: `--mcp-config <json>`, with `${VAR}` from the environment ---------
type McpEntry = { type?: string; url?: string; headers?: Record<string, string>; command?: string; args?: string[]; env?: Record<string, string> };
const mcpConfig: Record<string, McpEntry> = (() => {
	const at = process.argv.indexOf("--mcp-config");
	if (at < 0) return {};
	try {
		return (JSON.parse(process.argv[at + 1] ?? "{}") as { mcpServers?: Record<string, McpEntry> }).mcpServers ?? {};
	} catch {
		return {};
	}
})();
const expand = (text: string) => text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name: string) => process.env[name] ?? "");
const expandAll = (map: Record<string, string> = {}) => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, expand(v)]));

/** One JSON-RPC exchange after `initialize`, over Streamable HTTP or a stdio process. */
async function mcpRequest(name: string, method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
	const server = mcpConfig[name];
	if (!server) throw new Error(`no MCP server ${name}`);
	const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fake-agent", version: "1" } } };
	const call = { jsonrpc: "2.0", id: 2, method, params };
	const pick = (text: string, id: number) => text.split("\n").map((l) => l.replace(/^data:\s*/, "").trim()).filter((l) => l.startsWith("{")).map((l) => JSON.parse(l) as Record<string, unknown>).find((m) => m.id === id);
	if (server.type === "http") {
		const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", ...expandAll(server.headers) };
		const post = async (msg: unknown) => (await fetch(server.url!, { method: "POST", headers, body: JSON.stringify(msg) })).text();
		await post(init);
		await post({ jsonrpc: "2.0", method: "notifications/initialized" });
		return pick(await post(call), 2) ?? {};
	}
	const child = Bun.spawn([expand(server.command ?? ""), ...(server.args ?? []).map(expand)], { stdin: "pipe", stdout: "pipe", stderr: "ignore", env: { ...process.env, ...expandAll(server.env) } });
	child.stdin.write(`${JSON.stringify(init)}\n${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n${JSON.stringify(call)}\n`);
	await child.stdin.flush();
	let text = "";
	const decoder = new TextDecoder();
	for await (const chunk of child.stdout) {
		text += decoder.decode(chunk, { stream: true });
		const found = pick(text, 2);
		if (found) {
			child.kill();
			return found;
		}
	}
	return {};
}

async function finish(text: string, isError = false): Promise<never> {
	if (!isError) await answerSteered();
	result(text, isError);
	// Like Claude Code: subagents still running in the background bring another turn once they are done.
	if (!isError && background.size) {
		const answers = await Promise.all(background);
		emit({ type: "system", subtype: "init", cwd: process.cwd(), session_id: session, model: "fake", permissionMode: "bypassPermissions" });
		await say(`Background work finished: ${answers.join("; ")}.`);
		await answerSteered();
		result("Done.", false);
	}
	// A message that came in after the result starts another turn, as it does in Claude Code.
	for (;;) {
		const next = new Promise<"message">((resolve) => (steeredArrived = () => resolve("message")));
		if (!steered.length && (await Promise.race([inputClosed.then(() => "closed" as const), next])) === "closed") break;
		await answerSteered();
		result("Done.", false);
	}
	process.exit(isError ? 1 : 0);
}

// --- subagents ---------------------------------------------------------------------
// The events Claude Code prints for one (see apps/runner/src/agent/adapters/__fixtures__/claude-subagent.jsonl).
const background = new Set<Promise<string>>();
let tasks = 0;

async function subagent(description: string, ms: number, inBackground: boolean): Promise<void> {
	const id = `toolu_fake_${++tool}`;
	const taskId = `task_fake_${++tasks}`;
	const work = `@@sleep ${ms}`;
	emit({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name: "Agent", input: { description, subagent_type: "general-purpose", prompt: work, ...(inBackground ? { run_in_background: true } : {}) } }] }, parent_tool_use_id: null, session_id: session });
	if (inBackground) emit({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: taskId, task_type: "local_agent", description }], session_id: session });
	emit({ type: "system", subtype: "task_started", task_id: taskId, tool_use_id: id, description, subagent_type: "general-purpose", is_backgrounded: inBackground, spawn_depth: 1, task_type: "local_agent", prompt: work, session_id: session });
	let stop: () => void = () => {};
	const stopped = new Promise<"stopped">((resolve) => (stop = () => resolve("stopped")));
	stoppers.set(taskId, stop);
	const started = Date.now();
	const run = (async (): Promise<string> => {
		const step = `toolu_fake_${++tool}`;
		const sub = { parent_tool_use_id: id, session_id: session };
		emit({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: `Working on: ${description}.` }] }, ...sub });
		emit({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: step, name: "Bash", input: { command: `sleep ${ms / 1000}` } }] }, ...sub });
		emit({ type: "system", subtype: "task_progress", task_id: taskId, tool_use_id: id, description: `Running sleep ${ms / 1000}`, subagent_type: "general-purpose", usage: { total_tokens: 100, tool_uses: 1, duration_ms: Date.now() - started }, last_tool_name: "Bash", session_id: session });
		const outcome = await Promise.race([sleep(ms).then(() => "done" as const), stopped]);
		stoppers.delete(taskId);
		const usage = { total_tokens: 120, tool_uses: 1, duration_ms: Date.now() - started };
		if (outcome === "stopped") {
			if (inBackground) emit({ type: "system", subtype: "background_tasks_changed", tasks: [], session_id: session });
			emit({ type: "system", subtype: "task_updated", task_id: taskId, patch: { status: "killed", end_time: Date.now() }, session_id: session });
			emit({ type: "system", subtype: "task_notification", task_id: taskId, tool_use_id: id, status: "stopped", summary: description, session_id: session });
			if (!inBackground) emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "[Request interrupted by user for tool use]", is_error: true }] }, parent_tool_use_id: null, session_id: session });
			return `${description} was stopped`;
		}
		const answer = `${description}: finished`;
		emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: step, content: "ok", is_error: false }] }, ...sub });
		emit({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: answer }] }, ...sub });
		if (inBackground) emit({ type: "system", subtype: "background_tasks_changed", tasks: [], session_id: session });
		emit({ type: "system", subtype: "task_updated", task_id: taskId, patch: { status: "completed", end_time: Date.now() }, session_id: session });
		emit({ type: "system", subtype: "task_notification", task_id: taskId, tool_use_id: id, status: "completed", summary: answer, usage, session_id: session });
		if (!inBackground) emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text: answer }], is_error: false }] }, parent_tool_use_id: null, session_id: session });
		return answer;
	})();
	if (inBackground) {
		emit({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text: `Async agent launched successfully.\nagentId: ${taskId}` }] }] }, parent_tool_use_id: null, session_id: session });
		background.add(run);
	} else await say(`The subagent says: ${await run}.`);
}

// --- naming a project (no tools, one JSON reply) ------------------------------------
// `@@name <title> | <type>/<slug>` in the instructions is the answer; `@@namefail` fails the call.
if (/<!-- yard:mode=name -->/.test(prompt)) {
	if (/@@namefail\b/.test(prompt)) await finish("fake-agent: naming failed", true);
	// Without `@@name` it has no idea, as a model with nothing to go on: the project keeps its plain name.
	const picked = prompt.match(/@@name ([^|\n]+)\|\s*(\S+)/);
	if (!picked) await finish("fake-agent: no name asked for", true);
	const answer = JSON.stringify({ title: picked[1]!.trim(), branch: picked[2]!.trim() });
	await say(answer);
	await finish(answer);
}

// --- explicit directives ---------------------------------------------------------
// When the prompt carries a new message, only that message is the script: instructions and
// history repeated around it were already acted on in an earlier turn.
const latest = prompt.match(/<message>\n?([\s\S]*?)\n?<\/message>/)?.[1];
// Told to carry on a cut-off turn in a project: the work is the spec's, as a real agent would pick it up again.
const resumedSpec = latest?.startsWith("Your previous turn was cut off") ? prompt.match(/<spec>\n?([\s\S]*?)\n?<\/spec>/)?.[1] : undefined;
const lines = (resumedSpec ?? latest ?? prompt).split("\n");
let scripted = false;
for (let i = 0; i < lines.length; i++) {
	const line = lines[i]!.trim();
	if (!line.startsWith("@@")) continue;
	scripted = true;
	const [cmd, ...restParts] = line.slice(2).split(" ");
	const rest = restParts.join(" ");
	if (cmd === "say") await say(rest);
	else if (cmd === "write") {
		const body: string[] = [];
		while (++i < lines.length && lines[i]!.trim() !== "@@end") body.push(lines[i]!);
		await write(rest.trim(), `${body.join("\n")}\n`);
	} else if (cmd === "append") {
		const [path, ...text] = rest.split(" ");
		await useTool("Edit", { file_path: path }, () => appendFileSync(path!, `${text.join(" ")}\n`));
	} else if (cmd === "todo") {
		todos = rest.split("|").map((t) => t.trim()).filter(Boolean);
		await plan(0);
	} else if (cmd === "step") await plan(Number(rest));
	else if (cmd === "run") await sh(rest);
	else if (cmd === "yard") {
		// The box's `yard`, as a Bash tool use; what it printed is said, so a test can read it in the chat.
		const argv = rest.split(" ").filter(Boolean);
		let res = { code: 127, out: "", err: "yard: not in this box" };
		if (yardCli) await useTool("Bash", { command: `yard ${rest}` }, async () => ((res = await yard(...argv)), res.out));
		await say(`yard ${rest} → exit ${res.code}: ${(res.out + res.err).trim()}`);
	}
	else if (cmd === "mcp") {
		const found: string[] = [];
		for (const name of Object.keys(mcpConfig)) {
			const res = await mcpRequest(name, "tools/list", {}).catch((err) => ({ error: { message: String(err) } }));
			const tools = ((res.result as { tools?: { name: string }[] } | undefined)?.tools ?? []).map((t) => `mcp__${name}__${t.name}`);
			found.push(...(tools.length ? tools : [`${name}: ${JSON.stringify(res.error ?? "no tools")}`]));
		}
		await say(`MCP tools: ${found.join(", ") || "none"}`);
	} else if (cmd === "mcpcall") {
		const [server, toolName, ...json] = rest.split(" ");
		let answer = "";
		await useTool(`mcp__${server}__${toolName}`, JSON.parse(json.join(" ") || "{}"), async () => {
			const res = await mcpRequest(server!, "tools/call", { name: toolName, arguments: JSON.parse(json.join(" ") || "{}") });
			const result = res.result as { content?: { text?: string }[]; isError?: boolean } | undefined;
			answer = result ? `${result.isError ? "error: " : ""}${(result.content ?? []).map((c) => c.text ?? "").join("")}` : `error: ${JSON.stringify(res.error ?? "no answer")}`;
			return answer;
		});
		await say(`mcp__${server}__${toolName} → ${answer}`);
	}
	else if (cmd === "bg") await bg(rest);
	else if (cmd === "sleep") await sleep(Number(rest));
	else if (cmd === "subagent") {
		const [description, ms, where] = rest.split("|").map((s) => s.trim());
		await subagent(description || "Subagent", Number(ms) || 1000, where === "background");
	}
	else if (cmd === "ask") {
		const [question, ...options] = rest.split("|").map((s) => s.trim());
		const fence = JSON.stringify([{ id: "q1", question, type: options.length ? "choice" : "text", ...(options.length ? { options } : {}) }], null, 2);
		await say(`I need one thing before I continue.\n\n\`\`\`json chat-questions\n${fence}\n\`\`\``);
		await finish("Waiting for an answer.");
	} else if (cmd === "fail") await finish(rest || "Something went wrong.", true);
	else if (cmd === "sigkill") process.kill(process.pid, "SIGKILL");
	else if (cmd === "history") await say(prompt.match(/<conversation>\n?([\s\S]*?)\n?<\/conversation>/)?.[1]?.trim() || "(no history)");
	else if (cmd === "oom") {
		const events = join(process.env.YARD_OOM_CGROUP ?? "/nonexistent", "memory.events");
		const kills = Number(/^oom_kill (\d+)$/m.exec(existsSync(events) ? readFileSync(events, "utf8") : "")?.[1] ?? 0);
		if (process.env.YARD_OOM_CGROUP) writeFileSync(events, `oom 0\noom_kill ${kills + 1}\n`);
		process.kill(process.pid, "SIGKILL");
	}
	else if (cmd === "usagelimitonce" || cmd === "failonce") {
		const [flag, ...more] = rest.split(" ");
		if (!existsSync(flag!)) {
			writeFileSync(flag!, "");
			if (cmd === "failonce") await finish(more.join(" ") || "Something went wrong.", true);
			await finish(more[0] ? `Claude AI usage limit reached|${Math.floor(Date.now() / 1000) + Number(more[0])}` : "You've hit your usage limit.", true);
		}
	} else if (cmd === "usagelimit") {
		// Claude Code's own words, with the reset time as Unix seconds when there is one.
		const message = rest ? `Claude AI usage limit reached|${Math.floor(Date.now() / 1000) + Number(rest)}` : "You've hit your usage limit.";
		await finish(message, true);
	} else if (cmd === "limits") {
		// The shape of a captured event (apps/runner/src/agent/adapters/__fixtures__/claude.jsonl).
		const [five, week] = rest.split(" ").map(Number);
		const now = Math.floor(Date.now() / 1000);
		const unifiedWindows = { five_hour: { utilization: (five ?? 0) / 100, resetsAt: now + 2 * 3600 }, seven_day: { utilization: (week ?? 0) / 100, resetsAt: now + 3 * 86400 } };
		emit({ type: "rate_limit_event", rate_limit_info: { status: (five ?? 0) >= 100 ? "rejected" : "allowed", resetsAt: now + 2 * 3600, rateLimitType: "five_hour", unifiedWindows }, session_id: session });
	} else if (cmd === "authfail") {
		process.stderr.write("Invalid API key · Please run /login\n");
		await finish("Invalid API key · Please run /login", true);
	}
}
if (scripted) await finish("Done.");

// --- "Resolve with the agent" ------------------------------------------------------
// The message Yard sends for a conflicting branch names the base and the worktree in its first sentence
// (`buildConflictPrompt` in packages/shared/src/chat/conflict-prompt.ts).
const conflict = (latest ?? "").match(/^Resolve the merge conflicts between `([^`]+)` and `([^`]+)` in the worktree `([^`]+)\/`\./m);
if (conflict) {
	const [, , base, dir] = conflict as unknown as [string, string, string, string];
	const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
	await say(`Merging ${base} into the branch in ${dir}/.`);
	const merging = git("rev-parse", "-q", "--verify", "MERGE_HEAD").exitCode === 0;
	if (!merging) await useTool("Bash", { command: `cd ${dir} && git merge ${base}` }, () => git("merge", "--no-edit", base).stdout.toString());
	const files = git("diff", "--name-only", "--diff-filter=U").stdout.toString().split("\n").filter(Boolean);
	for (const file of files) {
		const path = join(dir, file);
		await useTool("Read", { file_path: path });
		// Both sides are kept, the base's lines first: what a careful merge of two additions looks like.
		await useTool("Edit", { file_path: path }, () => writeFileSync(path, readFileSync(path, "utf8").replace(/^(<<<<<<<|>>>>>>>|=======|\|\|\|\|\|\|\|).*\n/gm, "")));
	}
	await useTool("Bash", { command: `cd ${dir} && git add -A && git commit --no-edit` }, () => {
		git("add", "-A");
		const res = git("commit", "-q", "--no-edit");
		if (res.exitCode !== 0 && git("rev-parse", "-q", "--verify", "MERGE_HEAD").exitCode === 0) throw new Error(res.stderr.toString());
	});
	await say(`${files.length} file(s) conflicted (${files.join(", ") || "none"}); both sides are kept. The merge is committed and ready to push.`);
	await finish("Done.");
}

// --- default behaviour per Yard mode ----------------------------------------------
const mode = prompt.match(/<!-- yard:mode=([a-z-]+) -->/)?.[1] ?? "chat";
const section = (name: string) => prompt.match(new RegExp(`<${name}>\\n?([\\s\\S]*?)\\n?</${name}>`))?.[1]?.trim() ?? "";

if (mode === "spec-draft") {
	const instructions = section("instructions") || "New task";
	const title = instructions.split(/[.\n]/)[0]!.slice(0, 60);
	const context = [...section("context").matchAll(/^- (.+)$/gm)].map((m) => m[1]!);
	await say("Reading the linked context, then writing the spec.");
	const spec = [
		`# ${title}`,
		"",
		"## Goal",
		"",
		instructions,
		"",
		"## Context used",
		"",
		...(context.length ? context.map((c) => `- ${c}`) : ["Instructions only."]),
		"",
		"## Acceptance criteria",
		"",
		`- [ ] ${title} works as described`,
		"- [ ] Existing behaviour is unchanged",
		"- [ ] Tests cover the new behaviour",
		"",
	].join("\n");
	await write("spec.md", spec);
	await say("spec.md is ready for review.");
	await finish("spec.md is ready for review.");
}

// Yard carries the turn on once the background work a turn left ended. The work is complete only when it finished:
// a stopped run leaves the plan open, so a test can tell which of the two the agent was told.
const backgroundEnded = /^The background work (?:your|the) previous turn left/m.test(latest ?? "");
if (mode === "implement" && backgroundEnded && !/\bfinished\b/.test(latest ?? "")) {
	todos = ["Run the background work again"];
	await plan(0);
	await say("The background work was stopped before it finished; the plan stays open.");
	await finish("Done.");
}

if (mode === "implement") {
	const spec = existsSync("spec.md") ? readFileSync("spec.md", "utf8") : "";
	const criteria = [...spec.matchAll(/^- \[[ x]\] (.+)$/gm)].map((m) => m[1]!);
	// Worktrees are the directories in the container that are git checkouts.
	const worktrees = readdirSync(".").filter((d) => !d.startsWith(".") && d !== "canvas" && statSync(d).isDirectory() && existsSync(join(d, ".git")));
	todos = ["Read spec.md and linked blocks", "Plan tasks across worktrees", ...criteria.map((c) => c.slice(0, 70)), "Run tests and fix failures"];
	// The progress file, as the prompt asks: two phases, one step marked as it starts and as it lands.
	const phases = [
		{ title: "Understand the work", steps: todos.slice(0, 2) },
		{ title: "Implement and verify", steps: todos.slice(2) },
	];
	let commit = "";
	const progress = (done: number, action: string) => {
		let n = 0;
		const sections = phases.map((phase) => {
			const lines = phase.steps.map((text) => {
				const i = n++;
				const mark = i < done ? "x" : i === done ? "~" : " ";
				return `- [${mark}] ${i + 1}. ${text}${commit && i === todos.length - 1 ? ` — commit ${commit}` : ""}`;
			});
			return `## Phase ${phases.indexOf(phase) + 1}: ${phase.title}\n${lines.join("\n")}`;
		});
		const current = done < phases[0]!.steps.length ? 1 : 2;
		const head = ["---", `state: ${done >= todos.length ? "done" : "working"}`, `current_phase: ${current}`, `updated: ${new Date().toISOString()}`, `last_action: ${action}`, "---"];
		return write(".yard/progress.md", `${head.join("\n")}\n\n${sections.join("\n\n")}\n`);
	};
	await progress(0, "Reading spec.md");
	await plan(0);
	await useTool("Read", { file_path: "spec.md" });
	await plan(1);
	await progress(1, "Planning the work");
	await say(`Working in ${worktrees.length || "no"} worktree(s).`);
	await plan(2);
	await progress(2, "Implementing the first criterion");
	for (let c = 0; c < criteria.length; c++) {
		for (const dir of worktrees) {
			const path = join(dir, "yard-changes.md");
			await useTool("Edit", { file_path: path }, () => appendFileSync(path, `- ${criteria[c]}\n`));
		}
		// Tick the criterion as soon as it is done, as a real agent is told to: with `yard criteria tick`, so Yard keeps the
		// tick with the worktrees' commits. One that needs a "manual check" cannot be verified here: it stays open with
		// the reason under it. Without the CLI (or when it fails) the spec is edited by hand, which still counts.
		const manual = /manual check/i.test(criteria[c]!);
		const reason = "a person has to check this by hand";
		if (!(await viaCli(criteria[c]!, manual ? ["open", reason] : ["tick", "--note", "the scripted agent wrote it"]))) {
			const current = readFileSync("spec.md", "utf8");
			const ticked = manual ? `- [ ] ${criteria[c]}\n  - Open: ${reason}` : `- [x] ${criteria[c]}`;
			if (!current.includes(ticked)) await useTool("Edit", { file_path: "spec.md" }, () => writeFileSync("spec.md", current.replace(`- [ ] ${criteria[c]}`, ticked)));
		}
		await plan(3 + c);
		await progress(3 + c, `Done: ${criteria[c]!.slice(0, 60)}`);
	}
	for (const dir of worktrees) await sh(`cd ${JSON.stringify(dir)} && git add -A && git commit -q -m ${JSON.stringify(`Implement: ${(spec.match(/^# (.+)$/m)?.[1] ?? "spec").slice(0, 50)}`)}`);
	commit = worktrees.length ? Bun.spawnSync(["git", "-C", worktrees[0]!, "rev-parse", "--short", "HEAD"], { stdout: "pipe" }).stdout.toString().trim() : "";
	await plan(todos.length);
	await progress(todos.length, "All steps are finished and committed");
	await say("All steps are finished and committed in the worktrees.");
	await finish("Done.");
}

const question = section("message") || prompt.trim().split("\n").at(-1) || "";
await say(`Here is what I found about “${question.slice(0, 80)}”. I looked at the files you selected and nothing needed changing.`);
await finish("Done.");
