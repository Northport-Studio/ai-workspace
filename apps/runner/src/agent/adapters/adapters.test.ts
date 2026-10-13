import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { AgentEvent } from "@yard/shared/contract";
import { newParseState } from "../adapter.ts";
import { ADAPTERS } from "./index.ts";

const parseFixture = (provider: "claude" | "codex" | "cursor" | "qwen" | "opencode", file: string = provider, state = newParseState()): AgentEvent[] =>
	readFileSync(join(import.meta.dir, "__fixtures__", `${file}.jsonl`), "utf8")
		.split("\n")
		.flatMap((line) => ADAPTERS[provider].parse(line, state));

const subagentEvents = (events: AgentEvent[]) => events.filter((e): e is Extract<AgentEvent, { type: "subagent" }> => e.type === "subagent");

describe("agent adapters", () => {
	test("claude: session, streamed text, tools with results, the plan, usage", () => {
		const events = parseFixture("claude");
		expect(events[0]).toEqual({ type: "session", id: "3f1c2a6e-0f0e-4d39-9a51-2f5a7b0e9c11", model: "claude-opus-4" });
		expect(events.filter((e) => e.type === "text.delta").map((e) => (e as { text: string }).text).join("")).toBe("I'll start by reading the spec.");
		expect(events).toContainEqual({ type: "tool", id: "toolu_01", phase: "start", kind: "read", label: "Read spec.md", detail: "/home/yws-1/bulk-select/spec.md", input: `{\n  "file_path": "/home/yws-1/bulk-select/spec.md"\n}` });
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "toolu_01", phase: "end", ok: true, output: "# Bulk select" }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "toolu_03", phase: "end", kind: "run", ok: false }));
		expect(events.find((e) => e.type === "todos")).toEqual({
			type: "todos",
			items: [
				{ text: "Read spec.md and linked blocks", status: "completed" },
				{ text: "Selection state + shift-range", status: "in_progress" },
				{ text: "Run tests", status: "pending" },
			],
		});
		expect(events.at(-1)).toEqual({ type: "usage", inputTokens: 1200, outputTokens: 340, costUsd: 0.1234 });
	});

	test("claude without tools (naming a project): no tools in the command, the reply as one message", () => {
		const argv = ADAPTERS.claude.argv({ model: "haiku", credsDir: null, toolsDir: "/tools", tools: false });
		expect(argv.slice(argv.indexOf("--tools"), argv.indexOf("--tools") + 2)).toEqual(["--tools", ""]);
		expect(ADAPTERS.claude.argv({ credsDir: null, toolsDir: "/tools" })).not.toContain("--tools");
		const events = parseFixture("claude", "claude-name");
		expect(events.some((e) => e.type === "tool")).toBe(false);
		expect(events.filter((e) => e.type === "message")).toEqual([{ type: "message", text: '```json\n{"title": "Fix login redirect loop on expiry", "branch": "fix/login-redirect-loop-expiry"}\n```' }]);
	});

	test("claude: a captured rate_limit_event becomes the account's 5-hour and weekly windows", () => {
		const limits = parseFixture("claude").find((e) => e.type === "limits");
		expect(limits).toEqual({
			type: "limits",
			windows: [
				{ kind: "five_hour", usedPercent: 8, resetsAt: "2026-10-05T23:00:00.000Z", status: "allowed" },
				{ kind: "weekly", usedPercent: 42, resetsAt: "2026-10-09T18:00:00.000Z" },
			],
		});
		// An older CLI's single window, and a rejected one.
		const one = ADAPTERS.claude.parse(JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "seven_day_opus", utilization: 1, resetsAt: 1791568800 } }), newParseState());
		expect(one).toEqual([{ type: "limits", windows: [{ kind: "weekly_opus", usedPercent: 100, resetsAt: "2026-10-09T18:00:00.000Z", status: "rejected" }] }]);
		expect(ADAPTERS.claude.parse('{"type":"rate_limit_event","rate_limit_info":{}}', newParseState())).toEqual([]);
	});

	test("claude: a background subagent is followed from launch to its answer, and its work stays out of the reply", () => {
		const state = newParseState();
		const events = parseFixture("claude", "claude-subagent", state);
		const id = "toolu_01AqkvWc3a7iYhPUvVm74KEk";
		const updates = subagentEvents(events);
		expect(updates[0]).toMatchObject({ id, status: "running", description: "Count files", agentType: "general-purpose" });
		expect(updates.map((u) => u.status)).toEqual(["running", "running", "running", "completed", "completed"]);
		expect(updates.at(-1)).toMatchObject({ id, taskId: "ad6dc10aa4a731a11", description: "Count files", agentType: "general-purpose", background: true, status: "completed", summary: "104", toolUses: 1 });
		expect(updates.at(-1)!.prompt).toContain("ls /etc | wc -l");
		// The subagent's own step is filed under it; the main agent's is not.
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "toolu_01K3icqBqoUxJfCoZKccVt2m", phase: "start", kind: "run", parent: id }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "toolu_01K3icqBqoUxJfCoZKccVt2m", phase: "end", output: "104", parent: id }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id, phase: "start", label: "Delegated: Count files" }));
		expect(events.find((e) => e.type === "tool" && e.id === id && e.phase === "start")).not.toHaveProperty("parent");
		const top = events.filter((e) => e.type === "message" && !e.parent).map((e) => (e as { text: string }).text);
		expect(top).toEqual(["I've launched the agent. It's working in the background now—I'll report the result once it completes.", "104"]);
		expect(events).toContainEqual({ type: "message", text: "104", parent: id });
		// Nothing runs any more after the last result: stdin can be closed.
		expect(ADAPTERS.claude.closesInputWhen!(state)).toBe(true);
	});

	test("claude: a stopped subagent ends as stopped, and stdin stays open while a background one runs", () => {
		const events = parseFixture("claude", "claude-stop-task");
		const last = subagentEvents(events).at(-1)!;
		expect(last).toMatchObject({ id: "toolu_01SZmzy2HqHvAqWDXw5Xjbn8", taskId: "ab53f4ea4750df0cc", description: "Slow count", background: false, status: "stopped" });
		// Its "summary" was only its description again.
		expect(last.summary).toBeUndefined();

		const state = newParseState();
		const lines = readFileSync(join(import.meta.dir, "__fixtures__", "claude-subagent.jsonl"), "utf8").split("\n");
		const started = lines.findIndex((l) => l.includes('"task_started"'));
		for (const line of lines.slice(0, started + 1)) ADAPTERS.claude.parse(line, state);
		ADAPTERS.claude.parse('{"type":"result","subtype":"success","is_error":false,"result":"launched"}', state);
		expect(ADAPTERS.claude.closesInputWhen!(state)).toBe(false);
	});

	test("claude: with stream-json input, stdin stays open until the follow-up turn after a background subagent; its shell is not a subagent", () => {
		const state = newParseState();
		const closes: boolean[] = [];
		const events: AgentEvent[] = [];
		for (const line of readFileSync(join(import.meta.dir, "__fixtures__", "claude-background-open.jsonl"), "utf8").split("\n")) {
			events.push(...ADAPTERS.claude.parse(line, state));
			if (line.includes('"type":"result"')) closes.push(ADAPTERS.claude.closesInputWhen!(state));
		}
		expect(closes).toEqual([false, true]);
		expect(new Set(subagentEvents(events).map((e) => e.description))).toEqual(new Set(["Count files"]));
		expect(subagentEvents(events).at(-1)).toMatchObject({ status: "completed", background: true });
	});

	test("claude: a message written mid-turn keeps stdin open until the CLI has answered it", () => {
		const state = newParseState();
		const lines = readFileSync(join(import.meta.dir, "__fixtures__", "claude-steer.jsonl"), "utf8").split("\n");
		const closes: boolean[] = [];
		let text = "";
		for (const line of lines) {
			// The runner counts the message as it writes it, which in the capture was just before the CLI queued it.
			if (line.includes('"state":"queued"')) state.inputsPending++;
			for (const e of ADAPTERS.claude.parse(line, state)) if (e.type === "message") text += e.text;
			if (line.includes('"state":"completed"')) expect(state.inputsPending).toBe(0);
			if (line.includes('"type":"result"')) closes.push(ADAPTERS.claude.closesInputWhen!(state));
		}
		// One result answers both messages; the reply heeds the second one.
		expect(closes).toEqual([true]);
		expect(text).toContain("BANANA");

		// A result before the CLI got to the message does not close stdin.
		const early = newParseState();
		early.inputsPending = 1;
		ADAPTERS.claude.parse('{"type":"result","subtype":"success","is_error":false,"result":"done"}', early);
		expect(ADAPTERS.claude.closesInputWhen!(early)).toBe(false);
		expect(JSON.parse(ADAPTERS.claude.userMessage!("Also this", "u1"))).toEqual({ type: "user", uuid: "u1", message: { role: "user", content: "Also this" } });
		for (const other of [ADAPTERS.codex, ADAPTERS.cursor]) expect(other.userMessage).toBeUndefined();
	});

	test("claude: a background shell keeps stdin open, is listed while it runs, and the CLI carries on in its own session when it ends", () => {
		// Captured from the real CLI with stdin left open: the shell's end brings another turn of the same session.
		const state = newParseState();
		const events: AgentEvent[] = [];
		const closes: boolean[] = [];
		const lines = readFileSync(join(import.meta.dir, "__fixtures__", "claude-background-shell.jsonl"), "utf8").split("\n");
		for (const line of lines) {
			events.push(...ADAPTERS.claude.parse(line, state));
			if (line.includes('"type":"result"')) closes.push(ADAPTERS.claude.closesInputWhen!(state));
		}
		expect(closes).toEqual([false, true]);
		const shells = events.filter((e) => e.type === "background") as Extract<AgentEvent, { type: "background" }>[];
		expect(shells[0]!.processes).toEqual([expect.objectContaining({ id: "task:bu70pkrrn", pid: 0, state: "running", command: expect.stringContaining("sleep 15") })]);
		// At the end of the main agent's reply only the shell works: the turn reads as in the background.
		expect(shells.find((e) => e.idle)?.processes[0]?.state).toBe("running");
		expect(shells.at(-1)!.processes[0]).toMatchObject({ state: "exited", endedAt: expect.any(String) });
		// One session throughout: the CLI's second turn is the same conversation.
		expect(new Set(events.filter((e) => e.type === "session").map((e) => (e as { id: string }).id)).size).toBe(1);
		expect(lines.filter((l) => l.includes('"type":"result"'))).toHaveLength(2);
		// With stdin closed at the first result the CLI kills the shell instead (why stdin stays open).
		const closed = readFileSync(join(import.meta.dir, "__fixtures__", "claude-background-shell-closed.jsonl"), "utf8");
		expect(closed).toContain('"status":"stopped"');
		const after = newParseState();
		const ended = closed.split("\n").flatMap((line) => ADAPTERS.claude.parse(line, after)).filter((e) => e.type === "background") as Extract<AgentEvent, { type: "background" }>[];
		expect(ended.at(-1)!.processes[0]).toMatchObject({ state: "stopped" });
	});

	test("claude: the prompt goes in as a stream-json user line, and a stop is a control request", () => {
		expect(ADAPTERS.claude.argv({ credsDir: null, toolsDir: "/opt/yard" }).join(" ")).toContain("--input-format stream-json --output-format stream-json");
		expect(JSON.parse(ADAPTERS.claude.stdin!("Hello\nthere"))).toEqual({ type: "user", message: { role: "user", content: "Hello\nthere" } });
		expect(JSON.parse(ADAPTERS.claude.stopTask!("t1", "r1"))).toEqual({ type: "control_request", request_id: "r1", request: { subtype: "stop_task", task_id: "t1" } });
		// Codex and Cursor read the prompt as plain stdin and cannot stop a subagent.
		for (const other of [ADAPTERS.codex, ADAPTERS.cursor]) expect([other.stdin, other.stopTask]).toEqual([undefined, undefined]);
	});

	test("claude: a command the box's memory limit ended carries yard's line naming it in its output (yard-oom.sh)", () => {
		// Captured from the real CLI with BASH_ENV pointing at docker/box/yard-oom.sh and a stand-in cgroup.
		const end = parseFixture("claude", "claude-oom").find((e) => e.type === "tool" && e.phase === "end");
		expect(end).toMatchObject({ type: "tool", kind: "run", ok: false });
		expect((end as { output?: string }).output).toContain("yard: `./run-checks.sh` was killed: the box hit its 4 GB memory limit (peak 4.0 GB). Run the tests in smaller batches or one file at a time.");
	});

	test("codex: thread id, commands, file changes, plan and final message", () => {
		const events = parseFixture("codex");
		// Codex counts cached tokens inside its input: they are taken out and counted apart.
		expect(events.find((e) => e.type === "usage")).toEqual({ type: "usage", inputTokens: 315, outputTokens: 122, cacheReadTokens: 24448 });
		expect(events[0]).toEqual({ type: "session", id: "0199a213-81c0-7800-8aa1-bbab2a035a53" });
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "item_1", phase: "start", input: "bash -lc 'cat spec.md'" }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "item_1", phase: "end", kind: "run", ok: true, output: "# Bulk select\n" }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", kind: "edit", label: "Edited useAssetSelection.ts", phase: "end" }));
		expect((events.find((e) => e.type === "todos") as { items: { status: string }[] }).items.map((i) => i.status)).toEqual(["completed", "in_progress", "pending"]);
		expect(events).toContainEqual({ type: "message", text: "Selection state is in place." });
	});

	test("cursor: session, tool calls and the reply", () => {
		const events = parseFixture("cursor");
		expect(events[0]).toEqual({ type: "session", id: "c6b62c6f-7ead-4fd6-9922-e952131177ff", model: "auto" });
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "toolu_vrtx_01", phase: "start", kind: "read", label: "Read spec.md" }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "toolu_vrtx_01", phase: "end", output: "# Bulk select" }));
		expect(events).toContainEqual({ type: "message", text: "Selection state is in place." });
	});

	test("qwen: session with its model, a shell call, a file write, the reply and the turn's usage", () => {
		// Recorded from qwen 0.25.1 against the OpenAI-compatible stub (`openai-stub.ts`).
		const events = parseFixture("qwen");
		expect(events[0]).toEqual({ type: "session", id: "a6e604e8-1629-42e0-b907-f7fc6a40084c", model: "stub-model" });
		expect(events).toContainEqual({ type: "tool", id: "call_stub_1", phase: "start", kind: "run", label: "Ran echo hello from the stub", detail: "echo hello from the stub", input: `{\n  "command": "echo hello from the stub",\n  "description": "Print a greeting"\n}` });
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "call_stub_1", phase: "end", kind: "run", ok: true, output: "hello from the stub" }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "call_stub_2", phase: "start", kind: "edit", label: "Wrote hello.txt" }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "call_stub_2", phase: "end", kind: "edit", ok: true }));
		expect(events.filter((e) => e.type === "message")).toEqual([{ type: "message", text: "Done: ran a command and wrote hello.txt." }]);
		expect(events.at(-1)).toEqual({ type: "usage", inputTokens: 4800, outputTokens: 160 });
	});

	test("qwen: a failed request is one error, not a message too; a plan becomes todos", () => {
		const state = newParseState();
		const failed = [
			'{"type":"assistant","message":{"content":[{"type":"text","text":"[API Error: 401 Incorrect API key provided.]"}]}}',
			'{"type":"result","subtype":"error_during_execution","is_error":true,"usage":{"input_tokens":0,"output_tokens":0},"error":{"message":"[API Error: 401 Incorrect API key provided.]"}}',
		].flatMap((line) => ADAPTERS.qwen.parse(line, state));
		expect(failed).toEqual([{ type: "error", message: "[API Error: 401 Incorrect API key provided.]", auth: true }]);
		const plan = ADAPTERS.qwen.parse(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "todo_write", input: { todos: [{ id: "1", content: "Read the spec", status: "completed" }, { id: "2", content: "Write the code", status: "in_progress" }] } }] } }), newParseState());
		expect(plan).toContainEqual({ type: "todos", items: [{ text: "Read the spec", status: "completed" }, { text: "Write the code", status: "in_progress" }] });
		expect(ADAPTERS.qwen.isAuthError("Connection error. (cause: fetch failed)")).toBe(false);
	});

	test("qwen: headless and auto-approving, prompt on stdin, home and key from the account", () => {
		const request = { credsDir: "/run/yard/creds/t1", toolsDir: "/opt/yard", model: "qwen3-coder-plus", resume: "abc", apiKey: "sk-test-key" };
		expect(ADAPTERS.qwen.argv(request)).toEqual(["qwen", "--output-format", "stream-json", "--yolo", "--auth-type", "openai", "--model", "qwen3-coder-plus", "--resume", "abc"]);
		expect(ADAPTERS.qwen.stdin).toBeUndefined();
		expect(ADAPTERS.qwen.env(request)).toEqual({ QWEN_CODE_SUPPRESS_YOLO_WARNING: "1", QWEN_HOME: "/run/yard/creds/t1", OPENAI_API_KEY: "sk-test-key", OPENAI_BASE_URL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1" });
		expect(ADAPTERS.qwen.argv({ credsDir: null, toolsDir: "/opt/yard", tools: false }).join(" ")).toContain("--core-tools none --max-tool-calls 0");
	});

	test("opencode: the session, a shell call, a file write, the reply and each step's tokens", () => {
		// Recorded from opencode 1.19.0 against the OpenAI-compatible stub (`openai-stub.ts`).
		const state = newParseState();
		const events = parseFixture("opencode", "opencode", state);
		expect(events.filter((e) => e.type === "session")).toEqual([{ type: "session", id: "ses_ecabc2605ffeFLU4HrARQ7ow2c" }]);
		expect(events).toContainEqual({ type: "tool", id: "call_stub_1", phase: "start", kind: "run", label: "Ran echo hello from the stub", detail: "echo hello from the stub", input: `{\n  "command": "echo hello from the stub"\n}` });
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "call_stub_1", phase: "end", kind: "run", ok: true, output: "hello from the stub\n" }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "call_stub_2", phase: "start", kind: "edit", label: "Wrote hello.txt", detail: "/home/yws-1/hello-repo/hello.txt" }));
		expect(events).toContainEqual(expect.objectContaining({ type: "tool", id: "call_stub_2", phase: "end", ok: true, output: "Wrote file successfully." }));
		expect(events.filter((e) => e.type === "message")).toEqual([{ type: "message", text: "Done: ran a command and wrote hello.txt." }]);
		expect(events.filter((e) => e.type === "usage")).toEqual(Array(3).fill({ type: "usage", inputTokens: 1200, outputTokens: 40 }));
		expect(state.sawResult).toBe(true);
	});

	test("opencode: an error line, as the real CLI printed it for a rejected key, is a sign-in error", () => {
		const line = '{"type":"error","timestamp":1791895022878,"sessionID":"ses_1","error":{"name":"APIError","data":{"message":"Incorrect API key provided: sk-test.","statusCode":401,"isRetryable":false}}}';
		expect(ADAPTERS.opencode.parse(line, newParseState())).toEqual([{ type: "error", message: "Incorrect API key provided: sk-test.", auth: true }]);
		const unknown = '{"type":"error","sessionID":"ses_1","error":{"name":"UnknownError","data":{"message":"fetch failed"}}}';
		expect(ADAPTERS.opencode.parse(unknown, newParseState())).toEqual([{ type: "error", message: "fetch failed", auth: false }]);
	});

	test("opencode: everything allowed, its directories in the account's, the key referenced from the env", () => {
		const request = { credsDir: "/run/yard/creds/t1", toolsDir: "/opt/yard", model: "gpt-5.1", resume: "ses_1", apiKey: "sk-test-key" };
		expect(ADAPTERS.opencode.argv(request)).toEqual(["opencode", "run", "--format", "json", "--model", "openai/gpt-5.1", "--session", "ses_1"]);
		const env = ADAPTERS.opencode.env(request);
		expect(env).toMatchObject({ OPENAI_API_KEY: "sk-test-key", XDG_CONFIG_HOME: "/run/yard/creds/t1/config", XDG_DATA_HOME: "/run/yard/creds/t1/data" });
		expect(JSON.parse(env.OPENCODE_CONFIG_CONTENT!)).toEqual({ $schema: "https://opencode.ai/config.json", permission: "allow", autoupdate: false, share: "disabled", model: "openai/gpt-5.1" });
		expect(env.OPENCODE_CONFIG_CONTENT).not.toContain("sk-test-key");
		// A provider/model as typed is kept; no model lets the CLI pick; no tools denies every permission.
		expect(ADAPTERS.opencode.argv({ ...request, model: "anthropic/claude-sonnet-4-5" })).toContain("anthropic/claude-sonnet-4-5");
		expect(ADAPTERS.opencode.argv({ credsDir: null, toolsDir: "/opt/yard" })).toEqual(["opencode", "run", "--format", "json"]);
		expect(JSON.parse(ADAPTERS.opencode.env({ credsDir: null, toolsDir: "/opt/yard", tools: false }).OPENCODE_CONFIG_CONTENT!).permission).toBe("deny");
	});

	test("an account's own endpoint and model reach each CLI the way it reads them", () => {
		const base = { credsDir: "/run/yard/creds/t1", toolsDir: "/opt/yard", apiKey: "sk-test-key", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" };
		expect(ADAPTERS.codex.env(base).OPENAI_BASE_URL).toBe("https://api.deepseek.com/v1");
		expect(ADAPTERS.qwen.env(base)).toMatchObject({ OPENAI_API_KEY: "sk-test-key", OPENAI_BASE_URL: "https://api.deepseek.com/v1", OPENAI_MODEL: "deepseek-chat" });
		expect(ADAPTERS.claude.env({ ...base, baseUrl: "https://api.deepseek.com/anthropic" })).toMatchObject({ ANTHROPIC_API_KEY: "sk-test-key", ANTHROPIC_BASE_URL: "https://api.deepseek.com/anthropic", ANTHROPIC_DEFAULT_HAIKU_MODEL: "deepseek-chat", CLAUDE_CODE_SUBAGENT_MODEL: "deepseek-chat" });
		const config = JSON.parse(ADAPTERS.opencode.env(base).OPENCODE_CONFIG_CONTENT!);
		expect(config.provider.yard).toEqual({ npm: "@ai-sdk/openai-compatible", name: "Your endpoint", options: { baseURL: "https://api.deepseek.com/v1", apiKey: "{env:OPENAI_API_KEY}" }, models: { "deepseek-chat": { name: "deepseek-chat" } } });
		expect(config.model).toBe("yard/deepseek-chat");
		expect(ADAPTERS.opencode.argv(base)).toContain("yard/deepseek-chat");
		// Without one, the provider's own: no base URL anywhere (Qwen Code's own is DashScope).
		const own = { ...base, baseUrl: undefined };
		for (const adapter of [ADAPTERS.codex, ADAPTERS.claude]) expect(Object.keys(adapter.env(own)).some((k) => k.endsWith("BASE_URL"))).toBe(false);
		expect(ADAPTERS.qwen.env(own).OPENAI_BASE_URL).toBe("https://dashscope-intl.aliyuncs.com/compatible-mode/v1");
		expect(ADAPTERS.qwen.env(own).OPENAI_MODEL).toBeUndefined();
		expect(JSON.parse(ADAPTERS.opencode.env(own).OPENCODE_CONFIG_CONTENT!).provider).toBeUndefined();
	});

	test("garbage, partial JSON and unknown events never throw", () => {
		for (const adapter of Object.values(ADAPTERS)) {
			const state = newParseState();
			for (const line of ["", "not json", "{", '{"type":"mystery"}', '{"type":"assistant"}', '{"type":"assistant","message":{"content":"text"}}', "[1,2]", '{"type":"item.completed"}']) {
				expect(() => adapter.parse(line, state)).not.toThrow();
			}
		}
	});

	test("headless turns never use plan mode, and credentials go through a config dir", () => {
		const request = { credsDir: "/run/yard/creds/t1", toolsDir: "/opt/yard", model: "opus", resume: "abc" };
		const argv = ADAPTERS.claude.argv(request).join(" ");
		expect(argv).toContain("--permission-mode bypassPermissions");
		expect(argv).toContain("--resume abc");
		expect(argv).not.toContain("plan");
		expect(ADAPTERS.claude.env(request).CLAUDE_CONFIG_DIR).toBe("/run/yard/creds/t1");
		expect(ADAPTERS.codex.env(request).CODEX_HOME).toBe("/run/yard/creds/t1");
		expect(ADAPTERS.codex.argv(request).slice(0, 4)).toEqual(["codex", "exec", "resume", "abc"]);
	});

	test("an API key reaches each CLI through the variable it reads, and only when there is one", () => {
		const request = { credsDir: "/run/yard/creds/t1", toolsDir: "/opt/yard", apiKey: "sk-test-key" };
		expect(ADAPTERS.claude.env(request).ANTHROPIC_API_KEY).toBe("sk-test-key");
		expect(ADAPTERS.codex.env(request)).toMatchObject({ CODEX_API_KEY: "sk-test-key", OPENAI_API_KEY: "sk-test-key" });
		expect(ADAPTERS.cursor.env(request).CURSOR_API_KEY).toBe("sk-test-key");
		expect(ADAPTERS.qwen.env(request).OPENAI_API_KEY).toBe("sk-test-key");
		expect(ADAPTERS.opencode.env(request).OPENAI_API_KEY).toBe("sk-test-key");
		const without = { credsDir: "/run/yard/creds/t1", toolsDir: "/opt/yard" };
		for (const adapter of [ADAPTERS.claude, ADAPTERS.codex, ADAPTERS.cursor, ADAPTERS.qwen, ADAPTERS.opencode]) expect(Object.keys(adapter.env(without)).some((k) => k.endsWith("API_KEY"))).toBe(false);
	});

	test("sign-in problems are recognised", () => {
		expect(ADAPTERS.claude.isAuthError("Invalid API key · Please run /login")).toBe(true);
		expect(ADAPTERS.claude.isAuthError("Failed to authenticate: OAuth session expired and could not be refreshed")).toBe(true);
		expect(ADAPTERS.claude.isAuthError("File not found")).toBe(false);
		// Out of credit is not signed out.
		expect(ADAPTERS.claude.isAuthError("Credit balance is too low")).toBe(false);
		expect(ADAPTERS.codex.isAuthError("Not logged in. Run `codex login`")).toBe(true);
	});
});
