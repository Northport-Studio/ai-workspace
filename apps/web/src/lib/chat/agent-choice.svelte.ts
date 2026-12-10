import { capabilitiesOf } from "@yard/shared/contract";
import type { PickerAgent } from "@yard/shared/ui";
import { AgentAccountsState, pickerModels } from "#lib/state/agent-accounts.svelte.ts";
import type { AgentChoice, AgentProvider } from "./chat.svelte.ts";

const KEY = "yard:chat-agent:";
/** How the model pill names each agent: shorter than the product names in the picker. */
/** What an agent is called in a tag and a picker. */
export const agentName = (provider: string, full?: string): string => SHORT[provider] ?? full ?? provider;

const SHORT: Record<string, string> = { claude: "Claude", codex: "Codex", cursor: "Cursor", fake: "Scripted agent" };

interface Defaults {
	provider: string | null;
	model: string | null;
	effort: string | null;
}

function read(workspaceId: string): AgentChoice {
	try {
		const raw = JSON.parse(localStorage.getItem(KEY + workspaceId) ?? "null") as AgentChoice | null;
		if (!raw || typeof raw.provider !== "string") return {};
		return { provider: raw.provider, model: typeof raw.model === "string" ? raw.model : undefined, effort: typeof raw.effort === "string" ? raw.effort : undefined };
	} catch {
		return {};
	}
}

/**
 * Which agent, model and effort this person's messages in a workspace are
 * sent with. Remembered per workspace on this browser. Until something is
 * picked nothing is sent, and the server uses the workspace's default or the
 * account the person used last.
 */
export class AgentChoiceState {
	choice = $state.raw<AgentChoice>({});
	/** The model pill the picker hangs from while it is open. */
	anchor = $state<HTMLElement | null>(null);

	constructor(
		private readonly workspaceId: string,
		/** The workspace's default agent. */
		private readonly defaults: () => Defaults,
		/** The person's agent accounts: shared with whatever else reads them in the same place. */
		readonly accounts = new AgentAccountsState(),
	) {
		this.choice = read(workspaceId);
	}

	load(): Promise<boolean> {
		return this.accounts.load();
	}

	/** The scripted agent needs no account; every other agent needs one that is signed in. */
	connected(provider: string): boolean {
		return !!capabilitiesOf(provider).noAccount || !!this.accounts.activeFor(provider, this.workspaceId);
	}

	/** The agent a message goes to: the pick, else what the server will fall back to. */
	get provider(): string | null {
		if (this.choice.provider) return this.choice.provider;
		const fallback = this.defaults().provider;
		if (fallback && this.connected(fallback)) return fallback;
		// What each agent runs with here (an account pinned to this workspace counts), the one used last first.
		const used = this.accounts.catalog
			.map((agent) => this.accounts.activeFor(agent.provider, this.workspaceId))
			.filter((account) => !!account)
			.sort((a, b) => (b.lastUsedAt ?? "").localeCompare(a.lastUsedAt ?? ""))[0];
		if (used) return used.provider;
		return this.accounts.catalog.find((agent) => capabilitiesOf(agent.provider).noAccount)?.provider ?? fallback;
	}

	/** The model a message goes to: the pick, else the workspace's, else the agent's default. */
	get model(): string {
		const provider = this.provider;
		const fallback = this.defaults();
		const wanted = this.choice.provider ? this.choice.model : fallback.provider === provider ? fallback.model : null;
		return wanted || (this.accounts.catalog.find((agent) => agent.provider === provider)?.defaultModel ?? "");
	}

	get effort(): string {
		const allowed = this.efforts;
		const fallback = this.defaults();
		const wanted = this.choice.provider ? this.choice.effort : fallback.provider === this.provider ? fallback.effort : null;
		return wanted && allowed.includes(wanted) ? wanted : "";
	}

	/** Effort levels the selected agent offers. */
	get efforts(): string[] {
		return this.accounts.catalog.find((agent) => agent.provider === this.provider)?.efforts ?? [];
	}

	get agents(): PickerAgent[] {
		return this.accounts.catalog.map((agent) => ({
			id: agent.provider,
			label: agent.name,
			connected: this.connected(agent.provider),
			models: pickerModels(agent),
		}));
	}

	/** Text of the model pill: `Claude Opus, High`. */
	/** The model by its name, for the picker's button: the logo says the agent. Null with no model known. */
	get modelName(): string | null {
		const provider = this.provider;
		if (!provider) return null;
		const agent = this.accounts.catalog.find((entry) => entry.provider === provider);
		const id = this.model || agent?.defaultModel;
		return id ? (agent?.models.find((entry) => entry.id === id)?.name ?? id) : null;
	}

	get label(): string {
		const provider = this.provider;
		if (!provider) return this.accounts.loaded ? "No agent connected" : "Agent";
		const agent = this.accounts.catalog.find((entry) => entry.provider === provider);
		const model = this.model ? (agent?.models.find((entry) => entry.id === this.model)?.name ?? this.model) : "";
		const name = [SHORT[provider] ?? agent?.name ?? provider, model].filter(Boolean).join(" ");
		return this.effort ? `${name}, ${this.effort[0]!.toUpperCase()}${this.effort.slice(1)}` : name;
	}

	/** What a request body carries: only what was picked here, else the workspace's defaults apply on the server. */
	get body(): { provider?: AgentProvider; model?: string; effort?: string } {
		return this.choice.provider ? { provider: this.choice.provider, model: this.model || undefined, effort: this.effort || undefined } : {};
	}

	/** Opens the picker from `anchor`, or closes it when it is open. */
	toggle(anchor: HTMLElement): void {
		this.anchor = this.anchor ? null : anchor;
	}

	select(provider: string, model: string): void {
		const efforts = this.accounts.catalog.find((agent) => agent.provider === provider)?.efforts ?? [];
		const effort = this.effort || this.choice.effort;
		this.#set({ provider: provider as AgentProvider, model, effort: effort && efforts.includes(effort) ? effort : undefined });
	}

	setEffort(effort: string): void {
		const provider = this.provider;
		if (provider) this.#set({ provider: provider as AgentProvider, model: this.model, effort });
	}

	#set(choice: AgentChoice): void {
		this.choice = choice;
		try {
			localStorage.setItem(KEY + this.workspaceId, JSON.stringify(choice));
		} catch {
			// Storage is full or blocked: the pick lasts until the page is closed.
		}
	}
}

/** The pick of a workspace, falling back on its default agent, model and effort: what every composer of it starts from. */
export function workspaceAgent(session: { workspace: { id: string; defaultAgent?: string | null; defaultModel?: string | null; defaultEffort?: string | null } | null }, accounts?: AgentAccountsState): AgentChoiceState {
	return new AgentChoiceState(session.workspace!.id, () => ({ provider: session.workspace?.defaultAgent ?? null, model: session.workspace?.defaultModel ?? null, effort: session.workspace?.defaultEffort ?? null }), accounts);
}
