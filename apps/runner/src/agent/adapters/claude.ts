import type { AgentEvent, AgentLimitWindow, AgentTodo } from "@yard/shared/contract";
import { type AgentAdapter, describeTool, safeJson, toolInput, toolOutput, usageLimitOf } from "../adapter.ts";

/**
 * Claude Code in print mode with `--output-format stream-json`: one JSON
 * object per line. See `__fixtures__/claude.jsonl` for a captured sample.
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

export const claude: AgentAdapter = {
	argv(request) {
		const argv = ["claude", "--print", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-mode", "bypassPermissions"];
		if (request.model) argv.push("--model", request.model);
		if (request.resume) argv.push("--resume", request.resume);
		return argv;
	},

	env(request) {
		const env: Record<string, string> = { CLAUDE_CODE_ENTRYPOINT: "yard", DISABLE_AUTOUPDATER: "1" };
		// A config dir forces file-based credentials instead of a system keychain.
		if (request.credsDir) env.CLAUDE_CONFIG_DIR = request.credsDir;
		if (request.apiKey) env.ANTHROPIC_API_KEY = request.apiKey;
		if (request.effort) env.CLAUDE_CODE_EFFORT_LEVEL = request.effort;
		return env;
	},

	parse(line, state) {
		const msg = safeJson(line);
		if (!msg) return [];
		const events: AgentEvent[] = [];

		if (msg.type === "system" && msg.subtype === "init" && typeof msg.session_id === "string") {
			events.push({ type: "session", id: msg.session_id, ...(typeof msg.model === "string" && msg.model ? { model: msg.model } : {}) });
		} else if (msg.type === "stream_event") {
			const event = msg.event as { type?: string; delta?: { type?: string; text?: string } } | undefined;
			if (event?.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
				state.streamed = true;
				events.push({ type: "text.delta", text: event.delta.text });
			}
		} else if (msg.type === "assistant") {
			const content = ((msg.message as { content?: unknown })?.content ?? []) as { type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }[];
			for (const block of content) {
				if (block.type === "text" && block.text) {
					// With partial messages on, the text already went out as deltas.
					events.push({ type: "message", text: block.text });
				} else if (block.type === "tool_use" && block.id && block.name) {
					if (block.name === "TodoWrite") {
						const todos = ((block.input?.todos as { content?: string; status?: string }[]) ?? []).map(
							(t): AgentTodo => ({ text: String(t.content ?? ""), status: t.status === "completed" ? "completed" : t.status === "in_progress" ? "in_progress" : "pending" }),
						);
						events.push({ type: "todos", items: todos });
					}
					const described = describeTool(block.name, block.input);
					state.tools.set(block.id, described);
					events.push({ type: "tool", id: block.id, phase: "start", ...described, input: toolInput(block.input) });
				}
			}
			state.streamed = false;
		} else if (msg.type === "user") {
			const content = ((msg.message as { content?: unknown })?.content ?? []) as { type: string; tool_use_id?: string; is_error?: boolean; content?: unknown }[];
			if (Array.isArray(content)) {
				for (const block of content) {
					if (block.type !== "tool_result" || !block.tool_use_id) continue;
					const started = state.tools.get(block.tool_use_id);
					if (started) events.push({ type: "tool", id: block.tool_use_id, phase: "end", ...started, ok: !block.is_error, output: toolOutput(block.content) });
				}
			}
		} else if (msg.type === "rate_limit_event") {
			const windows = limitWindows(msg.rate_limit_info);
			if (windows.length) events.push({ type: "limits", windows });
		} else if (msg.type === "result") {
			state.sawResult = true;
			const usage = msg.usage as { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } | undefined;
			if (usage || typeof msg.total_cost_usd === "number") {
				// `input_tokens` leaves out what came from (or went into) the prompt cache, which is most of a long turn.
				events.push({
					type: "usage",
					inputTokens: usage?.input_tokens,
					outputTokens: usage?.output_tokens,
					cacheReadTokens: usage?.cache_read_input_tokens,
					cacheWriteTokens: usage?.cache_creation_input_tokens,
					costUsd: typeof msg.total_cost_usd === "number" ? msg.total_cost_usd : undefined,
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
		return /invalid api key|please run \/login|oauth token (has )?expired|authentication_error|not logged in/i.test(text);
	},
};
