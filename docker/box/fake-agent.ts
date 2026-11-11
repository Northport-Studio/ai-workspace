#!/usr/bin/env bun
/**
 * A scripted agent for tests and demos. It reads the prompt from stdin and
 * prints Claude Code's stream-json events, so the rest of the system cannot
 * tell it from the real CLI.
 *
 * It recognises the mode marker Yard puts at the top of every prompt
 * (`<!-- yard:mode=… -->`) and behaves sensibly for each (`investigate`: it
 * fills the Answer, What it found and Open questions of the investigation's
 * doc, makes a canvas for it when asked "with a canvas", and ends with one
 * `next` card; one from before gets its notes on its tab; `goal`: it fills
 * goal.md's first decisions, adds two projects and asks with a recommendation
 * (on autopilot it decides and asks nothing; woken by the goal driver it runs
 * `yard goal iteration`, decides what is open and says which iteration it is),
 * adds a section when asked for one, and replans for a note about threads; in `implement`, a criterion that
 * says "(takes N s)" takes that long), and it obeys
 * explicit directives anywhere in the prompt, one per line:
 *
 *   @@say <text>                 reply with this text
 *   @@reply                      reply with the lines that follow, until @@end
 *   @@write <path>               write a file; content follows until @@end
 *   @@append <path> <text>       append a line to a file
 *   @@todo a | b | c             announce a plan
 *   @@step <n>                   mark the first n plan items done
 *   @@run <command>              run a shell command
 *   @@yard <args>                run the box's `yard` command, and say its exit code and output
 *   @@bg <command>               start a shell command in the background and leave it running (output in
 *                                `.yard/bg/<n>.log`); the turn ends without waiting for it
 *   @@bgshell <command>          start it as a `run_in_background` shell Claude Code keeps: its own child, listed as a
 *                                `local_bash` task, ended when stdin closes; the turn stays open while it runs
 *   @@ask <question> | a | b     ask the user (ends the turn)
 *   @@sleep <ms>                 wait
 *   @@fail <message>             end the turn with an error
 *   @@oom                        die as the kernel ends a CLI for memory: SIGKILL, with the box's oom_kill count
 *                                raised (the process driver's stand-in cgroup, `$YARD_OOM_CGROUP`)
 *   @@sigkill                    die of SIGKILL with no memory kill (stopped from outside)
 *   @@history                    reply with the earlier messages the prompt carries (`<conversation>`)
 *   @@context                    reply with the blocks the prompt gives as context (`<context>`), and what a project
 *                                chat newly added (`<added>`)
 *   @@authfail                   fail as if the account were signed out
 *   @@usagelimit [seconds]       fail as if the account ran out of usage (resetting in that many seconds)
 *   @@usagelimitonce <flag> [s]  the same, the first time only: it leaves the file <flag> behind and goes on next time
 *   @@failonce <flag> <message>  fail the first time only (as above)
 *   @@limits <5h %> <week %>     report plan limits as Claude Code's rate_limit_event does
 *   @@subagent <description> | <ms> [| background]
 *                                hand work to a subagent that runs a step for <ms> and answers; in the
 *                                background the turn goes on and takes a second turn once it is done
 *
 * Started with `--interactive` on a terminal (as a terminal session starts Claude Code's TUI), it reads what is
 * typed (a bracketed paste is one message, Enter sends it, Esc alone is Stop, Ctrl+C twice or `/exit` ends it) and keeps a transcript
 * as Claude Code does (`__fixtures__/claude-transcript.jsonl`): a `user` line with `origin.kind: "human"` per prompt,
 * the reply, and `system`/`turn_duration`. It answers `@@say <text>` with the text, the lines between `@@reply` and
 * `@@end` with them, and anything else with `Echo: <text>` (`@@sleep <ms>` first waits, until Esc interrupts it; each
 * `@@run <command>` is recorded as a Bash call and its result, `@@hold <ms>` apart). As Claude Code's TUI does
 * (`__fixtures__/claude-tui-reply.jsonl`), it draws the reply a row at a time (`@@rowms <ms>` apart) under the prompt
 * and above an input box, and records the block whole once it is drawn. A headless turn resumed from such a session
 * answers `@@recall` with the prompts typed in it.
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

/** The message of a Yard prompt (`<message>…</message>`); text typed by hand is its own message. */
function messageOf(text: string): string {
	return text.match(/<message>\n?([\s\S]*?)\n?<\/message>/)?.[1] ?? text;
}

if (process.argv.includes("--interactive")) await interactiveSession();

