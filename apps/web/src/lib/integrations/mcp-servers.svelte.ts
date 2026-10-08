/**
 * "Agent tools" on Account → Integrations and Settings → Integrations: the MCP servers a person or an organization
 * adds for their agents. Secret header and environment values are typed once and sealed; the list shows only their
 * names and ends. Test lists a server's tools from inside a workspace's box. Created per page.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/state/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { IntegrationOwner } from "./integrations.svelte.ts";

export type McpServer = components["schemas"]["McpServer"];
type TestResult = components["schemas"]["McpTestResult"];

/** One header or environment row of the add form. */
export interface SecretRow {
	name: string;
	value: string;
}

export interface McpDraft {
	name: string;
	transport: "http" | "stdio";
	url: string;
	command: string;
	args: string;
	secrets: SecretRow[];
}

const emptyDraft = (): McpDraft => ({ name: "", transport: "http", url: "", command: "", args: "", secrets: [{ name: "Authorization", value: "" }] });

export class McpServersState {
	servers = $state.raw<McpServer[]>([]);
	/** Agents whose CLI gets no MCP servers (their turns run without them). */
	unsupported = $state.raw<string[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	adding = $state(false);
	draft = $state<McpDraft>(emptyDraft());
	formError = $state<string | null>(null);
	/** A server being changed, tested or removed; `new` while one is being added. */
	busy = $state<string | null>(null);
	/** The last Test's answer, by server. */
	tests = $state.raw<Record<string, TestResult>>({});
	/** Workspaces Test can run in, and the one chosen. */
	workspaces = $state.raw<{ id: string; name: string }[]>([]);
	workspaceId = $state<string | null>(null);

	constructor(private readonly owner: () => IntegrationOwner) {}

	get canEdit(): boolean {
		const owner = this.owner();
		return owner.kind === "user" || owner.canEdit;
	}

	async load(): Promise<void> {
		const owner = this.owner();
		try {
			const result = owner.kind === "user" ? await unwrap(api.GET("/v1/me/mcp-servers")) : await unwrap(api.GET("/v1/orgs/{org}/mcp-servers", { params: { path: { org: owner.orgId } } }));
			this.servers = result.servers;
			this.unsupported = result.unsupportedAgents;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
		void this.#loadWorkspaces();
	}

	/** The workspaces of the organization (or of every organization the person is in) that are ready. */
	async #loadWorkspaces(): Promise<void> {
		const owner = this.owner();
		try {
			const orgs = owner.kind === "org" ? [owner.orgId] : (await unwrap(api.GET("/v1/orgs"))).orgs.map((org) => org.id);
			const lists = await Promise.all(orgs.map((org) => unwrap(api.GET("/v1/orgs/{org}/workspaces", { params: { path: { org } } })).then((r) => r.workspaces).catch(() => [])));
			this.workspaces = lists.flat().filter((ws) => ws.status === "ready").map((ws) => ({ id: ws.id, name: ws.name }));
			if (!this.workspaces.some((ws) => ws.id === this.workspaceId)) this.workspaceId = this.workspaces[0]?.id ?? null;
		} catch {
			this.workspaces = [];
		}
	}

	startAdding(): void {
		this.draft = emptyDraft();
		this.formError = null;
		this.adding = true;
	}

	async add(): Promise<boolean> {
		const draft = this.draft;
		const owner = this.owner();
		const secrets = Object.fromEntries(draft.secrets.filter((row) => row.name.trim() && row.value).map((row) => [row.name.trim(), row.value]));
		const http = draft.transport === "http";
		const body = {
			name: draft.name.trim(),
			transport: draft.transport,
			...(http ? { url: draft.url.trim() } : { command: draft.command.trim() }),
			args: !http && draft.args.trim() ? draft.args.trim().split(/\s+/) : [],
			headers: http ? secrets : {},
			env: http ? {} : secrets,
			enabled: true,
		};
		this.busy = "new";
		this.formError = null;
		try {
			const saved = owner.kind === "user" ? await unwrap(api.POST("/v1/me/mcp-servers", { body })) : await unwrap(api.POST("/v1/orgs/{org}/mcp-servers", { params: { path: { org: owner.orgId } }, body }));
			this.servers = [...this.servers, saved].sort((a, b) => a.name.localeCompare(b.name));
			this.adding = false;
			toasts.show(`${saved.name} added: agents get it from their next turn`);
			return true;
		} catch (err) {
			this.formError = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}

	async setEnabled(server: McpServer, enabled: boolean): Promise<void> {
		const owner = this.owner();
		this.busy = server.id;
		try {
			const body = { enabled };
			const saved = owner.kind === "user" ? await unwrap(api.PATCH("/v1/me/mcp-servers/{id}", { params: { path: { id: server.id } }, body })) : await unwrap(api.PATCH("/v1/orgs/{org}/mcp-servers/{id}", { params: { path: { org: owner.orgId, id: server.id } }, body }));
			this.servers = this.servers.map((s) => (s.id === saved.id ? saved : s));
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	async remove(server: McpServer): Promise<void> {
		const owner = this.owner();
		this.busy = server.id;
		try {
			if (owner.kind === "user") await unwrap(api.DELETE("/v1/me/mcp-servers/{id}", { params: { path: { id: server.id } } }));
			else await unwrap(api.DELETE("/v1/orgs/{org}/mcp-servers/{id}", { params: { path: { org: owner.orgId, id: server.id } } }));
			this.servers = this.servers.filter((s) => s.id !== server.id);
			toasts.show(`${server.name} removed`);
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	async test(server: McpServer): Promise<void> {
		const ws = this.workspaceId;
		if (!ws) return;
		this.busy = server.id;
		try {
			const result = await unwrap(api.POST("/v1/workspaces/{ws}/mcp-servers/{id}/test", { params: { path: { ws, id: server.id } } }));
			this.tests = { ...this.tests, [server.id]: result };
		} catch (err) {
			this.tests = { ...this.tests, [server.id]: { ok: false, tools: [], error: errorText(err) } };
		} finally {
			this.busy = null;
		}
	}
}
