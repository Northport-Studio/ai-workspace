import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
import { LAST_ORG_KEY } from "#lib/format/nav.ts";
import { type AgentAccount, AgentAccountsState } from "#lib/state/agent-accounts.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** Account → Agents: the accounts, and signing in, renaming and removing them. Call `mount` when it shows. */
export class AgentsTabView {
	readonly agents = new AgentAccountsState();

	removing = $state<AgentAccount | null>(null);
	removeBusy = $state(false);
	/** The account being renamed, and the name typed for it. */
	renaming = $state<AgentAccount | null>(null);
	newLabel = $state("");

	/** The Runners page of the org that was open last: a sign-in needs one of its runners. */
	runnersHref = $derived.by(() => {
		const last = typeof localStorage === "undefined" ? null : localStorage.getItem(LAST_ORG_KEY);
		const slug = auth.orgs.find((o) => o.slug === last)?.slug ?? auth.orgs[0]?.slug;
		return slug ? `/${slug}/runners` : "/app";
	});

	/** Call when it shows (`onMount(view.mount)`): loads the accounts, and stops following sign-ins when it goes. */
	mount = () => {
		void this.agents.load();
		return () => this.agents.dispose();
	};

	startRename = (account: AgentAccount) => {
		this.renaming = account;
		this.newLabel = account.label;
	};

	confirmRename = async () => {
		const account = this.renaming;
		const label = this.newLabel.trim();
		if (!account || !label) return;
		if (await this.agents.rename(account.id, label)) {
			this.renaming = null;
			toasts.show(`Renamed to ${label}`);
		}
	};

	signedIn = async () => {
		const name = this.agents.loginAgentName;
		await this.agents.cancel();
		toasts.show(`Signed in to ${name}`);
	};

	/** The key is sent and forgotten; what is said afterwards names the agent, never the key. */
	submitKey = async () => {
		const replacing = this.agents.adding?.replace;
		const account = await this.agents.submitKey();
		if (account) toasts.show(replacing ? `Replaced the key of ${account.label}` : `${this.agents.agentName(account.provider)} now has an API key`);
	};

	useAccount = async (account: AgentAccount) => {
		if (await this.agents.setActive(account.id)) toasts.show(`${this.agents.agentName(account.provider)} now runs as ${account.label}`);
		else toasts.show(this.agents.error ?? "Could not switch accounts", "error");
	};

	confirmRemove = async () => {
		const account = this.removing;
		if (!account || this.removeBusy) return;
		this.removeBusy = true;
		const ok = await this.agents.remove(account.id);
		this.removeBusy = false;
		if (ok) {
			this.removing = null;
			toasts.show(`Removed ${account.label}`);
		} else toasts.show(this.agents.error ?? "Could not remove the account", "error");
	};

	copyUserCode = async (text: string) => {
		if (await copyText(text)) toasts.show("Code copied");
		else toasts.show("Copy failed. Select the code and copy it by hand.", "error");
	};
}
