import { RequestError } from "@yard/shared";
import type { McpServer } from "@yard/shared/contract";
import { RESERVED_MCP_NAMES } from "@yard/shared/contract";
import type { ResolvedMcp } from "@yard/shared/protocol";
import { and, eq, or } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { mcpServer } from "../../db/schema/index.ts";
import type { SecretStore } from "../secretbox.ts";

type Row = typeof mcpServer.$inferSelect;
export type McpScope = "org" | "user";

/** Agents whose CLI Yard cannot give MCP servers (`apps/runner/src/agent/adapters/__fixtures__/mcp-probes.md`). */
export const MCP_UNSUPPORTED_AGENTS = ["cursor"];

const secretName = (id: string, kind: "h" | "e", name: string) => `mcp:${id}:${kind}:${name}`;
const hint = (value: string) => (value.length > 8 ? `…${value.slice(-4)}` : "…");

interface Fields {
	url?: string;
	command?: string;
	args?: string[];
	headers?: Record<string, string | null>;
	env?: Record<string, string | null>;
	enabled?: boolean;
}

/**
 * MCP servers organizations and people register for their agents. Secret header and environment values are
 * sealed per server and never returned; a turn gets them unsealed for that call only (`forTurn`).
 */
export class McpServers {
	constructor(
		private readonly db: Db,
		private readonly secrets: SecretStore,
	) {}

	async list(scope: McpScope, ownerId: string): Promise<McpServer[]> {
		const rows = await this.db.select().from(mcpServer).where(and(eq(mcpServer.scope, scope), eq(mcpServer.ownerId, ownerId))).orderBy(mcpServer.name);
		return Promise.all(rows.map((row) => this.dto(row)));
	}

	async get(scope: McpScope, ownerId: string, id: string): Promise<Row> {
		const [row] = await this.db.select().from(mcpServer).where(and(eq(mcpServer.id, id), eq(mcpServer.scope, scope), eq(mcpServer.ownerId, ownerId)));
		if (!row) throw new RequestError(404, "not_found", "No such MCP server.");
		return row;
	}

