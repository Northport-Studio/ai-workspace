/**
 * You → Agent accounts (O13–O14): the person's accounts for each agent in the catalog, one the default per agent,
 * each with a monthly spend cap and the projects it is pinned to. Signing in and keys are `AgentsTabView`'s.
 */
import { AgentsTabView } from "#lib/account/agents-tab.svelte.ts";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { AgentAccount } from "#lib/state/agent-accounts.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { SectionContext } from "../../registry.ts";

export type CapAction = "pause" | "fallback";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
export const money = (cents: number) => usd.format(cents / 100);

/** "$12.40 of $50" or "$12.40 this month", with how full the cap is (null: no cap). */
export function spend(a: AgentAccount): { text: string; value: number | null } {
	if (a.monthlyCapCents === null) return { text: `${money(a.monthSpentCents)} this month`, value: null };
	return { text: `${money(a.monthSpentCents)} of ${money(a.monthlyCapCents)}`, value: a.monthlyCapCents === 0 ? 1 : Math.min(1, a.monthSpentCents / a.monthlyCapCents) };
}

export class AgentAccountsSystem extends AgentsTabView {
	constructor(readonly org: string) {
		super();
	}

	/** The cap dialog's draft: dollars as typed, and what happens at the cap. */
	capping = $state<{ account: AgentAccount; dollars: string; action: CapAction } | null>(null);
	capBusy = $state(false);
	/** Pinning: the account, and the projects of the open organization it can be pinned to. */
	pinning = $state<{ account: AgentAccount; options: { value: string; label: string }[]; choice: string } | null>(null);
	pinBusy = $state(false);

	/** The catalog's agents that take accounts, each with its accounts, the default first. */
	get groups() {
		return this.agents.accountAgents.map((agent) => ({
			agent,
			accounts: this.agents.accounts.filter((a) => a.provider === agent.provider).sort((a, b) => Number(b.isActive) - Number(a.isActive)),
		}));
	}

	get capError(): string | null {
		const d = this.capping;
		if (!d || d.dollars.trim() === "") return null;
		const n = Number(d.dollars);
		return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? null : "A dollar amount, 0 or more";
	}

	startCap = (account: AgentAccount) => {
		this.capping = { account, dollars: account.monthlyCapCents === null ? "" : String(account.monthlyCapCents / 100), action: account.capAction };
	};

	saveCap = async () => {
		const d = this.capping;
		if (!d || this.capError || this.capBusy) return;
		const monthlyCapCents = d.dollars.trim() === "" ? null : Math.round(Number(d.dollars) * 100);
		this.capBusy = true;
		try {
			const updated = await unwrap(api.PUT("/v1/agent-accounts/{id}/cap", { params: { path: { id: d.account.id } }, body: { monthlyCapCents, capAction: d.action } }));
			this.agents.accounts = this.agents.accounts.map((a) => (a.id === updated.id ? updated : a));
			this.capping = null;
			toasts.show(monthlyCapCents === null ? `${updated.label} has no cap` : `${updated.label} is capped at ${money(monthlyCapCents)} a month`);
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.capBusy = false;
		}
	};

	/** Opens the pin dialog with the open organization's projects the account is not pinned to yet. */
	startPin = async (account: AgentAccount) => {
		const org = this.org;
		if (!org) return;
		try {
			const { workspaces } = await unwrap(api.GET("/v1/orgs/{org}/workspaces", { params: { path: { org } } }));
			const pinned = new Set(account.workspaces.map((w) => w.id));
			const options = workspaces.filter((w) => !pinned.has(w.id)).map((w) => ({ value: w.id, label: w.name }));
			this.pinning = { account, options, choice: options[0]?.value ?? "" };
		} catch (err) {
			toasts.show(errorText(err), "error");
		}
	};

	savePin = async () => {
		const d = this.pinning;
		if (!d?.choice || this.pinBusy) return;
		this.pinBusy = true;
		const name = d.options.find((o) => o.value === d.choice)?.label ?? "the project";
		if (await this.agents.pin(d.account.id, d.choice)) {
			this.pinning = null;
			toasts.show(`${d.account.label} now runs only in ${name} (and its other pins)`);
		} else toasts.show(this.agents.error ?? "Could not pin the account", "error");
		this.pinBusy = false;
	};

	unpin = async (account: AgentAccount, workspace: { id: string; name: string }) => {
		if (await this.agents.unpin(account.id, workspace.id)) toasts.show(`${account.label} is no longer pinned to ${workspace.name}`);
		else toasts.show(this.agents.error ?? "Could not unpin the account", "error");
	};
}

export const create = (ctx: SectionContext) => new AgentAccountsSystem(ctx.org);
