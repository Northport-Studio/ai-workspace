import { type AgentEvent, type AgentLimitWindow, type AgentTodo, type SubagentFields, type SubagentStatus, TOOL_TEXT_MAX } from "@yard/shared/contract";
import { type AgentAdapter, describeTool, type ParseState, safeJson, toolInput, toolOutput, usageLimitOf } from "../adapter.ts";
import type { ScreenBlock, ScreenRow } from "../screen.ts";

/** The tools that hand work to a subagent (`Task` in older versions). */
const SUBAGENT_TOOLS = new Set(["Agent", "Task"]);

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const clipText = (text: string) => (text.length > TOOL_TEXT_MAX ? `${text.slice(0, TOOL_TEXT_MAX - 1)}…` : text);

/** The top-level subagent a tool call belongs to. */
function rootOf(state: ParseState, id: string): string {
	let current = id;
	for (let hops = 0; hops < 20; hops++) {
		const up = state.parentOf.get(current);
		if (!up) break;
		current = up;
	}
	return current;
}

/** Applies a change to a subagent and returns the event announcing it as it now is. */
function update(state: ParseState, subagent: SubagentFields, patch: Partial<SubagentFields>): AgentEvent {
	const next = { ...subagent, ...patch };
	state.subagents.set(subagent.id, next);
	return { type: "subagent", ...next };
}

const ENDED: Record<string, SubagentStatus> = { completed: "completed", killed: "stopped", stopped: "stopped", failed: "failed", error: "failed" };

/** The background shells as an event: the whole list, ended ones included. */
const shellsEvent = (state: ParseState): AgentEvent => ({ type: "background", processes: [...state.backgroundShells.values()], idle: state.mainIdle });

/**
 * Background shells (`task_type: "local_bash"`) as `background_tasks_changed` lists them, and how they ended
 * (`task_notification`). See `__fixtures__/claude-background-shell.jsonl`: with stdin open the CLI stays alive while
 * one runs and, once it finished, carries on in the same session by itself; with stdin closed it kills them
 * (`claude-background-shell-closed.jsonl`).
 */
function shellEvents(msg: Record<string, unknown>, state: ParseState): AgentEvent[] {
	const now = new Date().toISOString();
	if (msg.subtype === "background_tasks_changed") {
		const tasks = (Array.isArray(msg.tasks) ? (msg.tasks as { task_id?: string; task_type?: string; description?: string }[]) : []).filter((t) => t?.task_type === "local_bash" && str(t.task_id));
		let changed = false;
		for (const t of tasks) {
			if (state.backgroundShells.has(t.task_id!)) continue;
			state.backgroundShells.set(t.task_id!, { id: `task:${t.task_id}`, pid: 0, command: str(t.description).slice(0, 500) || "Background command", startedAt: now, state: "running" });
			changed = true;
		}
		for (const [taskId, shell] of state.backgroundShells) {
			if (shell.state !== "running" || tasks.some((t) => t.task_id === taskId)) continue;
			state.backgroundShells.set(taskId, { ...shell, state: "exited", endedAt: now });
			changed = true;
		}
		return changed ? [shellsEvent(state)] : [];
	}
	if (msg.subtype === "task_notification") {
		const shell = state.backgroundShells.get(str(msg.task_id));
		const stopped = ENDED[str(msg.status)] === "stopped";
		if (!shell || !stopped || shell.state === "stopped") return [];
		state.backgroundShells.set(str(msg.task_id), { ...shell, state: "stopped", endedAt: shell.endedAt ?? now });
		return [shellsEvent(state)];
	}
	return [];
}

/**
 * Claude Code's `system` lines about tasks (see `__fixtures__/claude-subagent.jsonl`): `task_started`,
 * `task_progress`, `task_updated`, `task_notification` and `background_tasks_changed`. Only agents count here:
 * background shells are followed apart (`shellEvents`), and monitors are tasks too.
 */
