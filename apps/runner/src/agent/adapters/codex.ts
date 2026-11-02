import type { AgentEvent, AgentModelInfo, AgentTodo } from "@yard/shared/contract";
import { type AgentAdapter, describeTool, type ParseState, safeJson, toolInput, toolOutput, usageLimitOf } from "../adapter.ts";

/**
 * The settings that answer the Codex TUI's first-run screens (`__fixtures__/interactive-first-run.txt`), added to the
 * account's `config.toml`: the folder's trust (`-c` does not skip that screen) and no update check, whose prompt would
 * take the first thing typed as its answer. A top-level key goes before the first table. Run in the box with the
 * config dir and the working directory appended.
 */
const CODEX_FIRST_RUN = `
import json, os, sys
d, cwd = sys.argv[1], sys.argv[2]
path = os.path.join(d, "config.toml")
try:
    with open(path) as f: text = f.read()
except Exception: text = ""
table = "[projects.%s]" % json.dumps(cwd)
if "check_for_update_on_startup" not in text:
    text = "check_for_update_on_startup = false\\n" + text
if table not in text:
    text = text.rstrip("\\n") + ("\\n\\n" if text.strip() else "") + table + "\\ntrust_level = \\"trusted\\"\\n"
with open(path, "w") as f: f.write(text)
`;

const texts = (content: unknown): string => (Array.isArray(content) ? content.map((c: { text?: unknown }) => (typeof c?.text === "string" ? c.text : "")).join("") : "");

/** The command a `CommandExecution` ran: the script of `bash -lc <script>`, else the words joined. */
function commandOf(command: unknown): string {
	if (typeof command === "string") return command;
	if (!Array.isArray(command)) return "";
	const words = command.map(String);
	const c = words.indexOf("-lc") === -1 ? words.indexOf("-c") : words.indexOf("-lc");
	return c !== -1 && words[c + 1] !== undefined ? words[c + 1]! : words.join(" ");
}

/**
 * Codex's own record of a session, `sessions/<y>/<m>/<d>/rollout-<time>-<id>.jsonl` under its home
 * (`__fixtures__/codex-rollout.jsonl`, written by the real CLI with its model answers scripted). What happened is told
 * by `event_msg` lines: `item_completed` with the person's `UserMessage` (the environment context Codex adds is no
 * such item), each `CommandExecution` and `AgentMessage`; `task_complete` ends a turn. Usage is the turn's as the last
 * `token_usage_record` says.
 */
/** How full the context is, from a rollout's `token_count` payload: what the last model call held, of the model's window. */
function contextOfTokenCount(payload: unknown): { contextTokens: number; contextWindow?: number } | null {
	const info = (payload as { info?: { last_token_usage?: { total_tokens?: unknown }; model_context_window?: unknown } } | undefined)?.info;
	const tokens = info?.last_token_usage?.total_tokens;
	if (typeof tokens !== "number") return null;
	return { contextTokens: tokens, ...(typeof info?.model_context_window === "number" ? { contextWindow: info.model_context_window } : {}) };
}

function rolloutEvents(line: string, state: ParseState): AgentEvent[] {
	const msg = safeJson(line);
	if (!msg) return [];
	const payload = (msg.payload ?? {}) as Record<string, unknown>;
	if (msg.type === "session_meta" && typeof payload.id === "string") return [{ type: "session", id: payload.id }];
	if (msg.type === "token_usage_record") {
		const usage = (payload.turn_token_usage ?? {}) as { input_tokens?: number; cached_input_tokens?: number; output_tokens?: number };
		const cached = usage.cached_input_tokens ?? 0;
		state.turnUsage = { type: "usage", inputTokens: usage.input_tokens === undefined ? undefined : Math.max(0, usage.input_tokens - cached), outputTokens: usage.output_tokens, cacheReadTokens: cached || undefined };
		return [];
	}
	if (msg.type !== "event_msg") return [];
	if (payload.type === "token_count") {
		const context = contextOfTokenCount(payload);
		if (context) state.turnUsage = { ...(state.turnUsage ?? { type: "usage" }), ...context };
		return [];
	}
	if (payload.type === "task_complete") {
		const events: AgentEvent[] = state.turnUsage ? [state.turnUsage] : [];
		state.turnUsage = null;
		state.mainIdle = true;
		return [...events, { type: "turn_end" }];
	}
	if (payload.type !== "item_completed") return [];
	const item = (payload.item ?? {}) as { type?: string; id?: string; content?: unknown; command?: unknown; aggregated_output?: string; exit_code?: number | null; status?: string; changes?: unknown };
	const id = typeof item.id === "string" ? item.id : "";
	if (item.type === "UserMessage") {
		const text = texts(item.content);
		state.mainIdle = false;
		return text.trim() ? [{ type: "terminal_input", text, uuid: id || text.slice(0, 64) }] : [];
	}
	if (item.type === "AgentMessage") {
		const text = texts(item.content);
		return text ? [{ type: "message", text }] : [];
	}
	if (item.type === "CommandExecution") {
		const command = commandOf(item.command);
		const described = describeTool("command_execution", { command });
		// Only its end is recorded: it starts and ends in the chat at once.
		return [
			{ type: "tool", id, phase: "start", ...described, input: toolInput(command) },
			{ type: "tool", id, phase: "end", ...described, ok: item.exit_code === 0 || (item.exit_code === undefined && item.status === "completed"), output: toolOutput(item.aggregated_output) },
		];
	}
	// Edits, as `exec --json` reports them (`changes` with paths); not captured from the TUI yet, so read only as far as they look alike.
	if (Array.isArray(item.changes)) {
		return (item.changes as { path?: unknown }[]).flatMap((change) => {
			if (typeof change?.path !== "string") return [];
			const described = describeTool("edit", { path: change.path });
			return [
				{ type: "tool" as const, id: `${id}:${change.path}`, phase: "start" as const, ...described },
				{ type: "tool" as const, id: `${id}:${change.path}`, phase: "end" as const, ...described, ok: true },
			];
		});
	}
	return [];
}

