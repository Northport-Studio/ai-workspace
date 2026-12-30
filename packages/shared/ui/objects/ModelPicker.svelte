<script lang="ts">
	import type { HTMLButtonAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import AgentMark from "./AgentMark.svelte";
	import { agentMarkFor, agentName, byAccount } from "./agent-mark.ts";
	import type { AgentAccountChoice } from "./types.ts";

	/**
	 * The agent and account a composer sends to (Pane's `.p-model`): a button with the agent's mark, opening a menu of the
	 * choices grouped by account. Presentational: the caller holds `value` and the list. Rest props and `class` go to the
	 * button.
	 */
	interface Props extends Omit<HTMLButtonAttributes, "value" | "onchange" | "class"> {
		value: AgentAccountChoice;
		accounts: AgentAccountChoice[];
		/** The account's name after the agent's, on the button. */
		showAccount?: boolean;
		align?: "start" | "end";
		onchange?: (value: AgentAccountChoice) => void;
		class?: string;
	}

	let { value, accounts, showAccount = false, align = "start", onchange, class: klass = "", ...rest }: Props = $props();

	// ui-state: the button the menu hangs off, and whether it is open.
	let anchor = $state<HTMLButtonElement | null>(null);
	// ui-state: whether the menu is open.
	let open = $state(false);
	const groups = $derived(byAccount(accounts));
	const same = (a: AgentAccountChoice) => a.agent === value.agent && a.account === value.account;
</script>

<button
	{...rest}
	bind:this={anchor}
	type="button"
	class={["p-model", klass]}
	aria-haspopup="menu"
	aria-expanded={open}
	onclick={() => (open = !open)}
>
	<AgentMark {...agentMarkFor(value.agent)} size="sm" />{agentName(value.agent)}{#if showAccount}<span class="p-acct"> · {value.account}</span>{/if}<Icon
		name="chevron-down"
		class="p-i xs"
	/>
</button>
{#if open}
	<Menu {anchor} placement={align === "end" ? "bottom-end" : "bottom-start"} label="Choose model and account" class="p-model-menu" onclose={() => (open = false)}>
		{#each groups as g (g.account)}
			<div class="p-mhead">{g.account}{#if g.owner}<span class="p-mi-meta"> · {g.owner}</span>{/if}</div>
			{#each g.choices as c (c.agent)}
				<MenuItem
					checked={same(c)}
					onselect={() => {
						open = false;
						onchange?.(c);
					}}
				>
					{#snippet leading()}<AgentMark {...agentMarkFor(c.agent)} size="sm" />{/snippet}
					{agentMarkFor(c.agent).title}
				</MenuItem>
			{/each}
		{/each}
	</Menu>
{/if}
