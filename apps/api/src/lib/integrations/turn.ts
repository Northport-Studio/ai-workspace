import type { IntegrationCapability } from "@yard/shared/contract";
import { integrationInfo } from "@yard/shared/contract";
import type { ResolvedMcp } from "@yard/shared/protocol";
import type { AppDeps } from "../../deps.ts";
import { MCP_UNSUPPORTED_AGENTS } from "./mcp.ts";

/** A connected service as the prompt describes it: never its key. `server`: the MCP server agents reach it as. */
export interface TurnService {
	name: string;
	capabilities: IntegrationCapability[];
	server: string | null;
}

/** What one agent turn gets of a person's integrations: the MCP servers its CLI starts with, and the services to name. */
export interface TurnIntegrations {
	servers: ResolvedMcp[];
	services: TurnService[];
}

/** What the generic bridge needs from the turn's environment: the box session and where to leave requests. */
const BRIDGE_ENV = ["YARD_BOX_SESSION", "YARD_RUN_DIR", "YARD_TURN"];

/**
 * The MCP servers for a turn of this person in this organization: every connected service with tools, as its own
 * server through the generic bridge (`yard-mcp <id>`), then the servers registered (theirs win over the
 * organization's of the same name), with their secrets unsealed for this call only. An agent whose CLI cannot take
 * MCP servers gets none, and the prompt then names no server for a service. Without a box session the bridge could
 * not reach Yard, so no service is offered as a server either.
 */
export async function turnIntegrations(deps: Pick<AppDeps, "mcpServers" | "integrations">, input: { userId: string; orgId: string | null; agent: string; boxSession: boolean }): Promise<TurnIntegrations> {
	const mcp = !MCP_UNSUPPORTED_AGENTS.includes(input.agent);
	const connected = await deps.integrations.connected(input.userId, input.orgId);
	const services: TurnService[] = [];
	const servers: ResolvedMcp[] = [];
	for (const found of connected) {
		const info = integrationInfo(found.provider)!;
		const bridged = mcp && input.boxSession && info.capabilities.includes("agent.tools") && !!deps.integrations.driver(info.id).tools?.length;
		if (bridged) servers.push({ name: info.id, transport: "stdio", command: "yard-mcp", args: [info.id], headers: {}, env: {}, passEnv: BRIDGE_ENV });
		services.push({ name: info.name, capabilities: info.capabilities, server: bridged ? info.id : null });
	}
	if (mcp) servers.push(...(await deps.mcpServers.forTurn(input.userId, input.orgId)));
	return { servers, services };
}
