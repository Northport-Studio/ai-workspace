/**
 * "Who reviews" and "Ask before" of the Agents settings: the choices of the reviewer picker, and what the Ask before
 * list offers when Merging to main is off it.
 */
import { AGENT_CATALOG } from "@yard/shared/contract";
import type { GoalAlwaysAskItem } from "@yard/shared/ui";

/** The workspace's agents as the picker names them: "Codex, GPT-6.1", the agent's own model when it has one. */
export function reviewerChoices(agents: readonly { id: string; provider: string; name: string; model: string | null; enabled: boolean }[]): { value: string; label: string }[] {
	const modelName = (provider: string, model: string | null) => (model ? (AGENT_CATALOG.find((one) => one.provider === provider)?.models.find((m) => m.id === model)?.name ?? model) : null);
	return [
		{ value: "", label: "Nobody" },
		...agents.filter((agent) => agent.enabled).map((agent) => {
			const model = modelName(agent.provider, agent.model);
			return { value: agent.id, label: model ? `${agent.name}, ${model}` : agent.name };
		}),
	];
}

/** Offered back once removed: with it, nothing merges a project but a person's Merge. */
export const ASK_BEFORE_OFFER: GoalAlwaysAskItem = { kind: "merge", label: "Merging to main" };