/** The TUI stand-in (`--interactive`): never returns. */
async function interactiveSession(): Promise<never> {
	const resumed = process.argv.includes("--resume") ? process.argv[process.argv.indexOf("--resume") + 1]! : null;
	const id = resumed ?? crypto.randomUUID();
	const dir = process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, "projects", process.cwd().replace(/[^A-Za-z0-9]/g, "-")) : null;
	const file = dir ? join(dir, `${id}.jsonl`) : null;
	const out = (text: string) => process.stdout.write(text.replace(/\n/g, "\r\n"));
	let parent: string | null = null;
	const record = (entry: Record<string, unknown>) => {
		if (!file) return;
		mkdirSync(dir!, { recursive: true });
		const uuid = crypto.randomUUID();
		appendFileSync(file, `${JSON.stringify({ parentUuid: parent, isSidechain: false, ...entry, uuid, timestamp: new Date().toISOString(), cwd: process.cwd(), sessionId: id })}\n`);
		parent = uuid;
	};
	if (resumed && (!file || !existsSync(file))) {
		out(`No conversation found with session ID: ${resumed}\n`);
		process.exit(1);
	}
	// A real CLI refreshes its tokens as it starts.
	const creds = process.env.FAKE_AGENT_CREDS;
	if (creds && existsSync(join(creds, "credentials.json"))) writeFileSync(join(creds, "credentials.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(creds, "credentials.json"), "utf8")), refreshedAt: Date.now() }));
	if (process.stdin.isTTY) process.stdin.setRawMode(true);
	out(`fake-agent (session ${id})\n> `);
	let line = "";
	let pasting = false;
	let interrupts = 0;
	let busy: Promise<void> = Promise.resolve();
	/** Cuts the answer being written short (Esc), while there is one. */
	let abort: (() => void) | null = null;
	let n = 0;
	const answer = async (text: string) => {
		const started = Date.now();
		record({ type: "user", message: { role: "user", content: text }, origin: { kind: "human" }, promptId: crypto.randomUUID() });
		// A chat turn types Yard's whole prompt in: its message is what is answered.
		const message = messageOf(text);
		const said = message.match(/^@@say (.+)$/m)?.[1];
		const lines = message.match(/^@@reply\n([\s\S]*?)\n@@end$/m)?.[1];
		const reply = lines ?? said ?? `Echo: ${message}`;
		// `@@run <command>`: a Bash call recorded as Claude Code records one (`tool_use`, then its `tool_result`), with
		// `@@hold <ms>` between them so the step is seen while it runs.
		const hold = Number(message.match(/^@@hold (\d+)$/m)?.[1] ?? 0);
		for (const [, command] of message.matchAll(/^@@run (.+)$/gm)) {
			const id = `toolu_fake_${++n}`;
			record({ type: "assistant", message: { id: `msg_fake_${n}`, role: "assistant", model: "fake", content: [{ type: "tool_use", id, name: "Bash", input: { command } }], stop_reason: "tool_use" } });
			if (hold) await new Promise((r) => setTimeout(r, hold));
			record({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } });
		}
		// `@@sleep <ms>`: a long answer, which Esc interrupts (nothing more is recorded, as Claude Code stops the turn).
		const sleep = Number(message.match(/^@@sleep (\d+)$/m)?.[1] ?? 0);
		if (sleep && (await new Promise<boolean>((resolve) => {
			const timer = setTimeout(() => resolve(false), sleep);
			abort = () => (clearTimeout(timer), resolve(true));
		}))) return void (abort = null);
		abort = null;
		const pause = Number(process.env.FAKE_AGENT_DELAY_MS ?? 15) * 4;
		if (pause) await new Promise((r) => setTimeout(r, pause));
		// The prompt (over the input line it was typed on), then each row of the reply above the input box (bold drawn
		// as bold, as the TUI renders Markdown): the box is cleared and drawn again under it.
		const rowMs = Number(message.match(/^@@rowms (\d+)$/m)?.[1] ?? 0);
		const box = `${"─".repeat(40)}\r\n❯ \r\n${"─".repeat(40)}`;
		process.stdout.write(`\r\x1b[K❯ ${message.split("\n")[0]!.slice(0, 60)}\r\n${box}`);
		for (const [i, row] of reply.split("\n").entries()) {
			if (i && rowMs) await new Promise((r) => setTimeout(r, rowMs));
			process.stdout.write(`\r\x1b[2A\x1b[J${i ? "  " : "\x1b[38;5;231m●\x1b[39m "}${row.replace(/\*\*(.+?)\*\*/g, "\x1b[1m$1\x1b[22m")}\r\n${box}`);
		}
		record({ type: "assistant", message: { id: `msg_fake_${++n}`, role: "assistant", model: "fake", content: [{ type: "text", text: reply }], stop_reason: "end_turn", usage: { input_tokens: text.length, output_tokens: reply.length } } });
		record({ type: "system", subtype: "turn_duration", durationMs: Date.now() - started, isMeta: false });
		process.stdout.write("\r\x1b[2A\x1b[J");
		out("> ");
	};
	const submit = (text: string) => {
		if (text.trim() === "/exit") {
			out("\nResume this session with:\nclaude --resume " + id + "\n");
			void busy.then(() => process.exit(0));
			return;
		}
		if (text.trim()) busy = busy.then(() => answer(text));
	};
	for await (const chunk of process.stdin) {
		let data = Buffer.from(chunk as Uint8Array).toString("utf8");
		while (data.length) {
			if (data.startsWith("\x1b[200~")) {
				pasting = true;
				data = data.slice(6);
				continue;
			}
			if (data.startsWith("\x1b[201~")) {
				pasting = false;
				data = data.slice(6);
				out(`[Pasted text +${line.split("\n").length} lines]`);
				continue;
			}
			const c = data[0]!;
			data = data.slice(1);
			// Esc on its own is Stop, as in Claude Code: what was being typed goes, the session stays.
			if (c === "\x1b" && !pasting) {
				abort?.();
				line = "";
				out("\n(interrupted)\n> ");
				continue;
			}
			if (c === "\x03") {
				if (++interrupts >= 2) {
					out("\nResume this session with:\nclaude --resume " + id + "\n");
					await busy;
					process.exit(0);
				}
				line = "";
				out("\n(press Ctrl+C again to exit)\n> ");
				continue;
			}
			interrupts = 0;
			if ((c === "\r" || c === "\n") && !pasting) {
				const text = line;
				line = "";
				submit(text);
				continue;
			}
			line += c === "\r" ? "\n" : c;
			// A paste shows as one line, as Claude Code shows it, once it is complete.
			if (!pasting) out(c === "\r" ? "\n" : c);
		}
	}
	await busy;
	process.exit(0);
}

const prompt = streamInput ? await readStreamInput() : await Bun.stdin.text();
const session = process.argv.includes("--resume") ? process.argv[process.argv.indexOf("--resume") + 1]! : `fake-${Date.now().toString(36)}`;
const delay = Number(process.env.FAKE_AGENT_DELAY_MS ?? 15);
let tool = 0;

