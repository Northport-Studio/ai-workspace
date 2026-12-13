/**
 * The crew of a workspace, or of one project: its agents, its rules (a project's: with what it changed), its settings,
 * and the caller's own accounts bound to it. The only place that calls the crew routes.
 */
import type { components } from "@yard/shared/client";
import { AGENT_CATALOG } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type WorkspaceAgent = components["schemas"]["WorkspaceAgent"];
export type CrewRule = components["schemas"]["CrewRule"];
export type CrewSettings = components["schemas"]["CrewSettings"];
export type BoundAccount = components["schemas"]["BoundAccount"];
export type ChatSummary = components["schemas"]["ChatSummary"];
export type CrewKind = components["schemas"]["CrewKind"];
export type CrewKindAgent = components["schemas"]["CrewKindAgent"];

/** Where a change to a rule goes: this project only, or the whole workspace. */
export type RuleScope = "project" | "workspace";

export interface CrewDeps {
	workspaceId: string;
	/** A project's crew: its overrides are what is read and changed. */
	containerId?: () => string | null;
	toast: (text: string, tone?: "default" | "error") => void;
}

/** A rule's agents as a card draws them. */
export interface RuleAgent {
	id: string;
	name: string;
	provider: string;
	/** The name with the model: "Opus 5.5". */
	label: string;
}

export class CrewState {
	agents = $state.raw<WorkspaceAgent[]>([]);
	rules = $state.raw<CrewRule[]>([]);
	settings = $state.raw<CrewSettings | null>(null);
	accounts = $state.raw<BoundAccount[]>([]);
	/** The kinds of work ("3D models"): who does each, in order, and on which model. Built-in ones come first. */
	kinds = $state.raw<CrewKind[]>([]);
	/** What runs in the chat shown: its children, with their agents. */
	running = $state.raw<ChatSummary[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	busy = $state(false);

	constructor(private readonly deps: CrewDeps) {}

	get #ws() {
		return { path: { ws: this.deps.workspaceId } };
	}

