import type { ResolvedMcp } from "@yard/shared/protocol";
import type { AppDeps } from "../../deps.ts";
import { MCP_UNSUPPORTED_AGENTS } from "./mcp.ts";

/** What one agent turn gets of a person's integrations: the MCP servers its CLI starts with. */
export interface TurnIntegrations {
	servers: ResolvedMcp[];
}

/**
 * The MCP servers for a turn of this person in this organization: the ones registered (theirs win over the
 * organization's of the same name), with their secrets unsealed for this call only. An agent whose CLI cannot take
 * MCP servers gets none.
 */
export async function turnIntegrations(deps: Pick<AppDeps, "mcpServers">, input: { userId: string; orgId: string | null; agent: string }): Promise<TurnIntegrations> {
	if (MCP_UNSUPPORTED_AGENTS.includes(input.agent)) return { servers: [] };
	return { servers: await deps.mcpServers.forTurn(input.userId, input.orgId) };
}