const emit = (obj: unknown) => process.stdout.write(`${JSON.stringify(obj)}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Like Claude Code, a session's transcript is kept under `$CLAUDE_CONFIG_DIR/projects/<cwd as a slug>/<id>.jsonl`, when
 * the runner linked a `projects` folder in (a turn of a chat): `--resume` with an id that has none fails as the real
 * CLI does (`__fixtures__/claude-resume-missing.*`).
 */
const configDir = process.env.CLAUDE_CONFIG_DIR;
const transcriptDir = configDir && existsSync(join(configDir, "projects")) ? join(configDir, "projects", process.cwd().replace(/[^A-Za-z0-9]/g, "-")) : null;
const transcriptPath = transcriptDir ? join(transcriptDir, `${session}.jsonl`) : null;
function record(entry: Record<string, unknown>): void {
	if (!transcriptPath) return;
	mkdirSync(transcriptDir!, { recursive: true });
	appendFileSync(transcriptPath, `${JSON.stringify({ ...entry, sessionId: session, cwd: process.cwd(), uuid: crypto.randomUUID(), timestamp: new Date().toISOString() })}\n`);
}
if (process.argv.includes("--resume") && transcriptPath && !existsSync(transcriptPath)) {
	process.stderr.write(`No conversation found with session ID: ${session}\n`);
	emit({ type: "result", subtype: "error_during_execution", is_error: true, num_turns: 0, session_id: session, errors: [`No conversation found with session ID: ${session}`] });
	process.exit(1);
}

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
record({ type: "user", message: { role: "user", content: prompt.match(/<message>\n?([\s\S]*?)\n?<\/message>/)?.[1] ?? prompt } });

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

const { deflateSync, crc32 } = await import("node:zlib");
/** A 360×225 picture of a page: a top bar, a side list and tiles, in a tone that tells two pictures apart. */
const picture = (tone: number, marked: boolean): Buffer => {
	const [w, h] = [360, 225];
	const raw = Buffer.alloc((w * 3 + 1) * h);
	for (let y = 0; y < h; y++) {
		raw[y * (w * 3 + 1)] = 0;
		for (let x = 0; x < w; x++) {
			const tile = x > 96 && y > 44 && (x - 96) % 84 < 68 && (y - 44) % 58 < 44;
			let v = y < 28 ? 222 : x < 80 ? (y % 22 < 8 && y > 44 && x > 12 && x < 64 ? 170 : 240) : tile ? tone : 248;
			if (marked && y > 190 && x > 120 && x < 300) v = 40;
			raw.fill(v, y * (w * 3 + 1) + 1 + x * 3, y * (w * 3 + 1) + 4 + x * 3);
		}
	}
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
		const out = Buffer.alloc(body.length + 8);
		out.writeUInt32BE(data.length, 0);
		body.copy(out, 4);
		out.writeUInt32BE(crc32(body) >>> 0, body.length + 4);
		return out;
	};
	const head = Buffer.alloc(13);
	head.writeUInt32BE(w, 0);
	head.writeUInt32BE(h, 4);
	head.set([8, 2, 0, 0, 0], 8);
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
};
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
		// `yard criteria` lists a criterion without its priority mark and trailing #tags.
		const bare = text.replace(/(?:\s+(?:#[a-z][a-z0-9-]*|\((?:must|should|nice(?: to have)?)\)))+[\s.]*$/i, "").replace(/\s+\((?:must|should|nice(?: to have)?)\)(?=\s|$)/gi, "").trim();
		index = JSON.parse(list?.out ?? "").data?.items?.find((item: { text: string }) => item.text === text || item.text === bare)?.index;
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

/**
 * Like a `run_in_background` Bash call Claude Code keeps (`__fixtures__/claude-background-shell.jsonl`): a child of the
 * CLI, its output in a file, listed by `background_tasks_changed` until it ends, and killed once stdin closes.
 */
const shells = new Map<string, string>();
const shellList = () => [...shells].map(([task_id, description]) => ({ task_id, task_type: "local_bash", description }));
const bgShell = (command: string) =>
	useTool("Bash", { command, run_in_background: true }, () => {
		mkdirSync(".yard/bg", { recursive: true });
		const taskId = `bfake${++bgCount}`;
		const log = `.yard/bg/${bgCount}.log`;
		const fd = openSync(log, "a");
		const child = spawn("sh", ["-c", command], { stdio: ["ignore", fd, fd] });
		closeSync(fd);
		shells.set(taskId, command);
		emit({ type: "system", subtype: "background_tasks_changed", tasks: shellList(), session_id: session });
		child.once("exit", () => {
			shells.delete(taskId);
			emit({ type: "system", subtype: "background_tasks_changed", tasks: shellList(), session_id: session });
			emit({ type: "system", subtype: "task_notification", task_id: taskId, status: "completed", summary: command, session_id: session });
			// As Claude Code does, a shell that ended after the reply brings another turn of the CLI's own.
			if (!answered) return;
			emit({ type: "system", subtype: "init", cwd: process.cwd(), session_id: session, model: "fake", permissionMode: "bypassPermissions" });
			emit({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: `Background command finished: ${command}.` }] }, session_id: session });
			result("Done.", false);
		});
		void inputClosed.then(() => child.kill("SIGTERM"));
		return `Command running in background with ID: ${taskId}. Output is being written to: ${log}`;
	});

/** The reply's `result` went out: what happens after it is a turn of the CLI's own. */
let answered = false;
const result = (text: string, isError: boolean) => {
	answered = true;
	if (!isError) record({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }], stop_reason: "end_turn" } });
	emit({ type: "result", subtype: isError ? "error" : "success", is_error: isError, result: text, session_id: session, total_cost_usd: 0, usage: { input_tokens: prompt.length >> 2, output_tokens: 64 } });
};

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

async function finish(text: string, isError = false): Promise<never> {
	if (!isError) await answerSteered();
	result(text, isError);
	// Like Claude Code: subagents still running in the background bring another turn once they are done.
	if (!isError && background.size) {
		const answers = await Promise.all(background);
		emit({ type: "system", subtype: "init", cwd: process.cwd(), session_id: session, model: "fake", permissionMode: "bypassPermissions" });
record({ type: "user", message: { role: "user", content: prompt.match(/<message>\n?([\s\S]*?)\n?<\/message>/)?.[1] ?? prompt } });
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

// One-shot questions (insights, incident drafts): `@@answer <json>` anywhere in the prompt is the reply, as a
// model would give it; without one, a harmless default of the right shape.
if (/<!-- yard:mode=(insight|incident-draft) -->/.test(prompt)) {
	if (/@@answerfail\b/.test(prompt)) await finish("fake-agent: no answer", true);
	const scripted = prompt.match(/@@answer (.+)/)?.[1]?.trim();
	const fallback = /yard:mode=insight/.test(prompt)
		? JSON.stringify({ sql: "select 1 as value", title: "Answer", viz: "stat", mapping: { value: "value" } })
		: JSON.stringify({ summary: { text: "Something happened.", evidence: [] }, observations: [], hypotheses: [] });
	const answer = scripted ?? fallback;
	await say(answer);
	await finish(answer);
}

// Naming a doc (no tools, three lines): `@@names a | b | c` in the doc's text is the reply, one per line; without
// one, three titles of the right shape. `@@namesfail` fails the call.
if (/<!-- yard:mode=doc-names -->/.test(prompt)) {
	if (/@@namesfail\b/.test(prompt)) await finish("fake-agent: no names", true);
	const scripted = prompt.match(/@@names (.+)/)?.[1]?.split("|").map((n) => n.trim()).filter(Boolean);
	const answer = (scripted?.length ? scripted : ["Editors compared", "Picking an editor", "Editor research"]).join("\n");
	await say(answer);
	await finish(answer);
}

// The workspace's reviewer ("Who reviews"): for each `Review: <worktree> against <base>` it reads the diff and comments
// on the first added line that is not blank, quoting it; a line `@@reviewfail` in that line's text fails the turn.
if (prompt.includes("<!-- yard:diff-review -->")) {
	const comments: { repo: string; path: string; line: number; side: "new"; body: string }[] = [];
	for (const [, repo, base] of prompt.matchAll(/^Review: (\S+) against (\S+)$/gm)) {
		// Against the merge base, uncommitted changes included, as the Changes tab's Branch shows it.
		const from = Bun.spawnSync(["git", "-C", repo!, "merge-base", base!, "HEAD"], { stdout: "pipe", stderr: "pipe" }).stdout.toString().trim() || base!;
		const diff = Bun.spawnSync(["git", "-C", repo!, "diff", from], { stdout: "pipe", stderr: "pipe" }).stdout.toString();
		let path = "";
		let at = 0;
		let inHunk = false;
		for (const raw of diff.split("\n")) {
			if (raw.startsWith("diff --git ")) (inHunk = false), (path = raw.match(/ b\/(.*)$/)?.[1] ?? "");
			else if (raw.startsWith("@@ ")) (inHunk = true), (at = Number(raw.match(/\+(\d+)/)?.[1] ?? 1));
			else if (inHunk && raw.startsWith("+")) {
				if (raw.slice(1).trim()) {
					if (raw.includes("@@reviewfail")) await finish("fake-agent: the review failed", true);
					comments.push({ repo: repo!, path, line: at, side: "new", body: `Check this line: “${raw.slice(1).trim().slice(0, 80)}”.` });
					break;
				}
				at++;
			} else if (inHunk && raw.startsWith(" ")) at++;
		}
	}
	const answer = ["```json yard-review", JSON.stringify({ summary: comments.length ? "One line to look at." : "Nothing to comment on.", comments }), "```"].join("\n");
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
	else if (cmd === "recall") {
		// What the resumed session's transcript says was typed into it (a terminal session of this chat).
		const typed = transcriptPath && existsSync(transcriptPath) ? readFileSync(transcriptPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.type === "user" && e.origin?.kind === "human" && typeof e.message?.content === "string").map((e) => messageOf(e.message.content as string)) : [];
		await say(`Recalled: ${typed.join(" | ") || "nothing"}`);
	}
	else if (cmd === "reply") {
		// Lines of their own, as a reply with a fence has them.
		const body: string[] = [];
		while (++i < lines.length && lines[i]!.trim() !== "@@end") body.push(lines[i]!);
		await say(body.join("\n"));
	} else if (cmd === "write") {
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
	else if (cmd === "bg") await bg(rest);
	else if (cmd === "bgshell") await bgShell(rest);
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
	else if (cmd === "context") await say([prompt.match(/<context>\n?([\s\S]*?)\n?<\/context>/)?.[1]?.trim() || "(no context)", prompt.match(/<added>\n?([\s\S]*?)\n?<\/added>/)?.[1]?.trim()].filter(Boolean).join("\n\n"));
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

// --- "Set up apps" -----------------------------------------------------------------
// The workspace chat's setup message (apps/web/src/lib/apps/setup.ts): two app proposals for the first repository,
// a web service that depends on a database, named for the project the message names. Nothing is saved.
if (/^Set up apps for this workspace/.test(latest ?? "")) {
	// A workspace turn has `repos/`; a project has each repository as a directory of its own.
	const checkouts = existsSync("repos") ? readdirSync("repos") : readdirSync(".", { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(d.name, ".git"))).map((d) => d.name);
	const repo = checkouts.filter((d) => !d.startsWith(".")).sort()[0] ?? "app";
	const project = (latest ?? "").match(/\(slug `([^`]+)`\)/)?.[1];
	// A mobile app (an Expo app.json) next to a backend: the stack a phone tests against, across both repositories.
	const root = (name: string) => (existsSync("repos") ? join("repos", name) : name);
	const schemeOf = (name: string): string | null => {
		try {
			const json = JSON.parse(readFileSync(join(root(name), "app.json"), "utf8")) as { expo?: { scheme?: unknown } };
			return json.expo && typeof json.expo.scheme === "string" ? json.expo.scheme : null;
		} catch {
			return null;
		}
	};
	const mobile = checkouts.find((d) => !d.startsWith(".") && schemeOf(d));
	const backend = checkouts.filter((d) => !d.startsWith(".") && d !== mobile).sort()[0];
	if (mobile && backend) {
		const scheme = schemeOf(mobile)!;
		await useTool("Read", { file_path: join(root(mobile), "app.json") });
		await useTool("Bash", { command: `yard app config show` });
		const on = project ? { project } : {};
		const apps = [
			{ kind: "app", repo: backend, name: "db", why: "the API reads DATABASE_URL and migrates it", ...on, spec: { kind: "database", engine: "postgres", version: "16" } },
			{
				kind: "app",
				repo: backend,
				name: "api",
				why: "the phone calls it: a link port, since a phone cannot sign in to Yard; migrations run as its release step",
				...on,
				spec: { kind: "service", setup: "bun install", release: "bun run db:migrate", start: "bun run start", ports: [{ name: "api", port: 3000, visibility: "link" }], healthcheck: { path: "/health" }, dependsOn: ["db"], databases: [{ app: "db", env: "DATABASE_URL" }] },
				secrets: [
					{ name: "LEGACY_MYSQL_URL", why: "the legacy MySQL the API reads; only you have it" },
					{ name: "BACK_ORIGIN_SECRET", why: "shared with the origin in front of the API" },
					{ name: "FOREX_API_KEY", why: "exchange rates" },
					{ name: "KEYCLOAK_CLIENT_SECRET", why: "the API's Keycloak client" },
				],
			},
			{
				kind: "app",
				repo: mobile,
				name: "metro",
				why: `app.json is an Expo app with the scheme ${scheme}; Metro serves the development build's bundle`,
				...on,
				spec: {
					kind: "service",
					setup: "bun install",
					start: "npx expo start --dev-client --port $PORT",
					ports: [{ name: "web", port: 8081, visibility: "link" }],
					healthcheck: { path: "/status", graceS: 300 },
					dependsOn: [`${backend}/api`],
					env: { CI: "1", EXPO_PACKAGER_PROXY_URL: "{{app.metro.url}}", EXPO_PUBLIC_API_URL: `{{app.${backend}/api.url}}` },
					deviceLinks: [{ label: "Development build", url: `exp+${scheme}://expo-development-client/?url={{app.metro.url|urlencode}}` }],
				},
			},
		];
		const text = `I propose a stack to test ${mobile} on a phone against ${backend}: Postgres, the API (migrated before each start) and Metro. The API and Metro get addresses anyone with the link can open, so the phone needs no sign-in. Type LEGACY_MYSQL_URL, BACK_ORIGIN_SECRET, FOREX_API_KEY and KEYCLOAK_CLIENT_SECRET on the api app after saving. Build and install the development build yourself (eas build --profile development); then scan the code under Open on a device on the metro app.\n\n\`\`\`json chat-actions\n${JSON.stringify(apps, null, 2)}\n\`\`\``;
		await say(text);
		await finish("Proposed three apps.");
	}
	await useTool("Bash", { command: `yard app config show ${repo}` });
	const apps = [
		{ kind: "app", repo, name: "web", why: "package.json has a dev script", ...(project ? { project } : {}), spec: { kind: "service", setup: "bun install", start: "bun run dev --port 3000", ports: [{ name: "web", port: 3000 }], healthcheck: { path: "/" }, dependsOn: ["db"], databases: [{ app: "db", env: "DATABASE_URL" }] } },
		{ kind: "app", repo, name: "db", why: "the app reads DATABASE_URL", ...(project ? { project } : {}), spec: { kind: "database", engine: "postgres", version: "16" } },
	];
	const text = `I propose two apps for ${repo}: the web app and its Postgres database. Set SESSION_SECRET in the Env panel before starting them.\n\n\`\`\`json chat-actions\n${JSON.stringify(apps, null, 2)}\n\`\`\``;
	await say(text);
	await finish("Proposed two apps.");
}

