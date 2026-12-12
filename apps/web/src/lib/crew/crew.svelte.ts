/**
 * The crew of a workspace, or of one project: its agents, its rules (a project's: with what it changed), its settings,
 * and the caller's own accounts bound to it. The only place that calls the crew routes.
 */
import type { components } from "@yard/shared/client";
import { AGENT_CATALOG, CREW_SKILLS, type CrewSkill } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type WorkspaceAgent = components["schemas"]["WorkspaceAgent"];
export type CrewRule = components["schemas"]["CrewRule"];
export type CrewSettings = components["schemas"]["CrewSettings"];
export type BoundAccount = components["schemas"]["BoundAccount"];
export type ChatSummary = components["schemas"]["ChatSummary"];
export type SkillModel = components["schemas"]["SkillModel"];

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
	/** "Models by skill": which model each CLI runs for each kind of work. Empty: every agent runs its own model. */
	skillModels = $state.raw<SkillModel[]>([]);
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

	/** The kinds of work, each with a model picker per CLI the workspace's agents use (built-in ones: a mod's agent has one model). */
	readonly skillGrid = $derived.by(() => {
		const providers = [...new Set(this.agents.map((agent) => agent.provider))].flatMap((provider) => {
			const entry = AGENT_CATALOG.find((one) => one.provider === provider);
			// The catalog holds the built-in CLIs only: a mod's agent is not in it.
			return entry ? [{ provider: entry.provider as SkillModel["provider"], name: entry.name, options: [{ value: "", label: `${entry.name}'s own model` }, ...entry.models.map((model) => ({ value: model.id, label: model.name }))] }] : [];
		});
		return CREW_SKILLS.map((skill) => ({ ...skill, cells: providers.map((one) => ({ ...one, value: this.skillModels.find((m) => m.skill === skill.skill && m.provider === one.provider)?.model ?? "" })) }));
	});

	/** Sets (or, with "", clears) the model one CLI runs for one kind of work; the rest of the map stays. */
	setSkillModel(skill: SkillModel["skill"], provider: SkillModel["provider"], model: string): Promise<boolean> {
		const kept = this.skillModels.filter((m) => !(m.skill === skill && m.provider === provider));
		const was = this.skillModels.find((m) => m.skill === skill && m.provider === provider);
		const skillModels = model ? [...kept, { skill, provider, model, effort: was?.effort ?? null }] : kept;
		return this.#run(() => unwrap(api.PUT("/v1/workspaces/{ws}/crew/skill-models", { params: this.#ws, body: { skillModels } })));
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
			this.skillModels = overview.skillModels;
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
	updateRule(id: string, patch: { agentIds?: string[]; mode?: CrewRule["mode"]; instructions?: string | null; name?: string; model?: string | null; skill?: CrewSkill | null }, scope: RuleScope = "project"): Promise<boolean> {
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
