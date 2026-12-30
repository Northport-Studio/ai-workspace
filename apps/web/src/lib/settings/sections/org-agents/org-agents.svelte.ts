/**
 * Org → Agents (O14): the org's default agent, model and effort (saved by the page's Save), and the roster:
 * every member's agent accounts with this month's spend and the projects each is pinned to, and the crew presets.
 * The settings "Agents" section and the `/[org]/agents` page both draw it.
 */
import type { components } from "@yard/shared/client";
import { SettingsForm } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { effortOptions, modelOptions, modelValue, pickModel } from "#lib/format/agent-defaults.ts";
import { errorText } from "#lib/format/nav.ts";
import type { CatalogAgent } from "#lib/state/agent-accounts.svelte.ts";
import { type AgentDefaults as Defaults, loadAgentCatalog } from "#lib/state/agent-defaults.ts";

/** The org defaults as form values (a mapped type, so it is a `Values` record). */
type AgentDefaults = Pick<Defaults, keyof Defaults>;
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { SectionContext } from "../../registry.ts";

export type RosterEntry = components["schemas"]["AgentRosterEntry"];
export type RosterPreset = components["schemas"]["AgentRoster"]["presets"][number];

export class OrgAgentsSystem {
	catalog = $state<CatalogAgent[]>([]);
	accounts = $state<RosterEntry[]>([]);
	presets = $state<RosterPreset[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	readonly form: SettingsForm<AgentDefaults>;
	/** Saving outside the settings page (the `/[org]/agents` page has no page Save). */
	saving = $state(false);

	constructor(
		readonly orgState: OrgState,
		readonly register: SectionContext["register"] | null = null,
	) {
		const org = orgState.org;
		this.form = new SettingsForm<AgentDefaults>({ defaultAgent: org?.defaultAgent ?? null, defaultModel: org?.defaultModel ?? null, defaultEffort: org?.defaultEffort ?? null });
	}

	get isAdmin(): boolean {
		return this.orgState.isAdmin;
	}

	get modelValue(): string {
		return modelValue(this.catalog, this.form.draft);
	}

	get modelChoices() {
		return modelOptions(this.catalog, "No default, each person picks", this.form.draft);
	}

	get effortChoices() {
		return effortOptions(this.catalog, this.form.draft.defaultAgent);
	}

	agentName(provider: string): string {
		return this.catalog.find((a) => a.provider === provider)?.name ?? provider;
	}

	/** The roster by agent, in catalog order. */
	get groups(): { provider: string; name: string; accounts: RosterEntry[] }[] {
		const order = this.catalog.map((a) => a.provider as string);
		const providers = [...new Set(this.accounts.map((a) => a.provider as string))].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
		return providers.map((provider) => ({ provider, name: this.agentName(provider), accounts: this.accounts.filter((a) => a.provider === provider) }));
	}

	mount = () => {
		void this.load();
		if (!this.register) return;
		return this.register(this.form as unknown as SettingsForm<Record<string, unknown>>, (values) => this.#write(values as unknown as AgentDefaults));
	};

	async load() {
		const org = this.orgState.org;
		if (!org) return;
		try {
			const [catalog, roster] = await Promise.all([loadAgentCatalog(), unwrap(api.GET("/v1/orgs/{org}/agent-roster", { params: { path: { org: org.id } } }))]);
			this.catalog = catalog;
			this.accounts = roster.accounts;
			this.presets = roster.presets;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	pickModel = (value: string) => {
		const next = pickModel(this.catalog, value, this.form.draft.defaultEffort);
		for (const key of ["defaultAgent", "defaultModel", "defaultEffort"] as const) this.form.set(key, next[key]);
		if (!this.register) void this.saveNow();
	};

	pickEffort = (value: string) => {
		this.form.set("defaultEffort", value || null);
		if (!this.register) void this.saveNow();
	};

	/** Without the settings page's Save: saves at once. */
	saveNow = async () => {
		this.saving = true;
		await this.form.save((values) => this.#write(values));
		this.saving = false;
	};

	async #write(values: AgentDefaults): Promise<AgentDefaults> {
		if (!(await this.orgState.update(values))) throw new Error(this.orgState.error ?? "Could not save the default");
		toasts.show("Default agent saved");
		const org = this.orgState.org;
		return org ? { defaultAgent: org.defaultAgent, defaultModel: org.defaultModel, defaultEffort: org.defaultEffort } : values;
	}
}

export const create = (ctx: SectionContext) => new OrgAgentsSystem(ctx.orgState, ctx.register);