// --- "Draft monitors" ----------------------------------------------------------------
// The fixed instructions of the Draft monitors dialog, which the turn's prompt carries as a section of its own
// (`draftMonitorsInstructions` in apps/api/src/lib/chat/prompt.ts; the message is one sentence): drafts for the first
// repository named, made with the real `yard` commands the instructions give, on the tab they name. Two flows (one
// needs a secret), a cron monitor and an environment whose secret is only named. The person's own line
// ("host <url>") sets the address the flows check.
const draftInstructions = prompt.match(/^# Draft monitors\n\n([\s\S]*?)\n\n# What to do now/m)?.[1];
if (draftInstructions && yardCli) {
	const text = draftInstructions;
	const repo = text.match(/Read `(?:repos\/)?([A-Za-z0-9._-]+)\/?`/)?.[1] ?? "app";
	const repoDir = existsSync(join("repos", repo)) ? join("repos", repo) : repo;
	const sheet = text.match(/--draft --sheet (\S+?)[\s`]/)?.[1];
	const host = text.match(/^The person added a line of their own .*?(https?:\/\/\S+)/m)?.[1] ?? "https://api.example.com";
	const where = ["--draft", ...(sheet ? ["--sheet", sheet] : [])];
	const source = existsSync(join(repoDir, "package.json")) ? "package.json" : "README.md";
	const made: string[] = [];
	const cli = async (...args: string[]) => {
		let res = { code: 1, out: "", err: "" };
		await useTool("Bash", { command: `yard ${args.join(" ")}` }, async () => ((res = await yard(...args)), res.out));
		return res;
	};
	await useTool("Read", { file_path: join(repoDir, source) });
	const withEnv = text.includes("yard env set <environment> <NAME> <value>");
	if (withEnv) {
		await cli("env", "set", "production", "HOST", host, "--create", ...where, "--source", `${repo}:README.md`);
		// A secret is only named: the person types it under "Needs you".
		await cli("env", "set", "production", "CHECK_USER_PASSWORD", "--secret", "--create", ...where, "--source", `${repo}:README.md`);
		made.push("the environment production (needs CHECK_USER_PASSWORD)");
	}
	if (text.includes("yard flow create")) {
		mkdirSync(".yard/sources/monitors", { recursive: true });
		const flows = [
			{ file: ".yard/sources/monitors/api-health.json", name: "API health", steps: [{ id: "s1", name: "Health", method: "GET", url: "{{env.HOST}}/health", assertions: [{ type: "status_code", expected: 200 }] }], needs: "" },
			{ file: ".yard/sources/monitors/sign-in.json", name: "Sign in", steps: [{ id: "s1", name: "Sign in", method: "POST", url: "{{env.HOST}}/health", headers: { authorization: "Bearer {{env.CHECK_USER_PASSWORD}}" }, assertions: [{ type: "status_code", expected: 200 }] }], needs: " (needs CHECK_USER_PASSWORD)" },
		];
		for (const flow of flows) {
			await write(flow.file, `${JSON.stringify({ name: flow.name, schedule: "5m", ...(withEnv ? { environmentId: "production" } : {}), steps: flow.steps }, null, 2)}\n`);
			const res = await cli("flow", "create", flow.file, ...where, "--source", `${repo}:${source}`, "--source", `${repo}:README.md`);
			made.push(res.code === 0 ? `the flow ${flow.name}${flow.needs}` : `the flow ${flow.name} (not made: ${(res.err || res.out).trim()})`);
		}
	}
	if (text.includes("yard cron create")) {
		mkdirSync(".yard/sources/monitors", { recursive: true });
		await write(".yard/sources/monitors/nightly-cleanup.json", `${JSON.stringify({ name: "Nightly cleanup", schedule: "0 3 * * *", graceSeconds: 600 }, null, 2)}\n`);
		await cli("cron", "create", ".yard/sources/monitors/nightly-cleanup.json", ...where, "--source", `${repo}:${source}`);
		made.push("the cron monitor Nightly cleanup");
	}
	await say(`I read ${repo} and drafted ${made.join(", ")}. Nothing runs until you turn a draft on.`);
	await finish("Drafted monitors.");
}

// --- prototypes ---------------------------------------------------------------------
// "Make a prototype: …" (the first message of a prototype's own chat, or asked in a chat) writes a tiny first round:
// a capture and two screens, their pictures and the manifest, then hands it to the block with `yard-canvas prototype`.
// "Refine the prototype …" makes the next round: a screen with a comment is drawn again, the others are copied.
// A request that says "No context was given" is asked about first (the References choice among the questions), and
// the round is made once they are answered: the request is then in the conversation.
const protoAnswered = /^\*\*References for the prototype\*\*$/m.test(latest ?? "") ? prompt.match(/^(?:> )?Make a prototype: (.+)$/m) : null;
const protoAsk = (latest ?? "").match(/^Make a prototype: (.+)$/m) ?? protoAnswered;
const protoRefine = (latest ?? "").match(/^Refine the prototype “([^”]*)”: make round (\d+) in (prototypes\/[a-z0-9-]+)\/round-\d+\//m);
if (protoAsk && !protoAnswered && (latest ?? "").includes("No context was given")) {
	const questions = [
		{ id: "for", question: "What is the page in this prototype for, and who uses it?", type: "text" },
		{ id: "platform", question: "Which platform is the prototype for?", type: "choice", options: ["Web", "Phone", "Tablet", "Desktop"] },
		{ id: "refs", question: "References for the prototype", type: "choice", options: ["Research similar products and designs", "Find reference images for me to approve", "No references, just start"] },
	];
	await say(`Before I build anything I need a little more to go on.\n\n\`\`\`json chat-questions\n${JSON.stringify(questions, null, 2)}\n\`\`\``);
	await finish("Waiting for answers.");
}
if (protoAsk || protoRefine) {
	const put = (path: string, data: string | Buffer) => {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, data);
	};
	const page = (name: string, note: string) => `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>${name}</title><link rel="stylesheet" href="assets/app.css"></head>\n<body><main class="page"><h1>${name}</h1><p>${note}</p></main></body>\n</html>\n`;
	const target = prompt.match(/yard-canvas prototype <dir> --block ([A-Za-z0-9_-]+)(?: --sheet (sht_[0-9a-z]{26}))?/);
	const known = prompt.match(/Its folder is `(prototypes\/[a-z0-9-]+)`/)?.[1];
	const slugOf = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "prototype";
	const phone = /Also render every screen at phone size/.test(latest ?? "");
	const dir = protoRefine?.[3] ?? known ?? `prototypes/${slugOf(protoAsk![1]!)}`;
	const manifestFile = join(dir, "prototype.json");
	await say(protoRefine ? "Reading the comments, then making the next round." : "Capturing the page as it is, then rebuilding it as static pages.");
	// Long enough for the block to be seen working.
	await sleep(Number(process.env.FAKE_AGENT_PROTOTYPE_MS ?? 1200));
	let manifest: { title: string; rounds: { round: number; screens: { id: string; name: string; page?: string; image: string; phone?: string; capture?: boolean }[] }[]; sources: { files: string[]; urls: string[]; blocks: string[] } };
	let round = 1;
	if (protoRefine) {
		manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
		const before = manifest.rounds.reduce((a, b) => (b.round > a.round ? b : a));
		round = before.round + 1;
		const commentsFile = (latest ?? "").match(/so they are in (\S+): read all of that file/)?.[1];
		const commented = new Set([...(commentsFile ? readFileSync(commentsFile, "utf8") : (latest ?? "")).matchAll(/^Screen “[^”]*” \(id ([A-Za-z0-9_-]+)/gm)].map((m) => m[1]!));
		const moved = (path: string) => path.replace(`round-${before.round}/`, `round-${round}/`);
		await useTool("Bash", { command: `cp -r ${dir}/round-${before.round}/assets ${dir}/round-${round}/assets` }, () => put(join(dir, `round-${round}`, "assets/app.css"), readFileSync(join(dir, `round-${before.round}`, "assets/app.css"))));
		const screens = [];
		for (const screen of before.screens) {
			const next = { ...screen, ...(screen.page ? { page: moved(screen.page) } : {}), image: moved(screen.image), ...(screen.phone ? { phone: moved(screen.phone) } : {}) };
			if (commented.has(screen.id) && screen.page) {
				await write(join(dir, next.page!), page(screen.name, `Reworked for round ${round} from the comments.`));
				await useTool("Bash", { command: `yard-shot file ${join(dir, next.page!)} -o ${join(dir, next.image)} --viewport 1440x900` }, () => put(join(dir, next.image), picture(150 + round * 20, true)));
				if (next.phone) put(join(dir, next.phone), picture(150 + round * 20, true));
			} else {
				// Without a comment: copied unchanged.
				if (screen.page) put(join(dir, next.page!), readFileSync(join(dir, screen.page)));
				put(join(dir, next.image), readFileSync(join(dir, screen.image)));
				if (screen.phone) put(join(dir, next.phone!), readFileSync(join(dir, screen.phone)));
			}
			screens.push(next);
		}
		manifest.rounds.push({ round, screens });
	} else {
		const title = protoAsk![1]!.replace(/\.$/, "").slice(0, 120);
		const from = (latest ?? "").match(/^Start from this page: (.+)$/m)?.[1]?.trim();
		const blocks = [...prompt.matchAll(/\[block ([A-Za-z0-9_-]+)\]/g)].map((m) => m[1]!).filter((id) => id !== target?.[1]);
		const base = join(dir, "round-1");
		await write(join(base, "assets/app.css"), ":root { --accent: #b3401e; }\nbody { margin: 0; font: 16px/1.5 system-ui, sans-serif; }\n.page { padding: 32px; }\n");
		await useTool("Bash", { command: `yard-shot url ${from ?? "https://app.example.test/assets"} -o ${join(base, "shots/today.png")} --viewport 1440x900` }, () => put(join(base, "shots/today.png"), picture(232, false)));
		const screens: (typeof manifest)["rounds"][number]["screens"] = [{ id: "today", name: "The page today", image: "round-1/shots/today.png", capture: true }];
		for (const [id, name, tone] of [["selecting", "Selecting", 205], ["bulk-bar", "Bulk bar", 185]] as const) {
			await write(join(base, `${id}.html`), page(name, `${title}: ${name.toLowerCase()}.`));
			await useTool("Bash", { command: `yard-shot file ${join(base, `${id}.html`)} -o ${join(base, `shots/${id}.png`)} --viewport 1440x900` }, () => put(join(base, `shots/${id}.png`), picture(tone, id === "bulk-bar")));
			if (phone) put(join(base, `shots/${id}-phone.png`), picture(tone, id === "bulk-bar"));
			screens.push({ id, name, page: `round-1/${id}.html`, image: `round-1/shots/${id}.png`, ...(phone ? { phone: `round-1/shots/${id}-phone.png` } : {}) });
		}
		manifest = { title, rounds: [{ round: 1, screens }], sources: { files: [], urls: from && /^https?:/.test(from) ? [from] : [], blocks: [...new Set(blocks)].slice(0, 20) } };
	}
	await write(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
	const tool = join(import.meta.dir, "yard-canvas.ts");
	const argv = ["prototype", dir, ...(target ? ["--block", target[1]!] : []), ...(target?.[2] ? ["--sheet", target[2]] : [])];
	let answer = "";
	await useTool("Bash", { command: `yard-canvas ${argv.join(" ")}` }, async () => {
		const proc = Bun.spawn(existsSync(tool) ? ["bun", tool, ...argv] : ["yard-canvas", ...argv], { stdout: "pipe", stderr: "pipe" });
		answer = (await new Response(proc.stdout).text()).trim();
		if ((await proc.exited) !== 0) throw new Error(answer || "yard-canvas failed");
		return answer;
	});
	const count = manifest.rounds.at(-1)!.screens.length;
	await say(protoRefine ? `Round ${round} is in ${dir}/round-${round}/: the screens with a comment are reworked, the others are unchanged.` : `Round 1 is in ${dir}/round-1/: ${count} screens, the first a capture of the page as it is today.`);
	await finish(`Round ${round}: ${count} screens.`);
}

// --- default behaviour per Yard mode ----------------------------------------------
const mode = prompt.match(/<!-- yard:mode=([a-z-]+) -->/)?.[1] ?? "chat";
const section = (name: string) => prompt.match(new RegExp(`<${name}>\\n?([\\s\\S]*?)\\n?</${name}>`))?.[1]?.trim() ?? "";

// A spec that was written on a board and came with no instructions: the draft is completed, not replaced.
if (mode === "spec-draft" && section("spec") && !section("instructions")) {
	const draft = section("spec");
	await say("Reading the draft and the linked context, then completing the spec.");
	const spec = [
		draft.trimEnd(),
		"",
		...(/^## Plan/m.test(draft) ? [] : ["## Plan", "", "1. Read the linked context", "2. Make the change", "3. Check each acceptance criterion", ""]),
		...(/^\s*[-*] \[[ xX]\] /m.test(draft) ? [] : ["## Acceptance criteria", "", "- [ ] Works as the spec describes", ""]),
	].join("\n");
	await write("spec.md", spec);
	await say("spec.md is completed and ready for review.");
	await finish("spec.md is completed and ready for review.");
}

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
		"## Acceptance criteria",
		"",
		`- [ ] ${title} works as described`,
		"- [ ] Existing behaviour is unchanged",
		"- [ ] Tests cover the new behaviour",
		"",
		"## Context used",
		"",
		...(context.length ? context.map((c) => `- ${c}`) : ["Instructions only."]),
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
		// A criterion that says "(takes N s)" takes that long, so a test can catch the work between two steps.
		const takes = Number(criteria[c]!.match(/\(takes (\d+) s\)/)?.[1] ?? 0);
		if (takes) await Bun.sleep(takes * 1000);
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
	// The report, as the prompt asks: what changed, per repository, and what was checked.
	const title = spec.match(/^# (.+)$/m)?.[1] ?? "The work";
	const changed = worktrees.length ? worktrees.map((dir) => `- \`${dir}\`: \`yard-changes.md\` lists what was done${commit ? ` (commit ${commit})` : ""}.`) : ["- No repository was changed."];
	await write(".yard/report.md", [`# ${title}`, "", "## Summary", "", `Every step of the plan is finished: ${criteria.length} of the spec's criteria were worked through.`, "", "## What changed", "", ...changed, "", "## Checks", "", ...(criteria.length ? criteria.map((c) => `- ${c}`) : ["- Nothing to check."]), "", "## For the reviewer", "", "- Written by the scripted agent: nothing here was run.", ""].join("\n"));
	await say("All steps are finished and committed in the worktrees.");
	await finish("Done.");
}

// A goal's agent (its goal.md is named in the prompt). On its first turn it fills the Scale and Limits rows of goal.md,
// adds two projects and asks its first question with a recommendation. Asked for a section, it adds one to
// goal.md and records it; a note about threads adds a project; anything else is noted.
if (mode === "goal") {
	const file = prompt.match(/goal\.md is the doc “[^”]*”, the file `([^`]+\.md)`/)?.[1];
	const first = /^(?:This is iteration \d+ of the goal\. )?This is the goal's first turn\./m.test(prompt);
	const autopilot = prompt.includes("Autonomy: **Autopilot**");
	const woken = /^This is iteration \d+ of the goal\. Yard's goal driver woke you/m.test(prompt);
	const goalDir = `goals/${prompt.match(/This chat is the agent of the goal “[^”]*” \(`([a-z0-9-]+)`\)/)?.[1] ?? "goal"}`;
	const asked = (latest ?? "").trim();
	for (let i = 0; i < 40 && file && !existsSync(file); i++) await Bun.sleep(250);
	let text = file && existsSync(file) ? readFileSync(file, "utf8") : "";
	/** Adds rows to the Decisions block of a section. */
	const rows = (section: string, body: string) => (text = text.replace(new RegExp(`(## ${section}\n[\\s\\S]*?\`\`\`decisions\n)`), `$1${body}\n`));
	const viaYard = (...argv: string[]) => useTool("Bash", { command: `yard goal ${argv.join(" ")}` }, async () => (yardCli ? `${(await yard("goal", ...argv)).out}`.trim() || "ok" : "yard is not here"));
	const addProject = async (name: string, title: string, criteria: string[]) => {
		const file = `${goalDir}/${name}.md`;
		await write(file, `# ${title}\n\n## Goal\n\n${title}.\n\n## Plan\n\n1. Build it.\n\n## Acceptance criteria\n\n${criteria.map((c) => `- [ ] ${c}`).join("\n")}\n`);
		await viaYard("project", "add", title, "--plan", file);
	};
	const addProjects = async () => {
		await addProject("foundation", "Foundation", ["Someone invited by link can sign in and post within a minute", "CI runs on every push"]);
		await addProject("text-chat", "Text chat", ["Message list with infinite scroll (takes 6 s)", "Mentions and unread counts (takes 6 s)"]);
	};
	// On autopilot the first turn decides what the sentence leaves open and goes on: no question.
	if (first && autopilot) {
		rows("Scale", "Users, year one | Under 1,000, 50 at once | you |\nMessages | About 20,000 a day | assumed | From 40 active people\nGrow to | 100k users without a rewrite | assumed | Plan for it, build for 40 people now");
		rows("Limits", "Kubernetes | No, not below 10k concurrent | limit | Cost limit");
		if (file) await write(file, text);
		await addProjects();
		const reply = "I decided what the sentence leaves open (written as assumed in goal.md) and added two projects.";
		await say(reply);
		await finish(reply);
	}
	// Woken by Yard's goal driver: it says which iteration this is and takes a step. On Ask me it asks the next open row;
	// on autopilot it decides what is open, and records the workspace's repository when the goal has none.
	if (woken) {
		let iteration = "";
		await useTool("Bash", { command: "yard goal iteration" }, async () => (iteration = yardCli ? `${(await yard("goal", "iteration")).out}`.trim() : "yard is not here"));
		const line = iteration.split("\n")[0] ?? "";
		const openRow = text.match(/^([^|\n]+)\|[^|\n]*\| open \|[^\n]*$/m)?.[1]?.trim();
		if (!autopilot && openRow) {
			const question = [{ id: `open-${openRow.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, question: `What should “${openRow}” be?`, type: "choice", options: ["Keep it small", "Plan for growth"], recommended: "Keep it small", why: "It is the next open row of goal.md." }];
			const reply = `${line}\n\n\`\`\`json chat-questions\n${JSON.stringify(question, null, 2)}\n\`\`\``;
			await say(reply);
			await finish(reply);
		}
		if (autopilot && file && openRow) {
			text = text.replace(/^([^|\n]+\|[^|\n]*)\| open \|[^\n]*$/gm, "$1| assumed | Decided on autopilot");
			await write(file, text);
		}
		if (autopilot && /Ask which repository/.test(asked)) {
			const reposDir = ["repos", "../../repos"].find((d) => existsSync(d));
			const repo = reposDir ? readdirSync(reposDir).filter((d) => !d.startsWith(".")).sort()[0] : undefined;
			if (repo) await viaYard("repo", repo);
		}
		const reply = `Carried the goal on. ${line}`.trim();
		await say(reply);
		await finish(reply);
	}
	if (first) {
		rows("Scale", "Users, year one | Under 1,000, 50 at once | you |\nMessages | About 20,000 a day | assumed | From 40 active people\nGrow to | 100k users without a rewrite | open | Asked in the chat");
		rows("Limits", "Kubernetes | No, not below 10k concurrent | limit | Cost limit");
		if (file) await write(file, text);
		await addProjects();
		const question = [{ id: "scale-1", question: "Should it be ready for 100k users without a rewrite?", type: "choice", options: ["Yes, but only plan for it", "Build for it now", "No"], recommended: "Yes, but only plan for it", why: "You expect about 40 people; what matters now is keeping messages apart from the rest.", area: "Scale", progress: "Question 1 of 3 in Scale", links: [{ label: "How Discord stores trillions of messages", url: "https://discord.com/blog/how-discord-stores-trillions-of-messages" }] }];
		const reply = `I wrote what the sentence decides into goal.md and added two projects.\n\n\`\`\`json chat-questions\n${JSON.stringify(question, null, 2)}\n\`\`\``;
		await say(reply);
		await finish(reply);
	}
	if (/\bsection\b/i.test(asked)) {
		const named = asked.match(/section (?:for|on|about) ([A-Za-z][A-Za-z ]*?)(?:[:.,]|$)/i)?.[1]?.trim() ?? "Moderation";
		const heading = named.charAt(0).toUpperCase() + named.slice(1);
		text = `${text.trimEnd()}\n\n## ${heading}\n\nWho can do what, and how people report it. Decided before the text chat starts.\n\n\`\`\`decisions\nRoles | Owner, moderator, member | recommended | Discord-style, fewest roles\nBans | Per server | open |\n\`\`\`\n`;
		if (file) await write(file, text);
		await viaYard("section", heading);
		const reply = `Added **${heading}** to the goal's doc, with 2 decisions: one recommended, one open.`;
		await say(reply);
		await finish(reply);
	}
	// App changes for the goal's repository: "set up the apps" proposes the web app; "add the gateway" a new gateway
	// service and a change to web, with a secret only a person can type.
	const reposDir = ["repos", "../../repos"].find((d) => existsSync(d));
	const appRepo = reposDir ? (readdirSync(reposDir).filter((d) => !d.startsWith(".")).sort()[0] ?? "app") : "app";
	const web = { kind: "service", setup: "bun install", start: "bun run --cwd apps/web dev --port 5173", ports: [{ name: "web", port: 5173 }] };
	if (/\bset up the apps\b/i.test(asked)) {
		const apps = [{ kind: "app", repo: appRepo, name: "web", why: "the web app's dev script", spec: web }];
		const reply = `The web app of ${appRepo}, as it runs today.\n\n\`\`\`json chat-actions\n${JSON.stringify(apps, null, 2)}\n\`\`\``;
		await say(reply);
		await finish("Proposed the web app.");
	}
	if (/\badd the gateway\b/i.test(asked)) {
		const apps = [
			{ kind: "app", repo: appRepo, name: "gateway", why: "WebSocket gateway for live messages", spec: { kind: "service", start: "bun run --cwd apps/gateway start", ports: [{ name: "gateway", port: 8090 }], env: { REDIS_URL: "redis://localhost:6379" } } },
			{ kind: "app", repo: appRepo, name: "web", why: "forwards /gateway to the new app, so the browser stays on one origin", spec: { ...web, dependsOn: ["gateway"], env: { PUBLIC_GATEWAY_URL: "/gateway", LIVEKIT_API_KEY: "{{secret:LIVEKIT_API_KEY}}" } }, secrets: [{ name: "LIVEKIT_API_KEY", why: "voice rooms; only you have it" }] },
		];
		const reply = `The gateway is in \`apps/gateway\` and its tests pass. I've proposed two changes on the Apps tab: a **gateway** app, and a forward on **web**. Voice needs a LiveKit key only you can type.\n\n\`\`\`json chat-actions\n${JSON.stringify(apps, null, 2)}\n\`\`\``;
		await say(reply);
		await finish("Proposed the gateway.");
	}
	if (/\bstatus\b|\bupdate\b/i.test(asked)) {
		const text = "The foundation is out on staging. Text chat has messages, channels and the gateway; threads were added after your note.";
		await viaYard("update", "--health", "on-track", "--text", text);
		const reply = `Update written: on track. ${text}`;
		await say(reply);
		await finish(reply);
	}
	if (/thread/i.test(asked)) {
		await addProject("threads", "Threads", ["Threads beside a channel"]);
		const reply = "Noted. That changes what comes next: a project for threads beside a channel.";
		await say(reply);
		await finish(reply);
	}
	const reply = "Noted. It stays inside the goal and its limits.";
	await say(reply);
	await finish(reply);
}

// An investigation that answers in a doc (its file is named in the prompt): fill its Answer, What it found and Open
// questions, citing the lines that prove it, and end with one suggested next step. Asked "with a canvas", it also makes
// a canvas with the excerpts and embeds it in the doc. A follow-up adds a finding to the same doc.
const investigationDoc = mode === "investigate" ? prompt.match(/the file `([^`]+\.md)` \(its id is `(doc_[0-9a-z]+)`\)/) : null;
if (investigationDoc) {
	const [, file, docId] = investigationDoc as unknown as [string, string, string];
	const asked = (latest ?? "").trim().split("\n")[0]!.slice(0, 120) || "the question";
	const followUp = /^This message is a follow-up in the same investigation\./m.test(prompt);
	const slug = prompt.match(/The repositor(?:y|ies) to read: `repos\/([A-Za-z0-9._-]+)`/)?.[1];
	const repoDir = slug ? join("repos", slug) : null;
	const source = repoDir && existsSync(repoDir) ? (["README.md", "package.json"].find((name) => existsSync(join(repoDir, name))) ?? readdirSync(repoDir).find((name) => !name.startsWith(".") && statSync(join(repoDir, name)).isFile())) : undefined;
	if (source) await useTool("Read", { file_path: join(repoDir!, source) });
	// Yard writes the doc's file as the investigation starts.
	for (let i = 0; i < 40 && !existsSync(file); i++) await Bun.sleep(250);
	let text = existsSync(file) ? readFileSync(file, "utf8") : "";
	/** Puts `body` at the top of a section of the doc (under its heading). */
	const fill = (section: string, body: string) => (text = text.replace(new RegExp(`^(## ${section}\n)`, "m"), `$1\n${body}\n`));
	const cite = slug && source ? `[[code:${slug}/${source}#L1-L3]](where it happens)` : "";
	if (followUp) fill("What it found", `- ${asked}: nothing in the code contradicts the answer.`);
	else {
		fill("Answer", `${asked}\n\nThe code does this in one place${source ? `, \`${source}\`${slug ? ` of ${slug}` : ""}` : ""}.`);
		fill("What it found", `- ${source ? `\`${source}\` is where it happens: ${cite}` : "No repository was given to read."}\n- Nothing else writes to it.`);
		fill("Open questions", "- [ ] Should it also happen for archived items?\n- [ ] Who decides the limit?");
	}
	await write(file, text);
	if (!followUp && /with a canvas/i.test(latest ?? "") && yardCli) {
		let made = "";
		await useTool("Bash", { command: `yard canvas create "Evidence" --doc ${docId} --after "What it found"` }, async () => {
			const res = await yard("canvas", "create", "Evidence", "--doc", docId, "--after", "What it found");
			made = res.out.match(/\((sht_[0-9a-z]+)\)/)?.[1] ?? "";
			return `${res.out}${res.err}`.trim() || `exit ${res.code}`;
		});
		if (made) {
			const dir = join("sheets", made);
			for (let i = 0; i < 40 && !existsSync(join(dir, "canvas")); i++) await Bun.sleep(250);
			await write(join(dir, "canvas", "where-it-happens.md"), `# Where it happens\n\n${source ? `\`${source}\`` : "The one place"} does it.\n`);
			await write(join(dir, "canvas", "what-calls-it.md"), "# What calls it\n\nNothing else writes to it.\n");
		}
	}
	const next = [{ kind: "next", title: followUp ? "Write down the follow-up" : "Make the fix the investigation points to", why: "The answer names one place to change.", suggest: followUp ? "spec" : "work" }];
	const reply = `${followUp ? "I added the follow-up to the doc." : "The answer, what I found and the open questions are in the doc."}\n\n\`\`\`json chat-actions\n${JSON.stringify(next, null, 2)}\n\`\`\``;
	await say(reply);
	await finish(reply);
}

// An investigation from before (no doc): read, post the notes onto the investigation's own tab (its folder is named in
// the prompt), put the lines that prove it there, lay the tab out, and end with one suggested next step. A follow-up
// adds a note to the same tab.
if (mode === "investigate") {
	const dir = prompt.match(/`cd (sheets\/sht_[0-9a-z]+)` first/)?.[1] ?? ".";
	const asked = (latest ?? "").trim().split("\n")[0]!.slice(0, 120) || "the question";
	const followUp = /^This message is a follow-up in the same investigation\./m.test(prompt);
	const slug = prompt.match(/on the tab already, as a? ?repository blocks?: `repos\/([A-Za-z0-9._-]+)`/)?.[1];
	const canvasTool = join(import.meta.dir, "yard-canvas.ts");
	/** `yard-canvas <args>` in the tab's folder; what it printed, also when it refused. */
	const canvas = (...argv: string[]) =>
		useTool("Bash", { command: `cd ${dir} && yard-canvas ${argv.join(" ")}` }, async () => {
			if (!existsSync(canvasTool) && !Bun.which("yard-canvas")) return "yard-canvas is not here";
			const proc = Bun.spawn(existsSync(canvasTool) ? ["bun", canvasTool, ...argv] : ["yard-canvas", ...argv], { cwd: dir, stdout: "pipe", stderr: "pipe" });
			const out = (await new Response(proc.stdout).text()).trim();
			await proc.exited;
			return out || "ok";
		});
	// The first file of the repository on the tab that is worth showing: its README, else whatever is there.
	const repoDir = slug ? join("repos", slug) : null;
	const file = repoDir && existsSync(repoDir) ? (["README.md", "package.json"].find((name) => existsSync(join(repoDir, name))) ?? readdirSync(repoDir).find((name) => !name.startsWith(".") && statSync(join(repoDir, name)).isFile())) : undefined;
	if (file) await useTool("Read", { file_path: join(repoDir!, file) });
	if (followUp) {
		const n = existsSync(join(dir, "canvas")) ? readdirSync(join(dir, "canvas")).filter((name) => name.startsWith("follow-up")).length + 1 : 1;
		await write(join(dir, "canvas", `follow-up-${n}.md`), `# Follow-up ${n}\n\n${asked}\n\nNothing in the code contradicts the answer above.\n`);
	} else {
		await write(join(dir, "canvas", "answer.md"), `# Answer\n\n${asked}\n\nThe code does this in one place${file ? `, \`${file}\`${slug ? ` of ${slug}` : ""}` : ""}.\n`);
		await write(join(dir, "canvas", "what-it-found.md"), `# What it found\n\n- ${file ? `\`${file}\` is where it happens.` : "No repository was given to read."}\n- Nothing else writes to it.\n`);
		if (slug && file) await canvas("extract", slug, file, "--lines", "1-3");
		await write(join(dir, "canvas", "open-questions.md"), "# Open questions\n\n- [ ] Should it also happen for archived items?\n- [ ] Who decides the limit?\n");
	}
	await canvas("layout", "grid");
	const next = [{ kind: "next", title: followUp ? "Write down the follow-up" : "Make the fix the investigation points to", why: "The answer names one place to change.", suggest: followUp ? "spec" : "work" }];
	const text = `${followUp ? "I added a note for the follow-up to the tab." : "The answer, what I found, the lines that prove it and the open questions are on the tab."}\n\n\`\`\`json chat-actions\n${JSON.stringify(next, null, 2)}\n\`\`\``;
	await say(text);
	await finish(text);
}

const question = section("message") || prompt.trim().split("\n").at(-1) || "";
await say(`Here is what I found about “${question.slice(0, 80)}”. I looked at the files you selected and nothing needed changing.`);
await finish("Done.");