function subagentEvents(msg: Record<string, unknown>, state: ParseState): AgentEvent[] {
	if (msg.subtype === "background_tasks_changed") {
		const tasks = Array.isArray(msg.tasks) ? (msg.tasks as { task_type?: string }[]) : [];
		state.backgroundRunning = tasks.filter((t) => t?.task_type === "local_agent").length;
		return [];
	}
	const taskId = str(msg.task_id);
	if (!taskId) return [];
	if (msg.subtype === "task_started") {
		if (msg.task_type !== undefined && msg.task_type !== "local_agent") return [];
		const id = str(msg.tool_use_id);
		// A subagent's own subagent is followed as part of the top-level one.
		if (!id || state.parentOf.has(id)) return [];
		state.taskToTool.set(taskId, id);
		const known = state.subagents.get(id);
		const base: SubagentFields = known ?? { id, description: str(msg.description) || "Subagent", status: "running" };
		return [
			update(state, base, {
				taskId,
				...(str(msg.description) ? { description: str(msg.description) } : {}),
				...(str(msg.subagent_type) ? { agentType: str(msg.subagent_type) } : {}),
				...(typeof msg.is_backgrounded === "boolean" ? { background: msg.is_backgrounded } : {}),
				...(str(msg.prompt) ? { prompt: clipText(str(msg.prompt)) } : {}),
			}),
		];
	}
	const id = state.taskToTool.get(taskId);
	const subagent = id ? state.subagents.get(id) : undefined;
	if (!subagent) return [];
	const usage = (msg.usage ?? {}) as { tool_uses?: unknown; duration_ms?: unknown };
	const counts = { ...(typeof usage.tool_uses === "number" ? { toolUses: usage.tool_uses } : {}), ...(typeof usage.duration_ms === "number" ? { durationMs: usage.duration_ms } : {}) };
	if (msg.subtype === "task_progress") {
		// Late progress from a subagent that already ended changes nothing.
		if (subagent.status !== "running") return [];
		return [update(state, subagent, { ...(str(msg.description) ? { lastStep: str(msg.description) } : {}), ...counts })];
	}
	if (msg.subtype === "task_updated") {
		const status = ENDED[str((msg.patch as { status?: unknown } | undefined)?.status)];
		if (!status || subagent.status !== "running") return [];
		return [update(state, subagent, { status })];
	}
	if (msg.subtype === "task_notification") {
		const status = ENDED[str(msg.status)] ?? subagent.status;
		// A stopped task's "summary" is only its description again.
		const summary = str(msg.summary) && str(msg.summary) !== subagent.description ? { summary: clipText(str(msg.summary)) } : {};
		return [update(state, subagent, { status: subagent.status === "running" ? status : subagent.status, ...summary, ...counts })];
	}
	return [];
}

/** An assistant message's content: its text, and tool calls (with the plan and subagents they start). */
function assistantEvents(msg: Record<string, unknown>, state: ParseState, of: { parent?: string }): AgentEvent[] {
	const events: AgentEvent[] = [];
	const parent = of.parent;
	const content = ((msg.message as { content?: unknown })?.content ?? []) as { type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }[];
	for (const block of Array.isArray(content) ? content : []) {
		if (block.type === "text" && block.text) {
			// With partial messages on, the text already went out as deltas.
			events.push({ type: "message", text: block.text, ...of });
		} else if (block.type === "tool_use" && block.id && block.name) {
			// A subagent's plan is its own, not the turn's.
			if (block.name === "TodoWrite" && !parent) {
				const todos = ((block.input?.todos as { content?: string; status?: string }[]) ?? []).map(
					(t): AgentTodo => ({ text: String(t.content ?? ""), status: t.status === "completed" ? "completed" : t.status === "in_progress" ? "in_progress" : "pending" }),
				);
				events.push({ type: "todos", items: todos });
			}
			const described = describeTool(block.name, block.input);
			state.tools.set(block.id, { ...described, ...of });
			events.push({ type: "tool", id: block.id, phase: "start", ...described, input: toolInput(block.input), ...of });
			if (parent) state.parentOf.set(block.id, parent);
			else if (SUBAGENT_TOOLS.has(block.name)) {
				// Listed at once, before the CLI's own `task_started` arrives.
				const i = block.input ?? {};
				const subagent: SubagentFields = {
					id: block.id,
					description: str(i.description) || "Subagent",
					status: "running",
					...(str(i.subagent_type) ? { agentType: str(i.subagent_type) } : {}),
					...(i.run_in_background === true ? { background: true } : {}),
					...(str(i.prompt) ? { prompt: clipText(str(i.prompt)) } : {}),
				};
				state.subagents.set(block.id, subagent);
				events.push({ type: "subagent", ...subagent });
			}
		}
	}
	return events;
}

