import { api, unwrap } from "#lib/api.ts";
import type { CatalogAgent } from "./agent-accounts.svelte.ts";
export { modelValue, modelOptions, effortOptions, pickModel } from "#lib/format/agent-defaults.ts";

/** The default agent of a workspace or an organization, as the API stores it. */
export interface AgentDefaults {
	defaultAgent: string | null;
	defaultModel: string | null;
	defaultEffort: string | null;
}

/**
 * The agent Ask and a new composer talk to: the project's default agent, else the organization's, else none (the
 * caller falls back to `claude`). Pass it to `AskSession` as `agent: () => askAgent(shell.project, org.org)`.
 */
export function askAgent(project: Pick<AgentDefaults, "defaultAgent"> | null | undefined, org?: Pick<AgentDefaults, "defaultAgent"> | null): string | null {
	return project?.defaultAgent || org?.defaultAgent || null;
}

/** `GET /v1/agent/catalog`: the agents that exist, with their models and effort levels; in a workspace, also those its mods add. */
export async function loadAgentCatalog(workspaceId?: string): Promise<CatalogAgent[]> {
	return (await unwrap(api.GET("/v1/agent/catalog", { params: { query: workspaceId ? { workspace: workspaceId } : {} } }))).agents as CatalogAgent[];
}
