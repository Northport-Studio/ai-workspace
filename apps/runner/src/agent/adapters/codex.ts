import type { AgentEvent, AgentTodo } from "@yard/shared/contract";
import { codexMcpArgs } from "../mcp.ts";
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
		if (request.mcp?.length) argv.push(...codexMcpArgs(request.mcp));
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
};