/** A user message's tool results: each ends its tool call, and a subagent in the foreground ends with its call. */
function toolResultEvents(msg: Record<string, unknown>, state: ParseState): AgentEvent[] {
	const events: AgentEvent[] = [];
	const content = ((msg.message as { content?: unknown })?.content ?? []) as { type: string; tool_use_id?: string; is_error?: boolean; content?: unknown }[];
	if (!Array.isArray(content)) return events;
	// A transcript says when a subagent went to the background (`isAsync`): its call's result is only its launch.
	const result = (msg.toolUseResult ?? {}) as { isAsync?: unknown; status?: unknown };
	const launched = result.isAsync === true || result.status === "async_launched";
	for (const block of content) {
		if (block.type !== "tool_result" || !block.tool_use_id) continue;
		const started = state.tools.get(block.tool_use_id);
		if (started) events.push({ type: "tool", id: block.tool_use_id, phase: "end", ...started, ok: !block.is_error, output: toolOutput(block.content) });
		// A subagent in the foreground ends with its call; one in the background only started.
		const subagent = state.subagents.get(block.tool_use_id);
		if (subagent?.status === "running" && launched && !block.is_error) events.push(update(state, subagent, { background: true }));
		else if (subagent?.status === "running" && (!subagent.background || block.is_error)) {
			events.push(update(state, subagent, { status: block.is_error ? "failed" : "completed" }));
		}
	}
	return events;
}

/** The text between `<tag>` and `</tag>`, in a task notification. */
const tagOf = (text: string, tag: string): string => text.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1]?.trim() ?? "";

/** What a human typed, in a transcript: a prompt, not a tool result, a slash command's record or a notification Yard or the CLI made. */
function humanPrompt(msg: Record<string, unknown>): string | null {
	const content = (msg.message as { content?: unknown } | undefined)?.content;
	const text = typeof content === "string" ? content : Array.isArray(content) && content.every((b: { type?: string }) => b?.type === "text") ? (content as { text?: string }[]).map((b) => b.text ?? "").join("\n") : null;
	if (!text?.trim() || msg.isMeta === true || msg.isSidechain === true) return null;
	const origin = (msg.origin as { kind?: unknown } | undefined)?.kind;
	// Older CLIs write no `origin`: their own lines start with a tag (`<command-name>`, `<local-command-caveat>`, …).
	if (origin !== undefined) return origin === "human" ? unwrapPastes(text) : null;
	return /^\s*<[a-z-]+>/.test(text) ? null : text;
}

/**
 * A prompt as it was typed, pastes included. Claude Code (from 2.1.302) records a paste of 20 characters or more as
 * `<pasted_content id="…">\n…\n</pasted_content id="…">`, with those tags inside it escaped as `<\pasted_content`
 * (`__fixtures__/claude-transcript-paste.jsonl`): unwrapped, a prompt Yard typed in is recognised as its own, and a
 * person's paste reads in the chat as they pasted it.
 */
export const unwrapPastes = (text: string): string =>
	text.replace(/<pasted_content id="([^"]*)">\n([\s\S]*?)\n?<\/pasted_content id="\1">/g, (_, _id, body: string) => body).replace(/<\\(?=\/?pasted_content)/g, "<");

