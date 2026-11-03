/** What "connect an agent" says when it is done: the toasts over the sign-in and add-key dialogs of the chat. */
import { copyText } from "#lib/format/nav.ts";
import type { AgentAccountsState } from "#lib/state/agent-accounts.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export function agentConnect(accounts: () => AgentAccountsState) {
	return {
		async signedIn() {
			const agents = accounts();
			const name = agents.loginAgentName;
			await agents.cancel();
			toasts.show(`Signed in to ${name}`);
		},
		async submitKey() {
			const agents = accounts();
			const account = await agents.submitKey();
			if (account) toasts.show(`${agents.agentName(account.provider)} now has an API key`);
		},
		async copyUserCode(text: string) {
			if (await copyText(text)) toasts.show("Code copied");
			else toasts.show("Copy failed. Select the code and copy it by hand.", "error");
		},
	};
}
