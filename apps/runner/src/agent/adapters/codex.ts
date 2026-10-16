import type { AgentEvent, AgentModelInfo, AgentTodo } from "@yard/shared/contract";
import { type AgentAdapter, describeTool, safeJson, toolInput, toolOutput, usageLimitOf } from "../adapter.ts";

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

	modelOf(stdout) {
		const line = safeJson(stdout.trim().split("\n")[0] ?? "");
		const model = (line?.payload as { model?: unknown } | undefined)?.model;
		return typeof model === "string" && model ? model.slice(0, 200) : null;
	},

	models: { argv: ["codex", "debug", "models"], parse: parseCodexModels },

	transcriptDirs: ["sessions"],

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