	async create(scope: McpScope, ownerId: string, createdBy: string, body: Fields & { name: string; transport: "http" | "stdio" }): Promise<McpServer> {
		if (RESERVED_MCP_NAMES.includes(body.name)) throw new RequestError(400, "name_reserved", `${body.name} is taken by Yard; choose another name.`);
		const [taken] = await this.db.select({ id: mcpServer.id }).from(mcpServer).where(and(eq(mcpServer.scope, scope), eq(mcpServer.ownerId, ownerId), eq(mcpServer.name, body.name)));
		if (taken) throw new RequestError(409, "name_taken", `There is already an MCP server called ${body.name}.`);
		const [row] = await this.db
			.insert(mcpServer)
			.values({ scope, ownerId, name: body.name, transport: body.transport, url: body.transport === "http" ? (body.url ?? null) : null, command: body.transport === "stdio" ? (body.command ?? null) : null, args: body.args ?? [], enabled: body.enabled ?? true, createdBy })
			.returning();
		return this.dto(await this.#secrets(row!, body));
	}

	async update(scope: McpScope, ownerId: string, id: string, body: Fields): Promise<McpServer> {
		const row = await this.get(scope, ownerId, id);
		const set: Partial<typeof mcpServer.$inferInsert> = {};
		if (body.url !== undefined && row.transport === "http") set.url = body.url;
		if (body.command !== undefined && row.transport === "stdio") set.command = body.command;
		if (body.args !== undefined) set.args = body.args;
		if (body.enabled !== undefined) set.enabled = body.enabled;
		const [updated] = Object.keys(set).length ? await this.db.update(mcpServer).set(set).where(eq(mcpServer.id, row.id)).returning() : [row];
		return this.dto(await this.#secrets(updated!, body));
	}

	async remove(scope: McpScope, ownerId: string, id: string): Promise<void> {
		const row = await this.get(scope, ownerId, id);
		for (const name of row.headerNames) await this.secrets.delete(row.scope, row.ownerId, secretName(row.id, "h", name));
		for (const name of row.envNames) await this.secrets.delete(row.scope, row.ownerId, secretName(row.id, "e", name));
		await this.db.delete(mcpServer).where(eq(mcpServer.id, row.id));
	}

	/** Seals the values given (`null` removes one) and keeps the names on the row. */
	async #secrets(row: Row, body: Fields): Promise<Row> {
		const apply = async (kind: "h" | "e", names: string[], values: Record<string, string | null> | undefined) => {
			const next = new Set(names);
			for (const [name, value] of Object.entries(values ?? {})) {
				if (value === null) {
					await this.secrets.delete(row.scope, row.ownerId, secretName(row.id, kind, name));
					next.delete(name);
				} else {
					await this.secrets.put(row.scope, row.ownerId, secretName(row.id, kind, name), value);
					next.add(name);
				}
			}
			return [...next].sort();
		};
		const headerNames = await apply("h", row.headerNames, body.headers);
		const envNames = await apply("e", row.envNames, body.env);
		if (headerNames.join() === row.headerNames.join() && envNames.join() === row.envNames.join()) return row;
		const [updated] = await this.db.update(mcpServer).set({ headerNames, envNames }).where(eq(mcpServer.id, row.id)).returning();
		return updated!;
	}

	async dto(row: Row): Promise<McpServer> {
		const refs = async (kind: "h" | "e", names: string[]) =>
			Object.fromEntries(await Promise.all(names.map(async (name) => [name, { set: true as const, hint: hint((await this.secrets.get(row.scope, row.ownerId, secretName(row.id, kind, name))) ?? "") }] as const)));
		return {
			id: row.id,
			name: row.name,
			transport: row.transport,
			url: row.url,
			command: row.command,
			args: row.args,
			headers: await refs("h", row.headerNames),
			env: await refs("e", row.envNames),
			enabled: row.enabled,
			scope: row.scope,
			createdAt: row.createdAt.toISOString(),
		};
	}

	/** A server with its secret values, for one call. A value that cannot be read any more is left out. */
	async resolve(row: Row): Promise<ResolvedMcp> {
		const values = async (kind: "h" | "e", names: string[]) => {
			const out: Record<string, string> = {};
			for (const name of names) {
				const value = await this.secrets.get(row.scope, row.ownerId, secretName(row.id, kind, name));
				if (value !== null) out[name] = value;
			}
			return out;
		};
		return {
			name: row.name,
			transport: row.transport,
			...(row.url ? { url: row.url } : {}),
			...(row.command ? { command: row.command } : {}),
			args: row.args,
			headers: await values("h", row.headerNames),
			env: await values("e", row.envNames),
		};
	}

	/** A server this person may use: their own, or their organization's. */
	async visible(userId: string, orgId: string | null, id: string): Promise<Row> {
		const [row] = await this.db
			.select()
			.from(mcpServer)
			.where(and(eq(mcpServer.id, id), or(and(eq(mcpServer.scope, "user"), eq(mcpServer.ownerId, userId)), orgId ? and(eq(mcpServer.scope, "org"), eq(mcpServer.ownerId, orgId)) : undefined)));
		if (!row) throw new RequestError(404, "not_found", "No such MCP server.");
		return row;
	}

	/** The enabled servers for a turn of this person in this organization; theirs win over the organization's of the same name. */
	async forTurn(userId: string, orgId: string | null): Promise<ResolvedMcp[]> {
		const rows = await this.db
			.select()
			.from(mcpServer)
			.where(and(eq(mcpServer.enabled, true), or(and(eq(mcpServer.scope, "user"), eq(mcpServer.ownerId, userId)), orgId ? and(eq(mcpServer.scope, "org"), eq(mcpServer.ownerId, orgId)) : undefined)));
		const byName = new Map<string, Row>();
		for (const row of rows.sort((a, b) => (a.scope === b.scope ? 0 : a.scope === "org" ? -1 : 1))) byName.set(row.name, row);
		return Promise.all([...byName.values()].map((row) => this.resolve(row)));
	}
}