/**
 * `codex exec --json`: one JSON event per line (`thread.started`,
 * `item.started` / `item.completed`, `turn.completed`, …). See
 * `__fixtures__/codex.jsonl`. Its own sandbox is bypassed because the turn
 * already runs inside a box.
 */
export const codex: AgentAdapter = {
	argv(request) {
		const argv = ["codex", "exec"];
		if (request.resume) argv.push("resume", request.resume);
		argv.push("--json", "--skip-git-repo-check", "--dangerously-bypass-approvals-and-sandbox");
		if (request.model) argv.push("--model", request.model);
		if (request.effort) argv.push("-c", `model_reasoning_effort=${JSON.stringify(request.effort)}`);
		// `-` reads the prompt from stdin.
		argv.push("-");
		return argv;
	},

	env(request) {
		const env: Record<string, string> = {};
		if (request.credsDir) env.CODEX_HOME = request.credsDir;
		// `codex exec` reads CODEX_API_KEY; older builds and the SDKs underneath read OPENAI_API_KEY.
		if (request.apiKey) {
			env.CODEX_API_KEY = request.apiKey;
			env.OPENAI_API_KEY = request.apiKey;
		}
		return env;
	},

	parse(line, state) {
		const msg = safeJson(line);
		if (!msg) return [];
		const events: AgentEvent[] = [];
		const type = String(msg.type ?? "");

		if (type === "thread.started" && typeof msg.thread_id === "string") {
			events.push({ type: "session", id: msg.thread_id });
		} else if (type === "item.started" || type === "item.completed" || type === "item.updated") {
			const item = (msg.item ?? {}) as { id?: string; type?: string; text?: string; command?: string; aggregated_output?: string; status?: string; exit_code?: number | null; changes?: { path: string }[]; items?: { text: string; completed: boolean }[] };
			const id = item.id ?? "";
			if (item.type === "agent_message" && type === "item.completed" && item.text) {
				events.push({ type: "message", text: item.text });
			} else if (item.type === "command_execution") {
				const described = describeTool("command_execution", { command: item.command });
				if (type === "item.started") {
					state.tools.set(id, described);
					events.push({ type: "tool", id, phase: "start", ...described, input: toolInput(item.command) });
				} else if (type === "item.completed") {
					events.push({ type: "tool", id, phase: "end", ...(state.tools.get(id) ?? described), ok: item.exit_code === 0 || item.status === "completed", output: toolOutput(item.aggregated_output) });
				}
			} else if (item.type === "file_change" && type === "item.completed") {
				for (const change of item.changes ?? []) {
					const described = describeTool("edit", { path: change.path });
					events.push({ type: "tool", id: `${id}:${change.path}`, phase: "start", ...described });
					events.push({ type: "tool", id: `${id}:${change.path}`, phase: "end", ...described, ok: true });
				}
			} else if (item.type === "todo_list" && item.items) {
				// Codex marks items done or not; the first unfinished one is what it is working on.
				let current = false;
				const todos = item.items.map((t): AgentTodo => {
					if (t.completed) return { text: t.text, status: "completed" };
					if (!current) {
						current = true;
						return { text: t.text, status: "in_progress" };
					}
					return { text: t.text, status: "pending" };
				});
				events.push({ type: "todos", items: todos });
			}
		} else if (type === "turn.completed") {
			state.sawResult = true;
			const usage = msg.usage as { input_tokens?: number; cached_input_tokens?: number; output_tokens?: number } | undefined;
			// Codex counts cached tokens inside `input_tokens`: they are taken out so input means the same for every agent.
			const cached = usage?.cached_input_tokens ?? 0;
			if (usage) events.push({ type: "usage", inputTokens: usage.input_tokens === undefined ? undefined : Math.max(0, usage.input_tokens - cached), outputTokens: usage.output_tokens, cacheReadTokens: cached || undefined });
		} else if (type === "turn.failed" || type === "error") {
			const text = String((msg.error as { message?: string })?.message ?? msg.message ?? "The agent reported an error.");
			events.push({ type: "error", message: text, auth: codex.isAuthError(text) });
		}
		return events;
	},

	usageLimit: (text) => usageLimitOf(text),

	isAuthError(text) {
		return /not logged in|401 unauthorized|please (run )?`?codex login|token (is )?expired|refresh token/i.test(text);
	},

	// `--json` does not say which model ran: the session's own record does, its first `turn_context` line
	// (`__fixtures__/codex-rollout-turn-context.jsonl`), under `$CODEX_HOME/sessions/<y>/<m>/<d>/rollout-…-<id>.jsonl`.
	modelQuery(sessionId) {
		if (!/^[0-9a-f-]{8,64}$/i.test(sessionId)) return null;
		return ["sh", "-c", 'f=$(ls -t "${CODEX_HOME:-$HOME/.codex}"/sessions/*/*/*/rollout-*-"$1".jsonl 2>/dev/null | head -n 1); [ -n "$f" ] && grep -m 1 \'"type":"turn_context"\' "$f"', "sh", sessionId];
	},

	// Nor how full its context is: the session's last `token_count` line does (`__fixtures__/codex-rollout.jsonl`).
	contextQuery(sessionId) {
		if (!/^[0-9a-f-]{8,64}$/i.test(sessionId)) return null;
		return ["sh", "-c", 'f=$(ls -t "${CODEX_HOME:-$HOME/.codex}"/sessions/*/*/*/rollout-*-"$1".jsonl 2>/dev/null | head -n 1); [ -n "$f" ] && grep \'"type":"token_count"\' "$f" | tail -n 1', "sh", sessionId];
	},

	contextOf(stdout) {
		return contextOfTokenCount(safeJson(stdout.trim().split("\n").at(-1) ?? "")?.payload);
	},

	modelOf(stdout) {
		const line = safeJson(stdout.trim().split("\n")[0] ?? "");
		const model = (line?.payload as { model?: unknown } | undefined)?.model;
		return typeof model === "string" && model ? model.slice(0, 200) : null;
	},

	models: { argv: ["codex", "debug", "models"], parse: parseCodexModels },

	transcriptDirs: ["sessions"],

	// The TUI itself, with the same model, effort and sandbox as a turn; `resume <id>` carries the chat's session on.
	interactiveArgv(request) {
		const argv = ["codex"];
		if (request.model) argv.push("--model", request.model);
		// Its TUI otherwise installs and starts an app-server daemon (in its home, ~200 MB) that outlives it.
		argv.push("--dangerously-bypass-approvals-and-sandbox", "--disable", "daemon_auto_start");
		if (request.effort) argv.push("-c", `model_reasoning_effort=${JSON.stringify(request.effort)}`);
		if (request.resume) argv.push("resume", request.resume);
		return argv;
	},

	firstRun: ["python3", "-c", CODEX_FIRST_RUN],

	transcriptFiles: { glob: "sessions/*/*/*/rollout-*.jsonl", id: /-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i },

	transcript: rolloutEvents,

	// `exec resume` with an id it has no rollout for (`__fixtures__/codex-resume-missing.stderr`).
	sessionMissing: (text) => /no rollout found for thread id/i.test(text),
};

/**
 * What `codex debug models` prints (`__fixtures__/codex-debug-models.json`): the catalog the CLI offers the signed-in
 * account, refreshed from the provider, or the one built in when it cannot be. Only the models the CLI lists itself
 * (`visibility: "list"`) are offered, in its own order (`priority`).
 */
export function parseCodexModels(stdout: string): AgentModelInfo[] {
	const parsed = safeJson(stdout.trim());
	const models = Array.isArray(parsed?.models) ? (parsed.models as { slug?: unknown; display_name?: unknown; visibility?: unknown; priority?: unknown; supported_reasoning_levels?: { effort?: unknown }[] }[]) : [];
	return models
		.filter((m) => typeof m.slug === "string" && m.slug && m.visibility === "list")
		.sort((a, b) => (typeof a.priority === "number" ? a.priority : 999) - (typeof b.priority === "number" ? b.priority : 999))
		.slice(0, 100)
		.map((m) => ({
			id: String(m.slug).slice(0, 200),
			name: typeof m.display_name === "string" && m.display_name ? m.display_name.slice(0, 200) : String(m.slug),
			efforts: (m.supported_reasoning_levels ?? []).flatMap((level) => (typeof level.effort === "string" ? [level.effort.slice(0, 40)] : [])).slice(0, 20),
		}));
}
