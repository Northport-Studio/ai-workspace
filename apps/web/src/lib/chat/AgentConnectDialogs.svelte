<script lang="ts">
	/*
	 * Connecting an agent without leaving the chat: the menu behind "Use an API key", and the sign-in and add-key
	 * dialogs (`AgentDialogs`, the same as under Account → Agents).
	 */
	import { Menu, MenuItem } from "@yard/shared/ui";
	import { API_KEY_HINT } from "#lib/format/agent-accounts.ts";
	import AgentDialogs from "./AgentDialogs.svelte";
	import { agentConnect } from "./agent-connect.svelte.ts";
	import type { ChatActionsState } from "./chat-actions.svelte.ts";

	interface Props {
		state: ChatActionsState;
		/** The organization's Runners page: a sign-in runs on one of its runners. */
		runnersHref: string;
	}

	let { state, runnersHref }: Props = $props();

	const agents = $derived(state.accounts);
	/** Agents that can run on a key (the scripted test agent cannot). */
	const keyed = $derived(state.agentChoices.filter((agent) => API_KEY_HINT[agent.provider]));

	const { signedIn, submitKey, copyUserCode } = agentConnect(() => agents);
</script>

{#if state.keyMenu}
	<Menu anchor={state.keyMenu} placement="bottom-end" width={220} label="Use an API key for" onclose={() => (state.keyMenu = null)}>
		{#each keyed as agent (agent.provider)}
			<MenuItem onselect={() => state.useKey(agent.provider)}>{agent.name}</MenuItem>
		{/each}
	</Menu>
{/if}

<AgentDialogs {agents} {runnersHref} onsignedin={signedIn} onsubmitkey={submitKey} oncopy={copyUserCode} />
