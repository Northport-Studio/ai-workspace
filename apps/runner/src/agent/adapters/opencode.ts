import type { AgentEvent, AgentTodo } from "@yard/shared/contract";
import { type AgentAdapter, describeTool, type TurnRequest, safeJson, toolInput, toolOutput, usageLimitOf } from "../adapter.ts";

/** The provider an account's own base URL becomes in opencode's config. */
export const OPENCODE_CUSTOM_PROVIDER = "yard";

const TODO_STATUS = new Set(["pending", "in_progress", "completed"]);

/** The `--model` opencode wants (`provider/model`): a bare model is OpenAI's, or the account's endpoint's. */
function modelRef(request: TurnRequest): string | null {
	if (!request.model) return null;
	if (request.baseUrl) return `${OPENCODE_CUSTOM_PROVIDER}/${request.model}`;
	return request.model.includes("/") ? request.model : `openai/${request.model}`;
}

/**
 * The config opencode reads from `OPENCODE_CONFIG_CONTENT`: every permission allowed (the box is the sandbox; none at
 * all for a turn without tools), no updates or sharing, and with a base URL an `@ai-sdk/openai-compatible` provider
 * for it, since opencode does not read `OPENAI_BASE_URL`. The key itself stays in `OPENAI_API_KEY`, referenced.
 */
export function opencodeConfig(request: TurnRequest): Record<string, unknown> {
	const config: Record<string, unknown> = { $schema: "https://opencode.ai/config.json", permission: request.tools === false ? "deny" : "allow", autoupdate: false, share: "disabled" };
	if (request.baseUrl) {
		config.provider = {
			[OPENCODE_CUSTOM_PROVIDER]: {
				npm: "@ai-sdk/openai-compatible",
				name: "Your endpoint",
				options: { baseURL: request.baseUrl, apiKey: "{env:OPENAI_API_KEY}" },
				models: request.model ? { [request.model]: { name: request.model } } : {},
			},
		};
	}
	const model = modelRef(request);
	if (model) config.model = model;
	return config;
}

/**
 * `opencode run --format json`: one JSON event per line, each carrying the session id and a `part` (`step_start`,
 * `text`, `tool_use` once the call has finished, `step_finish` with that step's tokens, `error`). See
 * `__fixtures__/opencode.jsonl`. The prompt is read from stdin.
 */
export const opencode: AgentAdapter = {
	argv(request) {
		const argv = ["opencode", "run", "--format", "json"];
		const model = modelRef(request);
		if (model) argv.push("--model", model);
		if (request.resume) argv.push("--session", request.resume);
		return argv;
	},

	env(request) {
		// Its config, sessions and caches all go under the XDG directories: kept in the account's directory.
		const env: Record<string, string> = { OPENCODE_CONFIG_CONTENT: JSON.stringify(opencodeConfig(request)), OPENCODE_DISABLE_AUTOUPDATE: "1" };
		if (request.credsDir) {
			env.XDG_CONFIG_HOME = `${request.credsDir}/config`;
			env.XDG_DATA_HOME = `${request.credsDir}/data`;
			env.XDG_STATE_HOME = `${request.credsDir}/state`;
			env.XDG_CACHE_HOME = `${request.credsDir}/cache`;
		}
		if (request.apiKey) env.OPENAI_API_KEY = request.apiKey;
		return env;
	},

	parse(line, state) {
		const msg = safeJson(line);
		if (!msg) return [];
		const events: AgentEvent[] = [];
		const part = (msg.part ?? {}) as Record<string, unknown>;

		// Every line names the session; the first step announces it (`streamed` marks that it was, as no text is streamed).
		if (msg.type === "step_start" && typeof msg.sessionID === "string" && !state.streamed) {
			state.streamed = true;
			events.push({ type: "session", id: msg.sessionID });
		} else if (msg.type === "text" && typeof part.text === "string" && part.text) {
			events.push({ type: "message", text: part.text });
		} else if (msg.type === "tool_use") {
			// Reported once, when the call has ended: its start and end together.
			const id = String(part.callID ?? part.id ?? "");
			const tool = String(part.tool ?? "tool");
			const call = (part.state ?? {}) as { status?: string; input?: Record<string, unknown>; output?: unknown; error?: unknown };
			const input = call.input ? { ...call.input, path: call.input.filePath ?? call.input.path } : undefined;
			const described = describeTool(tool, input);
			events.push({ type: "tool", id, phase: "start", ...described, input: toolInput(call.input) });
			const todos = (call.input as { todos?: { content?: unknown; status?: unknown }[] } | undefined)?.todos;
			if (tool === "todowrite" && Array.isArray(todos)) {
				events.push({ type: "todos", items: todos.flatMap((t): AgentTodo[] => (typeof t.content === "string" && TODO_STATUS.has(String(t.status)) ? [{ text: t.content, status: t.status as AgentTodo["status"] }] : [])) });
			}
			events.push({ type: "tool", id, phase: "end", ...described, ok: call.status === "completed", output: toolOutput(call.status === "error" ? call.error : call.output) });
		} else if (msg.type === "step_finish") {
			if (part.reason === "stop") state.sawResult = true;
			const tokens = part.tokens as { input?: number; output?: number; reasoning?: number; cache?: { read?: number; write?: number } } | undefined;
			const cost = typeof part.cost === "number" && part.cost > 0 ? part.cost : undefined;
			if (tokens && (tokens.input || tokens.output)) events.push({ type: "usage", inputTokens: tokens.input, outputTokens: (tokens.output ?? 0) + (tokens.reasoning ?? 0), cacheReadTokens: tokens.cache?.read || undefined, cacheWriteTokens: tokens.cache?.write || undefined, ...(cost ? { costUsd: cost } : {}) });
		} else if (msg.type === "error") {
			const error = (msg.error ?? {}) as { name?: string; data?: { message?: unknown; statusCode?: unknown } };
			const text = typeof error.data?.message === "string" && error.data.message ? error.data.message : String(error.name ?? "The agent reported an error.");
			events.push({ type: "error", message: text, auth: error.data?.statusCode === 401 || opencode.isAuthError(text) });
		}
		return events;
	},

	usageLimit: (text) => usageLimitOf(text),

	isAuthError(text) {
		return /401|incorrect api key|invalid[ _-]?api[ _-]?key|unauthorized|authentication (failed|error)|api key (is )?(missing|not (set|found|valid))/i.test(text);
	},
};
