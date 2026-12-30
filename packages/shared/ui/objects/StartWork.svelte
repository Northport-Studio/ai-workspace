<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import AgentMark from "./AgentMark.svelte";
	import { agentMarkFor, agentName, byAccount } from "./agent-mark.ts";
	import type { AgentAccountChoice } from "./types.ts";

	/** "Start with Claude" on an item (Pane's `.p-split.p-startwork`): the button starts; the caret picks another agent or account. */
	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "class"> {
		agent: string;
		account: string;
		accounts: AgentAccountChoice[];
		primary?: boolean;
		onstart?: () => void;
		onpick?: (choice: AgentAccountChoice) => void;
		class?: string;
	}

	let { agent, account, accounts, primary = false, onstart, onpick, class: klass = "", ...rest }: Props = $props();

	// ui-state: the caret the menu hangs off.
	let anchor = $state<HTMLButtonElement | null>(null);
	// ui-state: whether the menu is open.
	let open = $state(false);
	const groups = $derived(byAccount(accounts));
</script>

<div {...rest} class={["p-split sm p-startwork", klass]}>
	<button type="button" class={["p-btn sm", primary && "primary"]} onclick={onstart}>
		<Icon name="play" class="p-i sm" />Start with {agentName(agent)}<span class="p-acct"> · {account}</span>
	</button>
	<button
		bind:this={anchor}
		type="button"
		class={["p-btn sm caret", primary && "primary"]}
		aria-label="Choose agent and account"
		aria-haspopup="menu"
		aria-expanded={open}
		onclick={() => (open = !open)}><Icon name="chevron-down" class="p-i sm" /></button
	>
</div>
{#if open}
	<Menu {anchor} placement="bottom-end" label="Choose agent and account" class="p-model-menu" onclose={() => (open = false)}>
		{#each groups as g (g.account)}
			<div class="p-mhead">{g.account}{#if g.owner}<span class="p-mi-meta"> · {g.owner}</span>{/if}</div>
			{#each g.choices as c (c.agent)}
				<MenuItem
					checked={c.agent === agent && c.account === account}
					onselect={() => {
						open = false;
						onpick?.(c);
					}}
				>
					{#snippet leading()}<AgentMark {...agentMarkFor(c.agent)} size="sm" />{/snippet}
					{agentMarkFor(c.agent).title}
				</MenuItem>
			{/each}
		{/each}
	</Menu>
{/if}
