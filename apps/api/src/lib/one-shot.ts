import { newId, RequestError } from "@yard/shared";
import type { AgentChoice, AgentEvent } from "@yard/shared/contract";
import type { AppDeps } from "../deps.ts";
import type { ResolvedAgent } from "./agents.ts";

/**
 * One question to a model, answered as text: a turn with no tools, on the asking person's own agent account, in the
 * workspace's box (the `suggestName` pattern in naming.ts). Insights ("ask") and incident drafts use it, so Yard needs
 * no model SDK and stores no model keys: it asks through the agents people already connected.
 */

/** Providers whose CLI can run with every tool off (a captured no-tools run backs each). */
const NO_TOOLS: Partial<Record<ResolvedAgent["provider"], true>> = { claude: true, fake: true };

export const ONE_SHOT_TIMEOUT_MS = 60_000;

export class OneShotError extends RequestError {}

export interface OneShotAnswer {
	text: string;
	provider: ResolvedAgent["provider"];
	model: string | null;
	/** What the turn reported it used (`usage` events, added up); 0 when it said nothing. */
	usage: { inputTokens: number; outputTokens: number };
}

/**
 * Resolves the person's agent and asks. Throws `agent_required` (no account), `agent_unsupported` (a CLI that cannot
 * run without tools), `runner_offline`, or `agent_failed` / `agent_timeout` when no usable answer came.
 */
export async function askOnce(
	deps: Pick<AppDeps, "links" | "agents">,
	input: { runnerId: string; workspaceId: string; userId: string; prompt: string; timeoutMs?: number; /** The agent the person picked; their default when absent. */ choice?: AgentChoice },
): Promise<OneShotAnswer> {
	let agent: ResolvedAgent;
	try {
		agent = await deps.agents.resolve(input.userId, input.choice ?? {}, { workspaceId: input.workspaceId });
	} catch {
		throw new OneShotError(409, "agent_required", "Connect an agent account (Claude Code) under Account → Agents to ask questions.");
	}
	if (!NO_TOOLS[agent.provider]) throw new OneShotError(409, "agent_unsupported", "Questions are answered by Claude Code: connect a Claude Code account under Account → Agents (Codex and Cursor cannot answer without tools yet).");
	if (!deps.links.isOnline(input.runnerId)) throw new OneShotError(409, "runner_offline", "This workspace's computer is offline.");
	const model = agent.provider === "fake" ? "fake" : agent.model;
	const turnId = newId("evc");
	try {
		agent = await deps.agents.beginTurn(turnId, input.userId, agent);
		const stream = await deps.links.openStream(
			input.runnerId,
			"agent.turn",
			{ workspaceId: input.workspaceId, turnId, provider: agent.provider, model: model ?? undefined, prompt: input.prompt, ...(await deps.agents.turnSecretsIn(agent, input.userId, input.workspaceId, input.runnerId)), tools: false },
			{ timeoutMs: 30_000 },
		);
		const usage = { inputTokens: 0, outputTokens: 0 };
		const outcome = await new Promise<{ text: string | null; error: string | null }>((resolve) => {
			const parts: string[] = [];
			let failure: string | null = null;
			const timer = setTimeout(() => {
				stream.write({ type: "cancel" });
				stream.close();
				resolve({ text: null, error: "timeout" });
			}, input.timeoutMs ?? ONE_SHOT_TIMEOUT_MS);
			const settle = (value: { text: string | null; error: string | null }) => {
				clearTimeout(timer);
				stream.close();
				resolve(value);
			};
			stream.onData((chunk) => {
				const event = chunk as AgentEvent;
				if (event.type === "message") parts.push(event.text);
				else if (event.type === "error") failure = event.message;
				else if (event.type === "usage") {
					usage.inputTokens += Math.max(0, Math.round(event.inputTokens ?? 0));
					usage.outputTokens += Math.max(0, Math.round(event.outputTokens ?? 0));
				}
				else if (event.type === "credentials") void deps.agents.takeTurnCredentials(turnId, agent, input.userId, event.bundle).catch(() => {});
				else if (event.type === "done") settle(failure || event.code !== 0 ? { text: null, error: failure ?? `exit ${event.code}` } : { text: parts.join("\n"), error: null });
			});
			stream.onEnd((info) => settle(failure || info.error ? { text: null, error: failure ?? info.error ?? "ended" } : { text: parts.join("\n") || null, error: parts.length ? null : "no answer" }));
		});
		if (outcome.error === "timeout") throw new OneShotError(504, "agent_timeout", "The agent did not answer within a minute.");
		if (!outcome.text) throw new OneShotError(502, "agent_failed", `The agent did not answer${outcome.error ? `: ${outcome.error.slice(0, 200)}` : "."}`);
		return { text: outcome.text, provider: agent.provider, model, usage };
	} finally {
		deps.agents.endTurn(turnId);
	}
}

/** The first JSON object in a reply (fenced or not), or null. */
export function firstJsonObject(text: string): unknown {
	const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1];
	for (const candidate of [fenced, text]) {
		if (!candidate) continue;
		const start = candidate.indexOf("{");
		const end = candidate.lastIndexOf("}");
		if (start === -1 || end <= start) continue;
		try {
			return JSON.parse(candidate.slice(start, end + 1));
		} catch {
			// try the next candidate
		}
	}
	return null;
}
