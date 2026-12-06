<script lang="ts">
	/*
	 * A cycle at a glance: its phases as a bar, its points under it (two rows when they crowd), a line at today, and
	 * done / doing / in review / rolled over. With no phases, a plain bar with Add phases.
	 */
	import type { CycleDto } from "@yard/shared/contract";
	import { shortDay } from "@yard/shared/plan";
	import { Button, Icon, cx } from "@yard/shared/ui";
	import { barOf, pointWhen, statsLine, type CycleStats } from "./plan.svelte.ts";

	interface Props {
		cycle: CycleDto;
		stats: CycleStats;
		now: string;
		canEdit: boolean;
		onphases: () => void;
	}
	let { cycle, stats, now, canEdit, onphases }: Props = $props();

	const bar = $derived(barOf(cycle, now));
	const line = $derived(statsLine(stats));
</script>

<section class="flex items-center gap-6 max-md:flex-col max-md:items-stretch" data-plan-timeline>
	<div class={cx("relative min-w-0 flex-1", bar.points.some((p) => p.row === 1) ? "h-24" : "h-20")}>
		<div class="absolute inset-x-0 top-5 flex h-7 rounded-control bg-bg-subtle" data-plan-bar>
			{#each bar.phases as p (p.phase.id)}
				<div
					class={cx("absolute inset-y-0 flex min-w-0 items-center overflow-hidden rounded-control border-r-2 border-bg px-2 text-small whitespace-nowrap", p.past ? "bg-surface-active text-fg-muted" : bar.today !== null && p.left <= bar.today && bar.today <= p.left + p.width ? "bg-accent-subtle text-fg" : "bg-surface-active text-fg")}
					style:left={`${p.left}%`}
					style:width={`${p.width}%`}
					title={`${p.phase.name} · ${shortDay(p.phase.from)} – ${shortDay(p.phase.to ?? p.phase.from)}`}
					data-plan-phase={p.phase.name}
				>
					<span class="truncate font-semibold">{p.phase.name}</span>
				</div>
			{/each}
			{#if !bar.phases.length && canEdit}
				<button type="button" class="flex items-center gap-1.5 px-2 text-small text-fg-muted hover:text-fg" onclick={onphases}><Icon name="plus" size={12} />Add phases</button>
			{/if}
		</div>
		{#if bar.today !== null}
			<div class="absolute top-4 h-9 w-0.5 -translate-x-1/2 bg-fg" style:left={`${bar.today}%`}></div>
			<span class="absolute top-0 -translate-x-1/2 text-small font-semibold whitespace-nowrap" style:left={`${bar.today}%`}>Today</span>
		{/if}
		{#each bar.points as p (p.phase.id)}
			<div class={cx("absolute flex flex-col", p.row ? "top-16" : "top-12", p.left < 12 ? "items-start" : p.left > 88 ? "-translate-x-full items-end" : "-translate-x-1/2 items-center")} style:left={`${p.left}%`} data-plan-point={p.phase.name}>
				<span class={cx("w-px", p.row ? "h-6 -mt-4" : "h-2", p.past ? "bg-line-strong" : "bg-fg")}></span>
				<span class={cx("text-small leading-tight whitespace-nowrap", p.past ? "text-fg-muted" : "text-fg")}><span class="font-medium">{p.phase.name}</span> · {pointWhen(p.phase)}</span>
			</div>
		{/each}
	</div>
	<div class="flex flex-none items-center gap-3 border-l border-line pl-6 max-md:border-l-0 max-md:pl-0">
		<div class="flex flex-col gap-1" data-plan-progress>
			<span class="text-body font-semibold tabular-nums">{stats.done} of {stats.all} done</span>
			<div class="h-1.5 w-40 overflow-hidden rounded-full bg-surface-active"><div class="h-full bg-accent" style:width={`${stats.all ? (100 * stats.done) / stats.all : 0}%`}></div></div>
			{#if line}<span class="text-small text-fg-muted">{line}</span>{/if}
		</div>
	</div>
	{#if canEdit}<Button size="sm" variant="ghost" onclick={onphases} data-plan-phases-open><Icon name="pencil" size={14} />Phases</Button>{/if}
</section>
