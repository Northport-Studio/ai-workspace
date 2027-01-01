<script lang="ts">
	/*
	 * Start work on a phone (W20): what `StartWork`'s split button and its caret menu hold, in a bottom sheet with rows a
	 * thumb can hit (44px). The agent and account, Plan first (when `planFirst` is given), where it runs (when there is
	 * more than one place), and a full-width Start at the foot. State: the app's `patterns/start-work.svelte.ts`.
	 */
	import { plural } from "../../src/format.ts";
	import Icon from "../Icon.svelte";
	import Toggle from "../Toggle.svelte";
	import BottomSheet from "../layout/BottomSheet.svelte";
	import AgentMark from "../objects/AgentMark.svelte";
	import { agentMarkFor, agentName, byAccount } from "../objects/agent-mark.ts";
	import type { AgentAccountChoice } from "../objects/types.ts";

	interface Props {
		agent: string;
		account: string;
		accounts: AgentAccountChoice[];
		planFirst?: boolean;
		places?: { id: string | null; label: string }[];
		place?: string | null;
		busy?: boolean;
		/** The sheet's title, with what it starts ("Start SHED-4"). */
		title?: string;
		/** Drawn in its parent's box (the design system, a phone mock). */
		inline?: boolean;
		onstart: () => void;
		onpick?: (choice: AgentAccountChoice) => void;
		onplanfirst?: (on: boolean) => void;
		onplace?: (id: string | null) => void;
		onclose: () => void;
	}

	let { agent, account, accounts, planFirst, places = [], place = null, busy = false, title = "Start work", inline = false, onstart, onpick, onplanfirst, onplace, onclose }: Props = $props();

	/** The agents shown before "Show N more agents": the first few, and the one picked. */
	const FEW = 4;
	let all = $state(false); // ui-state: every agent shows
	const few = $derived(accounts.filter((c, i) => i < FEW || (c.agent === agent && c.account === account)));
	const hidden = $derived(accounts.length - few.length);
	const groups = $derived(byAccount(all ? accounts : few));
</script>

<BottomSheet label={title} {title} {inline} {onclose} data-start-work-sheet>
	<div class="rows">
		{#each groups as g (g.account)}
			<div class="group p-c3">{g.account}{#if g.owner} · {g.owner}{/if}</div>
			{#each g.choices as c (c.agent)}
				{@const on = c.agent === agent && c.account === account}
				<button type="button" class={["row", on && "on"]} role="radio" aria-checked={on} onclick={() => onpick?.(c)}>
					<AgentMark {...agentMarkFor(c.agent)} size="sm" />
					<span class="name">{agentMarkFor(c.agent).title}</span>
					{#if on}<Icon name="check" class="p-i" />{/if}
				</button>
			{/each}
		{/each}
		{#if !all && hidden > 0}
			<button type="button" class="row more p-c3" onclick={() => (all = true)} data-start-work-more>
				<Icon name="chevron-down" class="p-i" />Show {plural(hidden, "more agent")}
			</button>
		{/if}
		{#if planFirst !== undefined}
			<div class="row toggle">
				<span class="name">Plan first<span class="p-c3 hint">Approve a plan before it works</span></span>
				<Toggle checked={planFirst} label="Plan first" onchange={(on) => onplanfirst?.(on)} />
			</div>
		{/if}
		{#if places.length > 1}
			<div class="group p-c3">Run on</div>
			{#each places as p (p.id ?? "")}
				{@const on = p.id === place}
				<button type="button" class={["row", on && "on"]} role="radio" aria-checked={on} onclick={() => onplace?.(p.id)}>
					<Icon name={p.id ? "monitor" : "server"} class="p-i" />
					<span class="name">{p.label}</span>
					{#if on}<Icon name="check" class="p-i" />{/if}
				</button>
			{/each}
		{/if}
	</div>
	{#snippet foot()}
		<button type="button" class="p-btn primary start" disabled={busy} aria-busy={busy || undefined} onclick={onstart} data-start-work-go>
			<Icon name={planFirst ? "list-checks" : "play"} class="p-i" />{planFirst ? "Plan" : "Start"} with {agentName(agent)}<span class="p-acct"> · {account}</span>
		</button>
	{/snippet}
</BottomSheet>

<style>
	.rows {
		display: flex;
		flex-direction: column;
		padding: 0 var(--s2);
	}
	.group {
		padding: var(--s2) var(--s2) var(--s-1);
		font-size: var(--text-sm);
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--s2);
		min-height: 44px;
		padding: 0 var(--s2);
		border: 0;
		border-radius: var(--r-2);
		background: none;
		color: inherit;
		font: inherit;
		font-size: var(--text-md);
		text-align: left;
		cursor: pointer;
	}
	.row:hover,
	.row.on {
		background: var(--hover);
	}
	.row.toggle {
		cursor: default;
	}
	.row.more {
		font-size: var(--text-sm);
	}
	.row.toggle:hover {
		background: none;
	}
	.name {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}
	.hint {
		font-size: var(--text-sm);
	}
	.start {
		width: calc(100% - 2 * var(--s3));
		min-height: 44px;
		margin: 0 var(--s3);
		justify-content: center;
	}

</style>
