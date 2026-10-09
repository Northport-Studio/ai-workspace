import { RequestError } from "@yard/shared";
import { integrationInfo, type IntegrationProvider } from "@yard/shared/contract";
import { z } from "zod";
import type { AppDeps } from "../../deps.ts";
import { jobDto } from "./jobs.ts";
import type { IntegrationTool, ToolContext, ToolJob } from "./provider.ts";

/** Generations one agent turn (or terminal) may start through a service's tools. */
export const GENERATIONS_PER_TURN = 20;

/** Who a call through `yard-mcp` is for: from the box session and the workspace's row, never from the request. */
export interface ToolCaller {
	userId: string;
	orgId: string;
	workspaceId: string;
	container: string | null;
	kind: "turn" | "terminal";
	ref: string;
}

const view = (row: Parameters<typeof jobDto>[0]): ToolJob => {
	const dto = jobDto(row);
	return { jobId: dto.id, state: dto.state, files: dto.files, blockIds: dto.blockIds, error: dto.error };
};

/**
 * Connected services' MCP tools, answered for the box calls of the generic bridge (`mcp.tools`, `mcp.call`). A
 * server is a provider with tools that is connected for this person (their key or their organization's); anything
 * else is "no such server", as if it did not exist. Arguments are checked against the tool's schema.
 */
export class ServiceTools {
	constructor(private readonly deps: Pick<AppDeps, "integrations" | "integrationJobs" | "limiter">) {}

	async #server(caller: ToolCaller, server: string): Promise<{ provider: IntegrationProvider; tools: IntegrationTool[] }> {
		const info = integrationInfo(server);
		const tools = info?.capabilities.includes("agent.tools") ? this.deps.integrations.driver(info.id).tools : undefined;
		const connected = tools ? await this.deps.integrations.resolve(info!.id, caller.userId, caller.orgId) : null;
		if (!info || !tools || !connected) throw new RequestError(404, "mcp_server_not_found", `There is no MCP server ${server} for you here: connect the service under Account → Integrations first.`);
		return { provider: info.id, tools };
	}

	async list(caller: ToolCaller, server: string): Promise<{ tools: { name: string; description: string; inputSchema: unknown }[] }> {
		const { tools } = await this.#server(caller, server);
		return { tools: tools.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: z.toJSONSchema(tool.args, { io: "input" }) })) };
	}

	async call(caller: ToolCaller, server: string, name: string, args: Record<string, unknown>): Promise<{ result: unknown; isError: boolean; next?: { tool: string; args: Record<string, unknown> } }> {
		const { provider, tools } = await this.#server(caller, server);
		const tool = tools.find((t) => t.name === name);
		if (!tool) throw new RequestError(404, "mcp_tool_not_found", `${server} has no tool ${name}.`);
		const parsed = tool.args.safeParse(args);
		if (!parsed.success) return { result: { error: `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(args)"}: ${i.message}`).join("; ")}` }, isError: true };
		const capKey = `mcp-generations:${caller.ref}`;
		if (tool.costly) {
			await this.deps.limiter.check(capKey, { max: GENERATIONS_PER_TURN, windowMs: 24 * 3600_000 }).catch(() => {
				throw new RequestError(429, "mcp_limit", `This ${caller.kind} has started ${GENERATIONS_PER_TURN} generations already.`);
			});
		}
		const jobs = this.deps.integrationJobs;
		const ctx: ToolContext = {
			userId: caller.userId,
			orgId: caller.orgId,
			workspaceId: caller.workspaceId,
			container: caller.container,
			turnId: caller.kind === "turn" ? caller.ref : null,
			startJob: async (input) => {
				await this.deps.limiter.record(capKey);
				return view(await jobs.create({ userId: caller.userId, orgId: caller.orgId, workspaceId: caller.workspaceId, container: caller.container, sheet: null, turnId: caller.kind === "turn" ? caller.ref : undefined }, provider, input));
			},
			waitJob: async (jobId, ms) => view(await jobs.wait(caller.workspaceId, jobId, ms)),
		};
		try {
			const out = await tool.run(ctx, parsed.data);
			return { result: out.result, isError: !!out.isError, ...(out.next ? { next: out.next } : {}) };
		} catch (err) {
			if (err instanceof RequestError && err.status < 500) return { result: { error: err.message }, isError: true };
			throw err;
		}
	}
}
