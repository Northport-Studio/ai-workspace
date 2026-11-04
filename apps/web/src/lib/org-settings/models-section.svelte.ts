import type { AgentDefaults } from "#lib/state/agent-defaults.ts";
import { AgentAccountsState } from "#lib/state/agent-accounts.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** Organization settings, Models: the agent catalog and saving the default model. Create while the section starts. */
export class ModelsSectionView {
	readonly agents = new AgentAccountsState();
	savingDefault = $state(false);

	constructor(private readonly orgState: () => OrgState) {
		void this.agents.load();
	}

	setDefault = async (next: AgentDefaults) => {
		const orgState = this.orgState();
		this.savingDefault = true;
		if (await orgState.update(next)) toasts.show("Default model updated");
		else toasts.show(orgState.error ?? "Could not update the default model", "error");
		this.savingDefault = false;
	};
}
