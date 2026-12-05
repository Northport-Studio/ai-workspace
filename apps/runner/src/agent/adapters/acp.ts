import { posix } from "node:path";
import type { AgentEvent, AgentProvider, AgentTodo, ToolKind } from "@yard/shared/contract";
import { type AgentAdapter, type ParseState, safeJson, toolInput, toolOutput, usageLimitOf } from "../adapter.ts";

export interface AcpAdapterOptions {
	provider: AgentProvider;
	/** The agent's command, speaking ACP on its stdio. */
	command: string[];
	/** The environment variable the agent reads the person's API key from. */
	envKey: string;
	/** The environment variable that moves the agent's config directory: each turn gets its own, so nothing in the workspace home can answer for it. */
	homeEnv: string;
	/** The folders of that directory the agent keeps its sessions in, kept per chat so a later turn can load them. */
	transcriptDirs: string[];
}

/** ACP's tool kinds, as Yard groups steps. */
const KINDS: Record<string, ToolKind> = { read: "read", fetch: "read", edit: "edit", delete: "edit", move: "edit", search: "search", execute: "run" };

/** What was written since the last finished block: the reply goes out in pieces, then whole, as with the other CLIs. */
function flush(state: ParseState): AgentEvent[] {
	const text = state.pendingText;
	state.pendingText = "";
	return text ? [{ type: "message", text }] : [];
}

const STOPS: Record<string, string> = { max_tokens: "ran out of tokens", max_turn_requests: "reached its limit of steps", refusal: "refused to go on" };

const AUTH = /auth_required|authentication (failed|required)|not (logged|signed) in|please (log|sign) in|unauthori[sz]ed|\b401\b|invalid[\w ]*(api[-_ ]?key|credentials)|incorrect api key/i;

/**
 * Any agent that speaks the Agent Client Protocol. The two-way conversation happens in the box, in `yard-acp`
 * (docker/box/yard-acp.ts), whose JSON lines are all this reads: nothing here depends on one agent's output. See
 * `__fixtures__/acp.jsonl`.
 */
export function acpAdapter({ provider, command, envKey, homeEnv, transcriptDirs }: AcpAdapterOptions): AgentAdapter {
	return {
		argv: (request) => ["bun", posix.join(request.toolsDir, "yard-acp.ts"), "--key-env", envKey, ...(request.model ? ["--model", request.model] : []), ...(request.resume ? ["--resume", request.resume] : []), "--", ...command],

		// Per call and in the environment only: `yard-acp` hands it to the agent and never prints it.
		env: (request): Record<string, string> => ({ ...(request.credsDir ? { [homeEnv]: request.credsDir } : {}), ...(request.apiKey ? { [envKey]: request.apiKey } : {}) }),

		transcriptDirs,

		parse(line, state) {
			const msg = safeJson(line);
			if (!msg) return [];
			if (msg.type === "session" && typeof msg.id === "string") return [{ type: "session", id: msg.id, ...(typeof msg.model === "string" ? { model: msg.model } : {}) }];
			if (msg.type === "text" && typeof msg.text === "string") {
				state.pendingText = (state.pendingText ?? "") + msg.text;
				return [{ type: "text.delta", text: msg.text }];
			}
			if (msg.type === "tool" && typeof msg.id === "string") {
				const events = flush(state);
				const known = state.tools.get(msg.id);
				const kind = (known?.kind ?? KINDS[String(msg.kind)] ?? "other") as ToolKind;
				const label = typeof msg.title === "string" && msg.title ? msg.title : (known?.label ?? "Tool");
				const detail = typeof msg.path === "string" ? msg.path : undefined;
				if (!known) {
					state.tools.set(msg.id, { kind, label });
					events.push({ type: "tool", id: msg.id, phase: "start", kind, label, ...(detail ? { detail } : {}), input: toolInput(msg.input) });
				}
				if (msg.status === "completed" || msg.status === "failed") events.push({ type: "tool", id: msg.id, phase: "end", kind, label, ...(detail ? { detail } : {}), ok: msg.status === "completed", output: toolOutput(msg.content ?? msg.output) });
				return events;
			}
			if (msg.type === "plan" && Array.isArray(msg.items)) {
				const items = (msg.items as { text?: unknown; status?: unknown }[]).flatMap((i): AgentTodo[] => (typeof i?.text === "string" && (i.status === "pending" || i.status === "in_progress" || i.status === "completed") ? [{ text: i.text, status: i.status }] : []));
				return [{ type: "todos", items }];
			}
			if (msg.type === "usage" && typeof msg.used === "number") return [{ type: "usage", contextTokens: msg.used, ...(typeof msg.size === "number" ? { contextWindow: msg.size } : {}) }];
			if (msg.type === "stop") {
				state.sawResult = true;
				const events = flush(state);
				const tokens = msg.tokens as { inputTokens?: unknown; outputTokens?: unknown; cachedReadTokens?: unknown; cachedWriteTokens?: unknown } | undefined;
				if (typeof tokens?.inputTokens === "number" || typeof tokens?.outputTokens === "number") {
					const number = (value: unknown) => (typeof value === "number" ? value : undefined);
					events.push({ type: "usage", inputTokens: number(tokens.inputTokens), outputTokens: number(tokens.outputTokens), cacheReadTokens: number(tokens.cachedReadTokens), cacheWriteTokens: number(tokens.cachedWriteTokens) });
				}
				const why = STOPS[String(msg.stopReason)];
				if (why) events.push({ type: "error", message: `The agent (${provider}) ${why}.` });
				return events;
			}
			if (msg.type === "error") {
				const text = typeof msg.message === "string" ? msg.message : `The agent (${provider}) reported an error.`;
				return [...flush(state), { type: "error", message: text, auth: msg.code === "auth_required" || AUTH.test(text) }];
			}
			return [];
		},

		isAuthError: (text) => AUTH.test(text),
		usageLimit: (text) => usageLimitOf(text),
		sessionMissing: (text) => safeJson(text)?.code === "session_missing",
	};
}
