import type { SelectOption } from "@horus/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { CatalogAgent } from "./agent-accounts.svelte.ts";

/** The default agent of a workspace or an organization, as the API stores it. */
export interface AgentDefaults {
	defaultAgent: string | null;
	defaultModel: string | null;
	defaultEffort: string | null;
}

/** `GET /v1/agent/catalog`: the agents that exist, with their models and effort levels. */
export async function loadAgentCatalog(): Promise<CatalogAgent[]> {
	return (await unwrap(api.GET("/v1/agent/catalog"))).agents as CatalogAgent[];
}

/** One select value for agent and model: `claude:opus`, `claude:` for the agent's own default model, `` for none. */
export const modelValue = (defaults: AgentDefaults): string => (defaults.defaultAgent ? `${defaults.defaultAgent}:${defaults.defaultModel ?? ""}` : "");

/** "Claude Code · Opus" for every model of every agent, after an entry that sets no default. Values are unique. */
export function modelOptions(catalog: CatalogAgent[], none: string, current: AgentDefaults): SelectOption[] {
	const options: SelectOption[] = [{ value: "", label: none }];
	for (const agent of catalog) {
		// The catalog lists the agent's own default as a model with an empty id; an agent without any gets one entry.
		if (!agent.models.some((model) => model.id === "")) options.push({ value: `${agent.provider}:`, label: agent.name });
		for (const model of agent.models) options.push({ value: `${agent.provider}:${model.id}`, label: `${agent.name} · ${model.name}` });
	}
	// A stored default the catalog no longer lists stays visible (and selected) until it is changed.
	const value = modelValue(current);
	if (value && !options.some((option) => option.value === value)) options.push({ value, label: [current.defaultAgent, current.defaultModel].filter(Boolean).join(" · ") });
	return options;
}

export function effortOptions(catalog: CatalogAgent[], provider: string | null): SelectOption[] {
	const efforts = catalog.find((agent) => agent.provider === provider)?.efforts ?? [];
	return efforts.length ? [{ value: "", label: "Default effort" }, ...efforts.map((effort) => ({ value: effort, label: `${effort[0]!.toUpperCase()}${effort.slice(1)} effort` }))] : [];
}

/** The defaults a pick in the model select stands for. The effort is kept when the new agent offers it. */
export function pickModel(catalog: CatalogAgent[], value: string, effort: string | null): AgentDefaults {
	if (!value) return { defaultAgent: null, defaultModel: null, defaultEffort: null };
	const at = value.indexOf(":");
	const provider = value.slice(0, at);
	const model = value.slice(at + 1);
	const efforts = catalog.find((agent) => agent.provider === provider)?.efforts ?? [];
	return { defaultAgent: provider, defaultModel: model || null, defaultEffort: effort && efforts.includes(effort) ? effort : null };
}
