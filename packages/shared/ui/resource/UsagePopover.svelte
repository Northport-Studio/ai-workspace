<script lang="ts" module>
	export interface UsageLine {
		/** "Claude, this week". */
		label: string;
		/** "Resets on Monday", "620k of 1M, Opus 5.5". */
		detail?: string;
		/** 0 to 100. A line with no number is not shown. */
		value: number | null;
		/** What it reads from: a limit window's name (`five_hour`). */
		kind?: string;
	}

	/** What a chat used: the numbers beside the rings. */
	export interface UsageTotalsLine {
		/** "Input", "Total". */
		label: string;
		value: string;
	}
</script>

<script lang="ts">
	/* The numbers behind the rings. The caller says when it is open; what has no data is left out, never faked. */
	import Button from "../Button.svelte";
	import Popover from "../controls/Popover.svelte";
	import type { Placement } from "../anchor.ts";
	import UsageRing from "./UsageRing.svelte";

	interface Props {
		anchor: HTMLElement | null;
		placement?: Placement;
		/** This chat's context. */
		context?: UsageLine | null;
		/** The person's plans, per model and period. */
		subscriptions?: UsageLine[];
		/** Tokens and cost of the conversation, per kind. */
		totals?: UsageTotalsLine[];
		/** The account the turns ran with: "Work account, alex@…". */
		account?: string | null;
		/** "As of 3 min ago": limits are only seen during turns. */
		observed?: string | null;
		oncompact?: () => void;
		onclear?: () => void;
		onclose: () => void;
	}

	let { anchor, placement = "top-end", context, subscriptions = [], totals = [], account = null, observed = null, oncompact, onclear, onclose }: Props = $props();

	const hasContext = $derived(context?.value != null);
	const plans = $derived(subscriptions.filter((line) => line.value != null));
</script>

{#snippet line(item: UsageLine)}
	<div class="flex items-center gap-2.5" data-usage-window={item.kind}>
		<UsageRing value={item.value} label={item.label} size={36} />
		<div class="flex min-w-0 flex-1 flex-col">
			<span class="truncate font-medium text-fg">{item.label}</span>
			{#if item.detail}<span class="truncate text-(--text-2)">{item.detail}</span>{/if}
		</div>
		<span class="flex-none font-medium text-fg">{item.value}%</span>
	</div>
{/snippet}

<Popover {anchor} {placement} width={336} label="Usage" {onclose}>
	<div class="flex flex-col gap-2.5 text-(length:--text-sm)/(--lh)" data-usage-popover data-usage-details>
		{#if context && hasContext}
			<span class="text-(length:--text-md)/(--lh) font-semibold text-fg">This chat</span>
			{@render line(context)}
		{/if}
		{#if oncompact || onclear}
			<div class="flex gap-2">
				{#if oncompact}<Button size="sm" onclick={oncompact}>/compact</Button>{/if}
				{#if onclear}<Button size="sm" onclick={onclear}>/clear</Button>{/if}
			</div>
		{/if}
		{#if plans.length}
			{#if hasContext || oncompact || onclear}<hr class="m-0 border-0 border-t border-line" />{/if}
			<span class="text-(length:--text-md)/(--lh) font-semibold text-fg">Your subscriptions</span>
			{#each plans as plan (plan.label)}
				{@render line(plan)}
			{/each}
		{/if}
		{#if observed && plans.length}<span class="text-(--text-2)">{observed}</span>{/if}
		{#if account}<span class="truncate text-(--text-2)" data-usage-account>{account}</span>{/if}
		{#if totals.length}
			<hr class="m-0 border-0 border-t border-line" />
			<div class="flex flex-col gap-1" data-usage-totals>
				<span class="text-(length:--text-md)/(--lh) font-semibold text-fg">This conversation</span>
				{#each totals as total (total.label)}
					<span class="flex items-baseline justify-between gap-2 text-(--text-2)"><span>{total.label}</span><span class="font-medium text-fg">{total.value}</span></span>
				{/each}
			</div>
		{/if}
		{#if !hasContext && !plans.length && !totals.length}
			<span class="text-(--text-2)">No usage reported yet.</span>
		{/if}
	</div>
</Popover>