/**
 * Claude Code's own record of an interactive session, `projects/<cwd as a slug>/<session id>.jsonl` in its config dir
 * (`__fixtures__/claude-transcript.jsonl`). Each content block of an assistant message is a line of its own (the
 * message's usage repeated on each); a prompt the person typed is a `user` line with `origin.kind: "human"`; a
 * background subagent's end comes back as a `task-notification` prompt; `system`/`turn_duration` ends each turn.
 */
function transcriptEvents(line: string, state: ParseState): AgentEvent[] {
	const msg = safeJson(line);
	if (!msg || msg.isSidechain === true) return [];
	if (msg.type === "user") {
		const content = (msg.message as { content?: unknown } | undefined)?.content;
		const text = typeof content === "string" ? content : "";
		const origin = (msg.origin as { kind?: unknown } | undefined)?.kind;
		if (origin === "task-notification" || text.trimStart().startsWith("<task-notification>")) {
			const id = tagOf(text, "tool-use-id");
			const subagent = state.subagents.get(id);
			if (!subagent) return [];
			const status = ENDED[tagOf(text, "status")] ?? "completed";
			const summary = tagOf(text, "result") || tagOf(text, "summary");
			return [update(state, subagent, { status: subagent.status === "running" ? status : subagent.status, ...(summary ? { summary: clipText(summary) } : {}) })];
		}
		const prompt = humanPrompt(msg);
		if (prompt !== null) {
			state.mainIdle = false;
			state.answered = false;
			return [{ type: "terminal_input", text: prompt, uuid: str(msg.uuid) || str(msg.promptId) || prompt.slice(0, 64) }];
		}
		return toolResultEvents(msg, state);
	}
	if (msg.type === "assistant") {
		state.mainIdle = false;
		const message = (msg.message ?? {}) as { id?: unknown; stop_reason?: unknown; usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } };
		const events = assistantEvents(msg, state, {});
		const id = str(message.id);
		if (message.usage && id && !state.usageSeen.has(id)) {
			state.usageSeen.add(id);
			events.push({ type: "usage", inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens, cacheReadTokens: message.usage.cache_read_input_tokens, cacheWriteTokens: message.usage.cache_creation_input_tokens, ...(msg.isSidechain ? {} : { contextTokens: contextOfUsage(message.usage) }) });
		}
		// The answer is done: its reply is posted now (its cards and questions read), not when the CLI writes the turn's
		// duration. Claude Code (2.1.304) holds that line back while a background subagent or shell it started still runs.
		state.answered = message.stop_reason === "end_turn";
		if (state.answered) {
			state.mainIdle = true;
			events.push({ type: "turn_end" });
		}
		return events;
	}
	if (msg.type === "system" && msg.subtype === "turn_duration") {
		state.mainIdle = true;
		if (state.answered) return [];
		return [{ type: "turn_end" }];
	}
	return [];
}

/** A rule of the input box. */
const RULE = /^─{20,}$/;
/** The colours of a text block's `●` (white in the dark theme, black in the light one); a tool's is gray, green or red. */
const TEXT_MARK = new Set([-1, 0, 7, 15, 16, 231]);
/** A row indented this far is not the reply's: the effort hint under it, right-aligned. */
const FAR = 20;

/**
 * The reply Claude Code's TUI is writing (`__fixtures__/claude-tui-*.jsonl`, the real CLI's output recorded against a
 * stand-in API). It runs fullscreen: the conversation, then the input box between two rules. Under the latest prompt
 * (`❯ …`), a text block starts with a white `●` and goes on in rows indented by two; a tool row has a gray `●`
 * (blinking, so at times it is not there) with `⎿` rows under it; the spinner and the effort hint come after. The
 * block being written is the last thing with a `●`, when that is text. A reply taller than the screen scrolls up under
 * the input box: with no `●` and no prompt left in view, the visible rows go on from the block's start.
 */
