<script lang="ts">
	/*
	 * Days as a list: each day's name, then its key dates, due dates and mentions, then its entries by time. The
	 * week in a narrow pane, and the picked day beside the grid in a wide one. A day with nothing says so in one line.
	 */
	import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
	import { Icon, IconButton, cx } from "@yard/shared/ui";
	import CalendarChip, { entryTime } from "./CalendarChip.svelte";
	import { byStart, datesOn, dayLabel, entriesOn } from "./calendar.svelte.ts";

	interface Props {
		days: string[];
		today: string;
		entries: CalendarEntryDto[];
		dates: CalendarDate[];
		selected?: string | null;
		hrefOf: (date: CalendarDate) => string;
		onpick: (entry: CalendarEntryDto) => void;
		onadd: (day: string) => void;
		/** Open one day; without it, a day's name is not a button. */
		onday?: (day: string) => void;
		class?: string;
	}
	let { days, today, entries, dates, selected = null, hrefOf, onpick, onadd, onday, class: klass = "" }: Props = $props();
</script>

<div class={cx("flex flex-col", klass)} data-calendar-agenda>
	{#each days as day (day)}
		{@const ds = datesOn(dates, day)}
		{@const es = entriesOn(entries, day).sort(byStart)}
		<section class="flex flex-col gap-1 border-b border-line py-2 last:border-b-0" data-calendar-day={day}>
			<div class="flex items-center gap-2">
				{#if onday}
					<button type="button" class={cx("rounded-control text-left text-small font-semibold hover:underline", day === today ? "text-accent-text" : "text-fg")} onclick={() => onday(day)}>{dayLabel(day)}</button>
				{:else}
					<h3 class={cx("m-0 text-small font-semibold", day === today ? "text-accent-text" : "text-fg")}>{dayLabel(day)}</h3>
				{/if}
				{#if day === today}<span class="text-small text-accent-text">Today</span>{/if}
				{#if !ds.length && !es.length}<span class="text-small text-fg-muted">Nothing</span>{/if}
				<span class="ml-auto"><IconButton label={`Add an entry on ${dayLabel(day)}`} size={28} onclick={() => onadd(day)}><Icon name="plus" size={14} /></IconButton></span>
			</div>
			{#each ds as date (`${date.kind}:${date.ref}:${date.label}`)}<CalendarChip item={{ date, href: hrefOf(date) }} />{/each}
			{#each es as entry (entry.id)}
				<div class="flex min-w-0 items-center gap-2">
					<span class="w-16 shrink-0 text-right text-small whitespace-nowrap text-fg-muted tabular-nums">{entry.allDay ? "All day" : entryTime(entry.startsAt)}</span>
					<div class="min-w-0 flex-1"><CalendarChip item={{ entry }} timeless selected={entry.id === selected} {onpick} /></div>
				</div>
			{/each}
		</section>
	{/each}
</div>
