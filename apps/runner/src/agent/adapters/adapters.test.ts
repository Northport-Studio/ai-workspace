import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { AgentEvent } from "@yard/shared/contract";
import { describeTool, newParseState } from "../adapter.ts";
import { ADAPTERS } from "./index.ts";

const parseFixture = (provider: "claude" | "codex" | "cursor", file: string = provider, state = newParseState()): AgentEvent[] =>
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

	test("claude with claude.ai's page tools off: no Artifact or Claude Docs tools, as the CLI's init event showed; off, started as before", () => {
		const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dir, "__fixtures__", `${name}.jsonl`), "utf8").trim()) as { tools: string[]; mcp_servers: { name: string }[] };
		const on = fixture("claude-init-claude-ai-on");
		const off = fixture("claude-init-claude-ai-off");
		const claudeAi = (t: string) => /^Artifact|^mcp__claude_ai_|^mcp__claude-artifacts__/.test(t);
		// Captured with the very flags and variable the adapter gives (and without them).
		expect(on.tools.filter(claudeAi).length).toBeGreaterThan(0);
		expect(off.tools.filter(claudeAi)).toEqual([]);
		expect(off.mcp_servers.filter((s) => s.name.startsWith("claude.ai "))).toEqual([]);
		expect(on.tools.filter((t) => !claudeAi(t))).toEqual(off.tools);

		const request = { credsDir: null, toolsDir: "/tools", claudeAiToolsOff: true };
		const argv = ADAPTERS.claude.argv(request);
		expect(argv.slice(argv.indexOf("--disallowedTools"), argv.indexOf("--disallowedTools") + 2)).toEqual(["--disallowedTools", "Artifact,ArtifactCheck,ArtifactComments,ArtifactData,mcp__claude-artifacts"]);
		expect(ADAPTERS.claude.env(request).ENABLE_CLAUDEAI_MCP_SERVERS).toBe("false");
		expect(ADAPTERS.claude.interactiveArgv!(request)).toContain("--disallowedTools");
		// Off: the command and its environment are what they were.
		const plain = { credsDir: null, toolsDir: "/tools" };
		expect(ADAPTERS.claude.argv(plain)).not.toContain("--disallowedTools");
		expect(ADAPTERS.claude.env(plain)).not.toHaveProperty("ENABLE_CLAUDEAI_MCP_SERVERS");
		expect(ADAPTERS.claude.interactiveArgv!(plain)).toEqual(["claude", "--permission-mode", "bypassPermissions"]);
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
		const without = { credsDir: "/run/yard/creds/t1", toolsDir: "/opt/yard" };
		for (const adapter of [ADAPTERS.claude, ADAPTERS.codex, ADAPTERS.cursor]) expect(Object.keys(adapter.env(without)).some((k) => k.endsWith("API_KEY"))).toBe(false);
	});

	test("a project's Claude session keeps its temp files in the project's scratch folder; TMPDIR stays as it is", () => {
		const request = { credsDir: "/run/yard/creds/t1", toolsDir: "/opt/yard", scratchDir: "/home/yws-1/workspace/app/.yard/scratch" };
		expect(ADAPTERS.claude.env(request).CLAUDE_CODE_TMPDIR).toBe("/home/yws-1/workspace/app/.yard/scratch");
		for (const adapter of [ADAPTERS.claude, ADAPTERS.codex, ADAPTERS.cursor]) expect(adapter.env(request).TMPDIR).toBeUndefined();
		expect(ADAPTERS.claude.env({ credsDir: null, toolsDir: "/opt/yard" }).CLAUDE_CODE_TMPDIR).toBeUndefined();
	});

	test("sign-in problems are recognised", () => {
		expect(ADAPTERS.claude.isAuthError("Invalid API key · Please run /login")).toBe(true);
		expect(ADAPTERS.claude.isAuthError("Failed to authenticate: OAuth session expired and could not be refreshed")).toBe(true);
		expect(ADAPTERS.claude.isAuthError("File not found")).toBe(false);
		// Out of credit is not signed out.
		expect(ADAPTERS.claude.isAuthError("Credit balance is too low")).toBe(false);
		expect(ADAPTERS.codex.isAuthError("Not logged in. Run `codex login`")).toBe(true);
	});

	describe("transcripts of interactive sessions", () => {
		const transcriptOf = (provider: "claude" | "codex", file: string, state = newParseState()): AgentEvent[] =>
			readFileSync(join(import.meta.dir, "__fixtures__", `${file}.jsonl`), "utf8")
				.split("\n")
				.flatMap((line) => ADAPTERS[provider].transcript!(line, state));
		const of = <T extends AgentEvent["type"]>(events: AgentEvent[], type: T) => events.filter((e): e is Extract<AgentEvent, { type: T }> => e.type === type);

		test("claude: typed prompts (a paste of two lines is one), tools, a background subagent and its end, one turn end per turn", () => {
			const events = transcriptOf("claude", "claude-transcript");
			expect(of(events, "terminal_input").map((e) => e.text)).toEqual([
				"Create a file hello.txt containing the word hi using the Write tool, then run cat hello.txt with Bash. Answer in one short sentence.",
				"Use the Agent tool to launch one general-purpose subagent that counts the lines in hello.txt.\nAlso make a two-item todo list with TodoWrite first. Answer briefly.",
			]);
			expect(of(events, "terminal_input").every((e) => e.uuid.length > 0)).toBe(true);
			expect(events).toContainEqual(expect.objectContaining({ type: "tool", phase: "start", kind: "edit", label: "Wrote hello.txt" }));
			expect(events).toContainEqual(expect.objectContaining({ type: "tool", phase: "end", kind: "run", ok: true, output: "hi" }));
			const subagents = of(events, "subagent");
			expect(subagents[0]).toMatchObject({ id: "toolu_01Xrj6ZmqijjEkEQnTGaKKXk", description: "Count lines in hello.txt", status: "running" });
			expect(subagents).toContainEqual(expect.objectContaining({ status: "running", background: true }));
			expect(subagents.at(-1)).toMatchObject({ status: "completed", summary: "1" });
			expect(of(events, "message").map((e) => e.text).at(-1)).toBe("The subagent finished and reported that `hello.txt` has 1 line.");
			// Two prompts, and the turn the subagent's end brought by itself.
			expect(of(events, "turn_end")).toHaveLength(3);
			// One message written as several lines (thinking, text, a tool call) is counted once.
			expect(of(events, "usage")).toHaveLength(new Set(readFileSync(join(import.meta.dir, "__fixtures__", "claude-transcript.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.type === "assistant").map((l) => l.message.id)).size);
		});

		test("claude: after /clear the command's own lines are not prompts", () => {
			const events = transcriptOf("claude", "claude-transcript-clear");
			expect(of(events, "terminal_input").map((e) => e.text)).toEqual(["Say only the word pong."]);
			expect(of(events, "message").map((e) => e.text)).toEqual(["pong"]);
			expect(of(events, "turn_end")).toHaveLength(1);
		});

		test("claude: a paste comes back as it was pasted, without the CLI's <pasted_content> wrapper", () => {
			const events = transcriptOf("claude", "claude-transcript-paste");
			expect(of(events, "terminal_input").map((e) => e.text)).toEqual([
				'<context>\nNothing was selected.\n</context>\n\n<message>\nSee this: <pasted_content id="q1">\nlog line\n</pasted_content id="q1">\nSay only OK.\n</message>',
				"Fix this error: TypeError: x is undefined\n    at main.ts:3 thanks",
			]);
			expect(of(events, "turn_end")).toHaveLength(2);
		});

		test("claude: an answer that ends its turn ends it at once, also while the CLI holds back the turn's duration for background work", () => {
			// Claude Code 2.1.304 writes `turn_duration` only once the background subagents and shells it started are done.
			const lines = readFileSync(join(import.meta.dir, "__fixtures__", "claude-transcript.jsonl"), "utf8").split("\n");
			const held = lines.filter((line) => !line.includes('"subtype":"turn_duration"'));
			const state = newParseState();
			const events = held.flatMap((line) => ADAPTERS.claude.transcript!(line, state));
			expect(of(events, "turn_end")).toHaveLength(3);
			// Each end comes after the answer's last text, so the reply posted then has all of it.
			const ends = events.flatMap((e, i) => (e.type === "turn_end" ? [i] : []));
			for (const i of ends) expect(events.slice(0, i).findLast((e) => e.type === "message")).toBeDefined();
			// When the duration does come, the turn is not ended a second time.
			const late = lines.find((line) => line.includes('"subtype":"turn_duration"'))!;
			expect(ADAPTERS.claude.transcript!(late, state)).toEqual([]);
		});

		test("codex: the session, typed prompts (the environment context is none), commands, replies and turn ends with usage", () => {
			const events = transcriptOf("codex", "codex-rollout");
			expect(events[0]).toEqual({ type: "session", id: "01a1450b-29ee-7b53-b769-fdda3ed351c5" });
			expect(of(events, "terminal_input").map((e) => e.text)).toEqual(["Write hi to hello.txt", "Now check it again.\nTwo lines.", "Third prompt"]);
			expect(of(events, "tool").filter((e) => e.phase === "end")).toHaveLength(3);
			expect(events).toContainEqual(expect.objectContaining({ type: "tool", phase: "end", kind: "run", label: "Ran echo hi > hello.txt && cat hello.txt", ok: true, output: "hi\n" }));
			expect(of(events, "message").map((e) => e.text)).toEqual(["Done: the file says hi.", "Done: the file says hi.", "Done: the file says hi."]);
			expect(of(events, "turn_end")).toHaveLength(3);
			// Each turn's usage comes just before its end, cached tokens taken out of input as for a turn.
			const ends = events.flatMap((e, i) => (e.type === "turn_end" ? [i] : []));
			for (const i of ends) expect(events[i - 1]).toEqual({ type: "usage", inputTokens: 1600, outputTokens: 40, cacheReadTokens: 400, contextTokens: 1020, contextWindow: 258400 });
		});

		test("the TUIs start with the turn's model and resume the chat's session; Cursor has none", () => {
			const request = { model: "sonnet", effort: "high", resume: "abc", credsDir: "/c", toolsDir: "/t" };
			expect(ADAPTERS.claude.interactiveArgv!(request)).toEqual(["claude", "--permission-mode", "bypassPermissions", "--model", "sonnet", "--resume", "abc"]);
			expect(ADAPTERS.codex.interactiveArgv!(request)).toEqual(["codex", "--model", "sonnet", "--dangerously-bypass-approvals-and-sandbox", "--disable", "daemon_auto_start", "-c", 'model_reasoning_effort="high"', "resume", "abc"]);
			expect(ADAPTERS.codex.interactiveArgv!({ credsDir: null, toolsDir: "/t" })).toEqual(["codex", "--dangerously-bypass-approvals-and-sandbox", "--disable", "daemon_auto_start"]);
			expect(ADAPTERS.cursor.interactiveArgv).toBeUndefined();
		});

		test("a yard edit call is an edit step named after its files, from Claude's Bash and Codex's bash -lc alike", () => {
			const one = "yard edit <<'EOF'\n<<<<edit apps/web/src/a.ts\nold\n====edit\nnew\n>>>>edit\n<<<<edit apps/web/src/a.ts\nx\n====edit\ny\n>>>>edit\nEOF";
			expect(describeTool("Bash", { command: one })).toEqual({ kind: "edit", label: "Edited a.ts", detail: "apps/web/src/a.ts" });
			const many = "cd app && yard edit <<'EOF'\n<<<<edit a.ts\no\n====edit\nn\n>>>>edit\n<<<<edit --all src/**/*.ts\no\n====edit\nn\n>>>>edit\nEOF";
			expect(describeTool("command_execution", { command: `bash -lc '${many}'` })).toEqual({ kind: "edit", label: "Edited 2 files", detail: "a.ts" });
			expect(describeTool("Bash", { command: "echo yard edit" })).toMatchObject({ kind: "run" });
		});

		test("the edit guard denies a Bash call in a headless bypassPermissions turn (captured from the real CLI)", () => {
			// `claude --print … --permission-mode bypassPermissions --settings <the guard as a PreToolUse hook on Bash>`,
			// asked to run `python3 -c "open('a.py','w').write(…)"`: the command never ran and the reason reached the agent.
			const events = parseFixture("claude", "claude-hook-deny");
			const end = events.find((e) => e.type === "tool" && e.phase === "end") as { ok: boolean; output?: string };
			expect(end.ok).toBe(false);
			expect(end.output).toContain("PreToolUse:Bash hook error: This command runs Python that rewrites files.");
			expect(end.output).toContain("`yard edit`");
		});

		test("the first-run settings are merged into what the account's config dir has, and written once", () => {
			const dir = mkdtempSync(join(tmpdir(), "first-run-"));
			const run = (argv: string[]) => {
				const res = Bun.spawnSync([...argv, dir, "/home/u/workspace"]);
				expect(res.exitCode).toBe(0);
			};
			writeFileSync(join(dir, ".claude.json"), JSON.stringify({ userID: "u1", projects: { "/other": { hasTrustDialogAccepted: false } } }));
			// The account's own hooks stay; the edit guard is added once, however often this runs (before every turn).
			const own = { matcher: "Edit", hooks: [{ type: "command", command: "lint" }] };
			writeFileSync(join(dir, "settings.json"), JSON.stringify({ hooks: { PreToolUse: [own], Stop: [{ hooks: [] }] } }));
			run(ADAPTERS.claude.firstRun!);
			run(ADAPTERS.claude.firstRun!);
			const guard = { matcher: "Bash", hooks: [{ type: "command", command: "bun /opt/yard/yard-edit-guard.ts" }] };
			expect(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"))).toEqual({ theme: "dark", skipDangerousModePermissionPrompt: true, hooks: { PreToolUse: [own, guard], Stop: [{ hooks: [] }] } });
			expect(ADAPTERS.claude.firstRunEveryTurn).toBe(true);
			expect(ADAPTERS.codex.firstRunEveryTurn).toBeUndefined();
			expect(JSON.parse(readFileSync(join(dir, ".claude.json"), "utf8"))).toEqual({ userID: "u1", hasCompletedOnboarding: true, projects: { "/other": { hasTrustDialogAccepted: false }, "/home/u/workspace": { hasTrustDialogAccepted: true } } });

			writeFileSync(join(dir, "config.toml"), '[tui]\nscreen_reader_detection_done = true\n');
			run(ADAPTERS.codex.firstRun!);
			run(ADAPTERS.codex.firstRun!);
			expect(readFileSync(join(dir, "config.toml"), "utf8")).toBe('check_for_update_on_startup = false\n[tui]\nscreen_reader_detection_done = true\n\n[projects."/home/u/workspace"]\ntrust_level = "trusted"\n');
		});
	});
});

describe("context usage", () => {
	const fixture = (name: string) => readFileSync(join(import.meta.dir, "__fixtures__", name), "utf8").split("\n").filter(Boolean);

	test("Claude: the main agent's last call against the window of its model, from the real CLI's output", () => {
		const state = newParseState();
		const usage = fixture("claude-context-usage.jsonl").flatMap((line) => ADAPTERS.claude.parse(line, state)).filter((e) => e.type === "usage");
		expect(usage.at(-1)).toMatchObject({ contextTokens: 2 + 105 + 36556, contextWindow: 1_000_000 });
	});

	test("Codex: the rollout's last token_count, read after the turn like the model", () => {
		const lines = fixture("codex-rollout.jsonl").filter((l) => l.includes('"type":"token_count"'));
		expect(ADAPTERS.codex.contextOf?.(lines.join("\n"))).toEqual({ contextTokens: 1020, contextWindow: 258400 });
		expect(ADAPTERS.codex.contextOf?.("not json")).toBeNull();
		expect(ADAPTERS.codex.contextQuery?.("../etc/passwd")).toBeNull();
		expect(ADAPTERS.codex.contextQuery?.("01a1450b-29ee-7b53-b769-fdda3ed351c5")?.[2]).toContain("token_count");
	});

	test("Codex in a terminal: the rollout's context travels with the turn's usage", () => {
		const state = newParseState();
		const usage = fixture("codex-rollout.jsonl").flatMap((line) => ADAPTERS.codex.transcript?.(line, state) ?? []).filter((e) => e.type === "usage");
		expect(usage.at(-1)).toMatchObject({ contextTokens: 1020, contextWindow: 258400 });
	});
});