export function claudeScreenReply(screen: ScreenRow[]): ScreenBlock | null {
	let bottom = -1;
	for (let y = screen.length - 2; y > 0 && bottom < 0; y--) if (RULE.test(screen[y]!.text) && screen[y + 1]!.text.startsWith("❯")) bottom = y;
	if (bottom < 0) return null;
	let top = 0;
	for (let y = bottom - 1; y >= 0 && !top; y--) if (screen[y]!.text.startsWith("❯ ")) top = y + 1;
	let start = -1;
	for (let y = bottom - 1; y >= top && start < 0; y--) {
		const row = screen[y]!;
		if (row.text !== "●" && !row.text.startsWith("● ")) continue;
		if (!TEXT_MARK.has(row.lead)) return null;
		start = y;
	}
	if (start < 0 && top > 0) return null;
	const rows: string[] = [];
	for (let y = Math.max(start, 0); y < bottom; y++) {
		const text = screen[y]!.text;
		if (y === start) {
			rows.push(text.slice(2));
			continue;
		}
		if (!text.trim()) {
			rows.push("");
			continue;
		}
		// A tool's result, under its row (whose `●` blinked off): neither is the reply's.
		if (text.trimStart().startsWith("⎿")) {
			rows.pop();
			break;
		}
		if (!text.startsWith("  ") || text.length - text.trimStart().length >= FAR) break;
		rows.push(text.slice(2));
	}
	while (rows.length && !rows.at(-1)!.trim()) rows.pop();
	return { rows, head: start >= 0 };
}

/** The hook that denies a Bash command running Python which rewrites files (`docker/box/yard-edit-guard.ts`). */
export const EDIT_GUARD = "bun /opt/yard/yard-edit-guard.ts";

/**
 * The settings that answer Claude Code's first-run screens (`__fixtures__/interactive-first-run.txt`): the theme and
 * the bypass-permissions warning in `settings.json`, onboarding and the folder's trust in `.claude.json`. Merged into
 * what the account's config dir already has. Run in the box with the config dir and the working directory appended.
 * Also the edit guard, a `PreToolUse` hook on Bash, added once beside the account's own hooks; so this runs before
 * every headless turn too (`firstRunEveryTurn`).
 */
const CLAUDE_FIRST_RUN = `
import json, os, sys
d, cwd = sys.argv[1], sys.argv[2]
GUARD = ${JSON.stringify(EDIT_GUARD)}
def merge(name, change):
    path = os.path.join(d, name)
    try:
        with open(path) as f: data = json.load(f)
    except Exception: data = {}
    if not isinstance(data, dict): data = {}
    change(data)
    with open(path, "w") as f: json.dump(data, f)
def settings(s):
    s.setdefault("theme", "dark")
    s["skipDangerousModePermissionPrompt"] = True
    hooks = s.get("hooks")
    if not isinstance(hooks, dict): hooks = s["hooks"] = {}
    pre = hooks.get("PreToolUse")
    if not isinstance(pre, list): pre = hooks["PreToolUse"] = []
    def guards(e):
        inner = e.get("hooks") if isinstance(e, dict) else None
        return isinstance(inner, list) and any(isinstance(h, dict) and h.get("command") == GUARD for h in inner)
    if not any(guards(e) for e in pre):
        pre.append({"matcher": "Bash", "hooks": [{"type": "command", "command": GUARD}]})
def state(s):
    s["hasCompletedOnboarding"] = True
    projects = s.setdefault("projects", {})
    if not isinstance(projects, dict): projects = s["projects"] = {}
    projects.setdefault(cwd, {})["hasTrustDialogAccepted"] = True
merge("settings.json", settings)
merge(".claude.json", state)
`;

