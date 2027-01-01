<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import AgentMark from "./AgentMark.svelte";
	import { agentMarkFor, agentName, byAccount } from "./agent-mark.ts";
	import type { AgentAccountChoice } from "./types.ts";

	/**
	 * "Start with Claude" on an item (Pane's `.p-split.p-startwork`): the button starts; the caret picks another agent or
	 * account, Plan first (when `planFirst` is given) and where it runs (when `places` are). State: the app's
	 * `patterns/start-work.svelte.ts`.
	 */
	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "class"> {
		agent: string;
		account: string;
		accounts: AgentAccountChoice[];
		primary?: boolean;
		/** Plan first: the agent writes a plan to approve before it works. */
		planFirst?: boolean;
		/** Where it can run: the project's default first (`id: null`). */
		places?: { id: string | null; label: string }[];
		place?: string | null;
		/** It is starting: the button waits. */
		busy?: boolean;
		onstart?: () => void;
		onpick?: (choice: AgentAccountChoice) => void;
		onplanfirst?: (on: boolean) => void;
		onplace?: (id: string | null) => void;
		/** "Connect another account…" at the foot of the menu. */
		onconnect?: () => void;
		/** "Project default…": the project's settings, where its default agent and machine are chosen. */
		ondefault?: () => void;
		class?: string;
	}

	let { agent, account, accounts, primary = false, planFirst, places = [], place = null, busy = false, onstart, onpick, onplanfirst, onplace, onconnect, ondefault, class: klass = "", ...rest }: Props = $props();

	// ui-state: the caret the menu hangs off.
	let anchor = $state<HTMLButtonElement | null>(null);
	// ui-state: whether the menu is open.
	let open = $state(false);
	const groups = $derived(byAccount(accounts));
	const what = $derived(`${planFirst ? "Plan" : "Start"} with ${agentName(agent)}`);
</script>

<!-- The words are in spans of their own, so a narrow row (ItemRow) can fold the button to its icon; the name stays. -->
<div {...rest} class={["p-split sm p-startwork", klass]}>
	<button type="button" class={["p-btn sm", primary && "primary"]} disabled={busy} aria-busy={busy || undefined} aria-label={account ? `${what} · ${account}` : what} title={account ? `${what} · ${account}` : what} onclick={onstart}>
		<Icon name={planFirst ? "list-checks" : "play"} class="p-i sm" /><span class="p-sw-text">{what}</span><span class="p-acct"> · {account}</span>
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
					disabled={c.expired}
					hint={c.expired ? "key expired" : undefined}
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
		{#if planFirst !== undefined}
			<MenuDivider />
			<MenuItem checked={planFirst} toggle hint="Approve a plan first" onselect={() => onplanfirst?.(!planFirst)}>Plan first</MenuItem>
		{/if}
		{#if places.length > 1}
			<MenuDivider />
			<div class="p-mhead">Run on</div>
			{#each places as p (p.id ?? "")}
				<MenuItem checked={p.id === place} icon={p.id ? "monitor" : "server"} onselect={() => ((open = false), onplace?.(p.id))}>{p.label}</MenuItem>
			{/each}
		{/if}
		{#if onconnect || ondefault}
			<MenuDivider />
			{#if onconnect}<MenuItem icon="plus" onselect={() => ((open = false), onconnect())}>Connect another account…</MenuItem>{/if}
			{#if ondefault}<MenuItem icon="settings" onselect={() => ((open = false), ondefault())}>Project default…</MenuItem>{/if}
		{/if}
	</Menu>
{/if}