	get #container(): string | null {
		return this.deps.containerId?.() ?? null;
	}

	readonly changedCount = $derived(this.rules.filter((rule) => rule.changed).length);
	/** The rules as the list draws them: not those this project deleted (they are counted as changed, and Reset brings them back). */
	readonly shown = $derived(this.rules.filter((rule) => !rule.removed));

	/** The models an agent can be given for a kind of work: its own first, then its CLI's (a mod's agent has only its own). */
	modelOptions(agentId: string): { value: string; label: string }[] {
		const agent = this.agents.find((one) => one.id === agentId);
		const entry = agent && AGENT_CATALOG.find((one) => one.provider === agent.provider);
		return [{ value: "", label: agent?.model ? `Its own (${agent.model})` : "Its own model" }, ...(entry?.models.map((model) => ({ value: model.id, label: model.name })) ?? [])];
	}

	/** The kinds as the settings list draws them: each agent on its list with its name and model pickers. */
	readonly kindRows = $derived(
		this.kinds.map((kind) => ({
			...kind,
			rows: kind.agents.map((entry) => ({ ...entry, name: this.agents.find((one) => one.id === entry.agentId)?.name ?? "Removed agent", options: this.modelOptions(entry.agentId) })),
		})),
	);

	/** Saves a kind of work (adds it when the key is new): its name, hint and who does it in order. */
	putKind(key: string, body: { label: string; hint: string | null; agents: CrewKindAgent[] }, done?: string): Promise<boolean> {
		return this.#run(() => unwrap(api.PUT("/v1/workspaces/{ws}/crew/kinds/{key}", { params: { path: { ws: this.deps.workspaceId, key } }, body })), done);
	}

	/** Changes who does a kind of work, keeping its name and hint. */
	setKindAgents(kind: CrewKind, agents: CrewKindAgent[]): Promise<boolean> {
		return this.putKind(kind.key, { label: kind.label, hint: kind.hint, agents });
	}

	/** Moves a kind of work up or down the list. */
	moveKind(kind: CrewKind, by: -1 | 1): Promise<boolean> {
		const ids = this.kinds.map((one) => one.key);
		const at = ids.indexOf(kind.key);
		if (at < 0 || at + by < 0 || at + by >= ids.length) return Promise.resolve(false);
		[ids[at], ids[at + by]] = [ids[at + by]!, ids[at]!];
		return this.#run(() => unwrap(api.PUT("/v1/workspaces/{ws}/crew/kind-order", { params: this.#ws, body: { ids } })));
	}

	/** Deletes a kind the workspace added, or puts a built-in one back as it was. */
	deleteKind(kind: CrewKind): Promise<boolean> {
		return this.#run(() => unwrap(api.DELETE("/v1/workspaces/{ws}/crew/kinds/{key}", { params: { path: { ws: this.deps.workspaceId, key: kind.key } } })), kind.builtin ? `${kind.label} is back as it was` : `Deleted ${kind.label}`);
	}

	agentsOf(rule: Pick<CrewRule, "agentIds">): RuleAgent[] {
		return rule.agentIds.flatMap((id) => {
			const agent = this.agents.find((one) => one.id === id);
			return agent ? [{ id, name: agent.name, provider: agent.provider, label: agent.model ? `${agent.name}, ${agent.model}` : agent.name }] : [];
		});
	}

	async load(): Promise<void> {
		this.error = null;
		try {
			const container = this.#container;
			const [overview, agents, accounts] = await Promise.all([
				container ? unwrap(api.GET("/v1/containers/{id}/crew", { params: { path: { id: container } } })) : unwrap(api.GET("/v1/workspaces/{ws}/crew", { params: this.#ws })),
				unwrap(api.GET("/v1/workspaces/{ws}/agents", { params: this.#ws })),
				unwrap(api.GET("/v1/workspaces/{ws}/agent-accounts", { params: this.#ws })),
			]);
			this.rules = overview.rules;
			this.settings = overview.settings;
			this.kinds = overview.kinds;
			this.agents = agents.agents;
			this.accounts = accounts.accounts;
			this.loaded = true;
		} catch (err) {
			this.error = errorText(err);
		}
	}

	async #run(work: () => Promise<unknown>, done?: string): Promise<boolean> {
		this.busy = true;
		try {
			await work();
			await this.load();
			if (done) this.deps.toast(done);
			return true;
		} catch (err) {
			this.deps.toast(errorText(err), "error");
			return false;
		} finally {
			this.busy = false;
		}
	}

	// ── The workspace's agents ──
	addAgent(provider: WorkspaceAgent["provider"], name: string): Promise<boolean> {
		return this.#run(() => unwrap(api.POST("/v1/workspaces/{ws}/agents", { params: this.#ws, body: { provider, name } })));
	}

	updateAgent(id: string, patch: components["schemas"]["UpdateWorkspaceAgentBody"]): Promise<boolean> {
		return this.#run(() => unwrap(api.PATCH("/v1/workspace-agents/{id}", { params: { path: { id } }, body: patch })));
	}

	removeAgent(id: string): Promise<boolean> {
		return this.#run(() => unwrap(api.DELETE("/v1/workspace-agents/{id}", { params: { path: { id } } })));
	}

	orderAgents(ids: string[]): Promise<boolean> {
		return this.#run(() => unwrap(api.PUT("/v1/workspaces/{ws}/agents/order", { params: this.#ws, body: { ids } })));
	}

	// ── The rules ──
	addRule(name: string, agentIds: string[], more: { instructions?: string | null; mode?: CrewRule["mode"] } = {}): Promise<boolean> {
		return this.#run(() => unwrap(api.POST("/v1/workspaces/{ws}/crew/rules", { params: this.#ws, body: { name, agentIds, ...(more.instructions ? { instructions: more.instructions } : {}), ...(more.mode ? { mode: more.mode } : {}) } })));
	}

	/** Deletes a rule: in a project with `project`, for that project only (Reset brings it back); else for the whole workspace. */
	removeRule(id: string, scope: RuleScope = "workspace"): Promise<boolean> {
		const container = this.#container;
		if (scope === "project" && container) return this.#run(() => unwrap(api.PUT("/v1/containers/{id}/crew/{rule}", { params: { path: { id: container, rule: id } }, body: { removed: true } })), "Deleted in this project");
		return this.#run(() => unwrap(api.DELETE("/v1/crew-rules/{id}", { params: { path: { id } } })), "Deleted in the workspace");
	}

	/** A copy of a rule in the workspace, "<name> copy", with its agents, mode and instructions as this list shows them. */
	async duplicateRule(id: string): Promise<CrewRule | null> {
		const rule = this.rules.find((one) => one.id === id);
		if (!rule) return null;
		const name = `${rule.name} copy`.slice(0, 60);
		const ok = await this.addRule(name, rule.agentIds, { instructions: rule.instructions, mode: rule.mode });
		return ok ? (this.rules.filter((one) => one.name === name).at(-1) ?? null) : null;
	}

	orderRules(ids: string[]): Promise<boolean> {
		return this.#run(() => unwrap(api.PUT("/v1/workspaces/{ws}/crew/rules/order", { params: this.#ws, body: { ids } })));
	}

	/** In a project, changes it for that project unless `scope` is `workspace`; in the workspace, for everyone. */
	updateRule(id: string, patch: { agentIds?: string[]; mode?: CrewRule["mode"]; instructions?: string | null; name?: string; model?: string | null; skill?: string | null }, scope: RuleScope = "project"): Promise<boolean> {
		const container = this.#container;
		if (!container || scope === "workspace") {
			// Saved for the workspace from a project that changed the rule: what was saved is what this project sees too.
			const changedHere = !!container && !!this.rules.find((one) => one.id === id)?.changed;
			return this.#run(async () => {
				await unwrap(api.PATCH("/v1/crew-rules/{id}", { params: { path: { id } }, body: patch }));
				if (changedHere) await unwrap(api.DELETE("/v1/containers/{id}/crew/{rule}", { params: { path: { id: container!, rule: id } } }));
			});
		}
		// A project's change holds no model or skill: those are the workspace's.
		const { agentIds, mode, instructions, name } = patch;
		return this.#run(() => unwrap(api.PUT("/v1/containers/{id}/crew/{rule}", { params: { path: { id: container, rule: id } }, body: { agentIds, mode, instructions, name } })));
	}

	/** The project's change to one rule, or to all it changed. */
	reset(rule?: string): Promise<boolean> {
		const container = this.#container;
		if (!container) return Promise.resolve(false);
		const ids = rule ? [rule] : this.rules.filter((one) => one.changed).map((one) => one.id);
		return this.#run(() => Promise.all(ids.map((id) => unwrap(api.DELETE("/v1/containers/{id}/crew/{rule}", { params: { path: { id: container, rule: id } } })))), "Back to the workspace's rules");
	}

	updateSettings(patch: Partial<CrewSettings>): Promise<boolean> {
		return this.#run(() => unwrap(api.PATCH("/v1/workspaces/{ws}/crew", { params: this.#ws, body: patch })));
	}

	// ── Your accounts ──
	/** The whole list of the caller's accounts bound here, in the order they are tried. */
	bindAccounts(accounts: { accountId: string; allowedRules?: string[] | null }[]): Promise<boolean> {
		return this.#run(() => unwrap(api.PUT("/v1/workspaces/{ws}/agent-accounts", { params: this.#ws, body: { accounts } })));
	}

	bindOne(accountId: string): Promise<boolean> {
		return this.bindAccounts([...this.accounts.map((one) => ({ accountId: one.accountId, allowedRules: one.allowedRules })), { accountId }]);
	}

	unbind(accountId: string): Promise<boolean> {
		return this.bindAccounts(this.accounts.filter((one) => one.accountId !== accountId).map((one) => ({ accountId: one.accountId, allowedRules: one.allowedRules })));
	}

	moveAccount(accountId: string, by: -1 | 1): Promise<boolean> {
		const list = [...this.accounts];
		const at = list.findIndex((one) => one.accountId === accountId);
		const provider = list[at]?.provider;
		let to = at + by;
		while (to >= 0 && to < list.length && list[to]!.provider !== provider) to += by;
		if (at < 0 || to < 0 || to >= list.length) return Promise.resolve(false);
		[list[at], list[to]] = [list[to]!, list[at]!];
		return this.bindAccounts(list.map((one) => ({ accountId: one.accountId, allowedRules: one.allowedRules })));
	}

	/** Which rules an account may serve; all of them is null. */
	setAccountRules(accountId: string, allowedRules: string[] | null): Promise<boolean> {
		return this.bindAccounts(this.accounts.map((one) => ({ accountId: one.accountId, allowedRules: one.accountId === accountId ? allowedRules : one.allowedRules })));
	}

	// ── What runs ──
	async loadRunning(chatId: string | null): Promise<void> {
		if (!chatId) return void (this.running = []);
		const { children } = await unwrap(api.GET("/v1/chats/{id}/children", { params: { path: { id: chatId } } }));
		this.running = children.filter((child) => child.status === "running" || child.status === "awaiting_input");
	}

	/** Pause: its turn stops, and it stays under the project to be carried on. */
	async pause(chatId: string): Promise<void> {
		if (await this.#run(() => unwrap(api.POST("/v1/chats/{id}/cancel", { params: { path: { id: chatId } } })))) this.running = this.running.filter((child) => child.id !== chatId);
	}
}