/**
 * Claude Code in print mode with `--output-format stream-json`: one JSON
 * object per line. See `__fixtures__/claude.jsonl` for a captured sample.
 *
 * The prompt goes in with `--input-format stream-json` as one `user` line,
 * and stdin stays open while subagents run, so one of them can be stopped
 * with a `stop_task` control request (`__fixtures__/claude-stop-task.jsonl`).
 * The CLI only exits once stdin is closed.
 *
 * Further `user` lines written while the turn runs are read at the CLI's next
 * step and answered within the same turn (`__fixtures__/claude-steer.jsonl`).
 * Given a `uuid`, the CLI reports each one with `command_lifecycle` lines
 * (`queued`, `started`, `completed`), and `completed` comes before the one
 * `result` that answers it all; stdin stays open until then.
 *
 * `bypassPermissions` because nobody can answer a permission prompt in a
 * headless turn; the box and the workspace uid are the real boundary.
 * Never `--permission-mode plan`: it waits for interactive approval.
 */
/** Claude Code's window names, as Yard calls them. Others pass through as they are. */
const WINDOW_KINDS: Record<string, string> = { five_hour: "five_hour", seven_day: "weekly", seven_day_opus: "weekly_opus", seven_day_sonnet: "weekly_sonnet" };

/**
 * A `rate_limit_event`'s windows (see the captured one in `__fixtures__/claude.jsonl`): `utilization` is 0–1 and
 * `resetsAt` Unix seconds. `unifiedWindows` lists every window; the event's own `status` is about `rateLimitType`.
 * Older CLIs send that one window only. Accounts on an API key send no such event.
 */
function limitWindows(info: unknown): AgentLimitWindow[] {
	if (!info || typeof info !== "object") return [];
	const i = info as { status?: unknown; rateLimitType?: unknown; utilization?: unknown; resetsAt?: unknown; unifiedWindows?: unknown };
	const status = i.status === "rejected" ? "rejected" : i.status === "allowed_warning" ? "warning" : i.status === "allowed" ? "allowed" : undefined;
	const window = (name: string, w: { utilization?: unknown; resetsAt?: unknown }): AgentLimitWindow => ({
		kind: WINDOW_KINDS[name] ?? name,
		usedPercent: typeof w.utilization === "number" ? Math.round(w.utilization * 1000) / 10 : null,
		resetsAt: typeof w.resetsAt === "number" ? new Date(w.resetsAt * 1000).toISOString() : null,
		...(status && name === i.rateLimitType ? { status } : {}),
	});
	if (i.unifiedWindows && typeof i.unifiedWindows === "object") {
		const all = Object.entries(i.unifiedWindows as Record<string, unknown>).filter((e): e is [string, Record<string, unknown>] => !!e[1] && typeof e[1] === "object");
		if (all.length) return all.map(([name, w]) => window(name, w));
	}
	return typeof i.rateLimitType === "string" ? [window(i.rateLimitType, i)] : [];
}

