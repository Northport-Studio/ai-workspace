<script lang="ts" module>
	/** One made round on the rail: "Round 2 · 7 screens, from 5 comments". */
	export interface RailRound {
		round: number;
		/** What it holds and where it came from, in words; left out where there is no room. */
		detail?: string;
	}
</script>

<script lang="ts">
	/*
	 * The rounds of a prototype in a row: the made ones (the one shown filled in), and, dashed, the next round the open
	 * comments would make. Pressing a made round shows it (`onround`); without `onround` they are only read.
	 */
	import { cx } from "../cx.ts";

	interface Props {
		rounds: RailRound[];
		/** The round shown. */
		round: number;
		/** The round the open comments would make, and what waits for it ("5 comments waiting"). */
		next?: { round: number; detail: string } | null;
		onround?: (round: number) => void;
		/** `sm` leaves the details of the made rounds out (the review's header). */
		size?: "md" | "sm";
	}

	let { rounds, round, next = null, onround, size = "md" }: Props = $props();
	const step = "inline-flex h-8 flex-none items-center gap-2 rounded-(--r-2) border-none px-2 text-fg";
</script>

<ol class="m-0 flex min-w-0 list-none flex-wrap items-center gap-x-2 gap-y-1 p-0" aria-label="Rounds" data-prototype-rail>
	{#each rounds as entry, i (entry.round)}
		{@const active = entry.round === round}
		{#if i > 0}<li aria-hidden="true" class="h-px w-6 flex-none bg-line-strong"></li>{/if}
		<li class="flex min-w-0 items-center">
			{#snippet inner()}
				<span class={cx("size-2.5 flex-none rounded-full", active ? "bg-accent" : "bg-line-strong")}></span>
				<span class="whitespace-nowrap text-(length:--text-sm)/(--lh) font-semibold">Round {entry.round}</span>
				{#if entry.detail && size === "md"}<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{entry.detail}</span>{/if}
			{/snippet}
			{#if onround}
				<button type="button" class={cx(step, active ? "bg-(--press)" : "bg-transparent hover:bg-(--hover)")} aria-current={active ? "true" : undefined} data-nodrag data-prototype-rail-round={entry.round} onclick={() => onround(entry.round)}>{@render inner()}</button>
			{:else}
				<span class={cx(step, active ? "bg-(--press)" : "bg-transparent")} aria-current={active ? "true" : undefined} data-prototype-rail-round={entry.round}>{@render inner()}</span>
			{/if}
		</li>
	{/each}
	{#if next}
		{#if rounds.length}<li aria-hidden="true" class="h-px w-6 flex-none bg-line-strong"></li>{/if}
		<li class="flex min-w-0 items-center">
			<span class="inline-flex h-8 min-w-0 items-center gap-2 rounded-(--r-2) border border-dashed border-line-strong px-2" data-prototype-rail-next={next.round}>
				<span class="size-2.5 flex-none rounded-full border border-line-strong bg-(--panel)"></span>
				<span class="whitespace-nowrap text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Round {next.round}</span>
				<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{next.detail}</span>
			</span>
		</li>
	{/if}
</ol>
