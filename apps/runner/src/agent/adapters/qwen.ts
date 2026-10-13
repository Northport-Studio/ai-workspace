import type { AgentEvent, AgentTodo } from "@yard/shared/contract";
import { type AgentAdapter, describeTool, safeJson, toolInput, toolOutput, usageLimitOf } from "../adapter.ts";

/** Where a key goes when the account names no base URL: Alibaba Cloud Model Studio (DashScope), international. */
export const DASHSCOPE_BASE_URL = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";

/** Qwen Code's tool names → the names `describeTool` knows. */
const TOOL_NAMES: Record<string, string> = {
	run_shell_command: "bash",
	read_file: "read",
	read_many_files: "read",
	write_file: "write",
	edit: "edit",
	notebook_edit: "notebookedit",
	grep_search: "grep",
	glob: "glob",
	web_fetch: "webfetch",
	web_search: "websearch",
	todo_write: "todowrite",
	agent: "agent",
};

const TODO_STATUS = new Set(["pending", "in_progress", "completed"]);

/**
 * Qwen Code (`qwen`) headless, with `--output-format stream-json`: Claude Code's shape (`system` init, `assistant`
 * messages with `text` and `tool_use` blocks, `user` messages with `tool_result` blocks, a final `result` with the
 * turn's usage). See `__fixtures__/qwen.jsonl`. It runs on an OpenAI-compatible key: DashScope's unless the account
 * names another base URL. Its own sandbox is not used because the turn already runs inside a box.
 */
export const qwen: AgentAdapter = {
	argv(request) {
		const argv = ["qwen", "--output-format", "stream-json", "--yolo", "--auth-type", "openai"];
		if (request.model) argv.push("--model", request.model);
		if (request.resume) argv.push("--resume", request.resume);
		// No tools for a one-shot question: the built-in ones are left out, and a call to any that is left ends the run.
		if (request.tools === false) argv.push("--core-tools", "none", "--max-tool-calls", "0");
		return argv;
	},

	env(request) {
		const env: Record<string, string> = { QWEN_CODE_SUPPRESS_YOLO_WARNING: "1" };
		// Settings, sessions and memory live under QWEN_HOME instead of ~/.qwen.
		if (request.credsDir) env.QWEN_HOME = request.credsDir;
		if (request.apiKey) {
			env.OPENAI_API_KEY = request.apiKey;
			env.OPENAI_BASE_URL = request.baseUrl || DASHSCOPE_BASE_URL;
		}
		if (request.baseUrl && request.model) env.OPENAI_MODEL = request.model;
		return env;
	},

	parse(line, state) {
		const msg = safeJson(line);
		if (!msg) return [];
		const events: AgentEvent[] = [];

		if (msg.type === "system" && msg.subtype === "init" && typeof msg.session_id === "string") {
			events.push({ type: "session", id: msg.session_id, ...(typeof msg.model === "string" && msg.model ? { model: msg.model } : {}) });
		} else if (msg.type === "assistant") {
			const content = ((msg.message as { content?: unknown })?.content ?? []) as { type?: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }[];
			for (const block of Array.isArray(content) ? content : []) {
				// A failed request comes back as an assistant text too; the `result` line reports it as the error.
				if (block.type === "text" && block.text && !block.text.startsWith("[API Error")) events.push({ type: "message", text: block.text });
				else if (block.type === "tool_use" && block.id) {
					const name = String(block.name ?? "tool");
					const described = describeTool(TOOL_NAMES[name] ?? name, block.input);
					state.tools.set(block.id, described);
					events.push({ type: "tool", id: block.id, phase: "start", ...described, input: toolInput(block.input) });
					const todos = (block.input as { todos?: { content?: unknown; status?: unknown }[] } | undefined)?.todos;
					if (name === "todo_write" && Array.isArray(todos)) {
						const items = todos.flatMap((t): AgentTodo[] => (typeof t.content === "string" && TODO_STATUS.has(String(t.status)) ? [{ text: t.content, status: t.status as AgentTodo["status"] }] : []));
						events.push({ type: "todos", items });
					}
				}
			}
		} else if (msg.type === "user") {
			const content = ((msg.message as { content?: unknown })?.content ?? []) as { type?: string; tool_use_id?: string; is_error?: boolean; content?: unknown }[];
			for (const block of Array.isArray(content) ? content : []) {
				if (block.type !== "tool_result" || !block.tool_use_id) continue;
				const known = state.tools.get(block.tool_use_id) ?? { kind: "other" as const, label: "Tool" };
				events.push({ type: "tool", id: block.tool_use_id, phase: "end", ...known, ok: !block.is_error, output: toolOutput(block.content) });
			}
		} else if (msg.type === "result") {
			state.sawResult = true;
			// The usage of the whole turn. Cached tokens are counted inside `input_tokens`: taken out, as for Codex.
			const usage = msg.usage as { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } | undefined;
			const cached = usage?.cache_read_input_tokens ?? 0;
			if (usage && (usage.input_tokens || usage.output_tokens)) events.push({ type: "usage", inputTokens: usage.input_tokens === undefined ? undefined : Math.max(0, usage.input_tokens - cached), outputTokens: usage.output_tokens, cacheReadTokens: cached || undefined });
			if (msg.is_error) {
				const text = String((msg.error as { message?: unknown } | undefined)?.message ?? (typeof msg.result === "string" ? msg.result : "") ?? "") || "The agent reported an error.";
				events.push({ type: "error", message: text, auth: qwen.isAuthError(text) });
			}
		}
		return events;
	},

	usageLimit: (text) => usageLimitOf(text),

	isAuthError(text) {
		return /401|invalid[ _-]?api[ _-]?key|incorrect api key|unauthorized|authentication (failed|error)|no api key|api key (is )?(missing|not (set|found|valid))/i.test(text);
	},
};