/** What a model call held in its context: its input, however much of that came from or went into the prompt cache. A result's own `usage` is summed over the turn, so it cannot say. */
function contextOfUsage(usage: { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }): number {
	return (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
}

/** The window of the model the main agent ran, from a result's `modelUsage` (subagents' models are in there too); a key may carry a suffix (`…[1m]`). */
function contextWindowOf(modelUsage: unknown, model: string | undefined): number | undefined {
	const entries = Object.entries((modelUsage ?? {}) as Record<string, { contextWindow?: unknown }>);
	const hit = entries.find(([key]) => model && key === model) ?? entries.find(([key]) => model && (key.startsWith(model) || model.startsWith(key))) ?? (entries.length === 1 ? entries[0] : undefined);
	const window = hit?.[1]?.contextWindow;
	return typeof window === "number" ? window : undefined;
}

/**
 * claude.ai's own page tools, which publish outside the workspace: the built-in Artifact tools and the
 * `claude-artifacts` server. claude.ai's connectors (Claude Docs among them) go with `ENABLE_CLAUDEAI_MCP_SERVERS=false`.
 * Captured from Claude Code 2.1.322's init event, with and without (`__fixtures__/claude-init-claude-ai-*.jsonl`).
 */
export const CLAUDE_AI_PAGE_TOOLS = ["Artifact", "ArtifactCheck", "ArtifactComments", "ArtifactData", "mcp__claude-artifacts"];

/** The flags that leave claude.ai's page tools out, when the workspace keeps its pages in the project. */
const claudeAiOff = (request: { claudeAiToolsOff?: boolean }): string[] => (request.claudeAiToolsOff ? ["--disallowedTools", CLAUDE_AI_PAGE_TOOLS.join(",")] : []);

export const claude: AgentAdapter = {
	argv(request) {
		const argv = ["claude", "--print", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-mode", "bypassPermissions"];
		if (request.model) argv.push("--model", request.model);
		if (request.resume) argv.push("--resume", request.resume);
		// An empty list switches every built-in tool off (`__fixtures__/claude-name.jsonl` was captured so).
		if (request.tools === false) argv.push("--tools", "");
		argv.push(...claudeAiOff(request));
		return argv;
	},

	env(request) {
		const env: Record<string, string> = { CLAUDE_CODE_ENTRYPOINT: "yard", DISABLE_AUTOUPDATER: "1" };
		// A config dir forces file-based credentials instead of a system keychain.
		if (request.credsDir) env.CLAUDE_CONFIG_DIR = request.credsDir;
		if (request.apiKey) env.ANTHROPIC_API_KEY = request.apiKey;
		if (request.effort) env.CLAUDE_CODE_EFFORT_LEVEL = request.effort;
		// Its own temp files only (the scratchpad, background task output), under `claude-<uid>/` there
		// (`__fixtures__/claude-tmpdir-layout.txt`). Not TMPDIR: builds and package managers keep using /tmp.
		if (request.scratchDir) env.CLAUDE_CODE_TMPDIR = request.scratchDir;
		// claude.ai's connectors (Claude Docs, …) are not loaded: what the agent writes stays in the workspace.
		if (request.claudeAiToolsOff) env.ENABLE_CLAUDEAI_MCP_SERVERS = "false";
		return env;
	},

	stdin: (prompt) => `${JSON.stringify({ type: "user", message: { role: "user", content: prompt } })}\n`,

	userMessage: (text, uuid) => `${JSON.stringify({ type: "user", uuid, message: { role: "user", content: text } })}\n`,

	stopTask: (taskId, requestId) => `${JSON.stringify({ type: "control_request", request_id: requestId, request: { subtype: "stop_task", task_id: taskId } })}\n`,

	// After the main agent's turn ends, once no subagent works in the background and no background shell runs (each
	// that ends brings another turn; closing stdin earlier would make the CLI kill its shells), and every message
	// written into the turn has been answered.
	closesInputWhen: (state) => state.atResult && state.inputsPending === 0 && state.backgroundRunning === 0 && ![...state.subagents.values()].some((s) => s.status === "running") && ![...state.backgroundShells.values()].some((s) => s.state === "running"),

	parse(line, state) {
		const msg = safeJson(line);
		if (!msg) return [];
		const events: AgentEvent[] = [];
		state.atResult = false;
		// What a subagent prints carries the id of the call that launched it; a subagent's own subagents count as theirs.
		const parent = typeof msg.parent_tool_use_id === "string" ? rootOf(state, msg.parent_tool_use_id) : undefined;
		const of = parent ? { parent } : {};

		// The main agent at work again (a new turn of the CLI's own, after background work ended).
		if (!parent && (msg.type === "assistant" || msg.type === "stream_event" || (msg.type === "system" && msg.subtype === "init"))) state.mainIdle = false;

		if (msg.type === "system" && msg.subtype === "init" && typeof msg.session_id === "string") {
			events.push({ type: "session", id: msg.session_id, ...(typeof msg.model === "string" && msg.model ? { model: msg.model } : {}) });
		} else if (msg.type === "command_lifecycle") {
			// Only messages written with a uuid are reported: the prompt is not, so each `completed` is one of ours.
			if (msg.state === "completed") state.inputsPending = Math.max(0, state.inputsPending - 1);
		} else if (msg.type === "system" && typeof msg.subtype === "string") {
			events.push(...shellEvents(msg, state), ...subagentEvents(msg, state));
		} else if (msg.type === "stream_event") {
			const event = msg.event as { type?: string; delta?: { type?: string; text?: string } } | undefined;
			if (event?.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
				state.streamed = true;
				events.push({ type: "text.delta", text: event.delta.text, ...of });
			}
		} else if (msg.type === "assistant") {
			const said = (msg.message ?? {}) as { model?: unknown; usage?: Parameters<typeof contextOfUsage>[0] };
			// A subagent's calls have a context of their own.
			if (!parent && said.usage) {
				state.contextTokens = contextOfUsage(said.usage);
				if (typeof said.model === "string") state.contextModel = said.model;
			}
			events.push(...assistantEvents(msg, state, of));
			state.streamed = false;
		} else if (msg.type === "user") {
			events.push(...toolResultEvents(msg, state));
		} else if (msg.type === "rate_limit_event") {
			const windows = limitWindows(msg.rate_limit_info);
			if (windows.length) events.push({ type: "limits", windows });
		} else if (msg.type === "result") {
			state.sawResult = true;
			state.atResult = true;
			state.mainIdle = true;
			// Only shells still at work: the turn stays open for them, shown as in the background.
			if ([...state.backgroundShells.values()].some((s) => s.state === "running")) events.push(shellsEvent(state));
			const usage = msg.usage as { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } | undefined;
			if (usage || typeof msg.total_cost_usd === "number") {
				// `input_tokens` leaves out what came from (or went into) the prompt cache, which is most of a long turn.
				const window = contextWindowOf(msg.modelUsage, state.contextModel);
				events.push({
					type: "usage",
					inputTokens: usage?.input_tokens,
					outputTokens: usage?.output_tokens,
					cacheReadTokens: usage?.cache_read_input_tokens,
					cacheWriteTokens: usage?.cache_creation_input_tokens,
					costUsd: typeof msg.total_cost_usd === "number" ? msg.total_cost_usd : undefined,
					...(state.contextTokens !== undefined ? { contextTokens: state.contextTokens } : {}),
					...(window !== undefined ? { contextWindow: window } : {}),
				});
			}
			if (msg.is_error) {
				const text = typeof msg.result === "string" ? msg.result : "The agent reported an error.";
				events.push({ type: "error", message: text, auth: claude.isAuthError(text) });
			}
		}
		return events;
	},

	// Only the provider refusing the credentials. An empty balance or a usage limit is not a sign-out: marking the
	// account expired for it would make the person sign in again for nothing.
	usageLimit: (text) => usageLimitOf(text),

	isAuthError(text) {
		return /invalid api key|please run \/login|oauth (token|session) (has )?expired|failed to authenticate|authentication_error|not logged in/i.test(text);
	},

	transcriptDirs: ["projects"],

	// The TUI itself: the same permission mode and model as a turn, resuming the chat's session.
	interactiveArgv(request) {
		const argv = ["claude", "--permission-mode", "bypassPermissions"];
		if (request.model) argv.push("--model", request.model);
		if (request.resume) argv.push("--resume", request.resume);
		argv.push(...claudeAiOff(request));
		return argv;
	},

	firstRun: ["python3", "-c", CLAUDE_FIRST_RUN],

	firstRunEveryTurn: true,

	transcriptFiles: { glob: "projects/*/*.jsonl", id: /^([0-9a-f-]{36})\.jsonl$/i },

	transcript: transcriptEvents,

	screenReply: claudeScreenReply,

	// `--resume` with an id it has no transcript for (`__fixtures__/claude-resume-missing.*`).
	sessionMissing: (text) => /No conversation found with session ID/i.test(text),
};
