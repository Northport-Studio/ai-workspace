import type { AgentEvent } from "@yard/shared/contract";
import { type AgentAdapter, describeTool, safeJson, toolInput, toolOutput, usageLimitOf } from "../adapter.ts";

/**
 * Cursor's CLI in print mode with `--output-format stream-json`. Its events
 * resemble Claude Code's (`system`/`assistant`/`result`) with tool calls as
 * separate `tool_call` events. See `__fixtures__/cursor.jsonl`.
 */
export const cursor: AgentAdapter = {
	argv(request) {
		const argv = ["cursor-agent", "--print", "--output-format", "stream-json", "--force"];
		if (request.model) argv.push("--model", request.model);
		if (request.resume) argv.push("--resume", request.resume);
		return argv;
	},

	env(request) {
		// Cursor keeps its login under the config home.
		const env: Record<string, string> = {};
		if (request.credsDir) {
			env.XDG_CONFIG_HOME = request.credsDir;
			env.CURSOR_CONFIG_DIR = `${request.credsDir}/cursor`;
		}
		if (request.apiKey) env.CURSOR_API_KEY = request.apiKey;
		return env;
	},

	parse(line, state) {
		const msg = safeJson(line);
		if (!msg) return [];
		const events: AgentEvent[] = [];

		if (msg.type === "system" && typeof msg.session_id === "string") {
			events.push({ type: "session", id: msg.session_id, ...(typeof msg.model === "string" && msg.model ? { model: msg.model } : {}) });
		} else if (msg.type === "assistant") {
			const content = ((msg.message as { content?: unknown })?.content ?? []) as { type: string; text?: string }[];
			for (const block of Array.isArray(content) ? content : []) if (block.type === "text" && block.text) events.push({ type: "message", text: block.text });
		} else if (msg.type === "tool_call") {
			const id = String(msg.call_id ?? msg.id ?? "");
			const call = (msg.tool_call ?? {}) as Record<string, { args?: Record<string, unknown>; result?: { success?: unknown; error?: unknown } }>;
			const name = Object.keys(call)[0] ?? "tool";
			const described = describeTool(name.replace(/ToolCall$/, ""), call[name]?.args);
			if (msg.subtype === "started") {
				state.tools.set(id, described);
				events.push({ type: "tool", id, phase: "start", ...described, input: toolInput(call[name]?.args) });
			} else if (msg.subtype === "completed") {
				const result = call[name]?.result;
				events.push({ type: "tool", id, phase: "end", ...(state.tools.get(id) ?? described), ok: true, output: toolOutput(result?.error ?? result?.success) });
			}
		} else if (msg.type === "result") {
			state.sawResult = true;
			if (msg.is_error) {
				const text = typeof msg.result === "string" ? msg.result : "The agent reported an error.";
				events.push({ type: "error", message: text, auth: cursor.isAuthError(text) });
			}
		}
		return events;
	},

	usageLimit: (text) => usageLimitOf(text),

	isAuthError(text) {
		return /not (logged|signed) in|authentication (failed|required)|please (log|sign) in|cursor-agent login/i.test(text);
	},
};
