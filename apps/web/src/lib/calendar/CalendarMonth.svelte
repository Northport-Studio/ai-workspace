<script lang="ts">
	/*
	 * A month as whole weeks, Monday first. Each day shows its first three things (key dates, due dates and mentions,
	 * then entries by time) and how many more; its number opens the day, and clicking the empty part of a day adds an
	 * entry on it. In a narrow pane a day is its number and a dot per thing, and tapping it opens the day.
	 */
	import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
	import { cx } from "@yard/shared/ui";
	import CalendarChip from "./CalendarChip.svelte";
	import { byStart, datesOn, entriesOn } from "./calendar.svelte.ts";

	interface Props {
		weeks: string[][];
		/** `YYYY-MM` of the month shown; days outside it are dimmed. */
		month: string;
		today: string;
		/** The day picked (its agenda shows beside). */
		day: string | null;
		entries: CalendarEntryDto[];
		dates: CalendarDate[];
		selected?: string | null;
		hrefOf: (date: CalendarDate) => string;
		onpick: (entry: CalendarEntryDto) => void;
		onadd: (day: string) => void;
		onday: (day: string) => void;
	}
	let { weeks, month, today, day: picked, entries, dates, selected = null, hrefOf, onpick, onadd, onday }: Props = $props();

	const SHOWN = 3;
	const NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
	const dayName = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
</script>

<div class="flex min-h-0 flex-1 flex-col overflow-auto p-4 @max-3xl:p-2">
	<div class="grid flex-1 grid-cols-7 overflow-hidden rounded-panel border border-line" style:grid-template-rows={`auto repeat(${weeks.length}, minmax(0, 1fr))`} data-calendar-month>
		{#each NAMES as name (name)}<div class="border-b border-line bg-bg-subtle py-1.5 text-center text-small text-fg-muted">{name}</div>{/each}
		{#each weeks.flat() as day, i (day)}
			{@const items = [...datesOn(dates, day).map((date) => ({ date, href: hrefOf(date) })), ...entriesOn(entries, day).sort(byStart).map((entry) => ({ entry }))]}
			{@const inMonth = day.slice(0, 7) === month}
			<div
				class={cx("relative flex min-h-14 min-w-0 flex-col gap-0.5 p-1 @3xl:min-h-28", i % 7 !== 0 && "border-l border-line", i >= 7 && "border-t border-line", day === picked ? "bg-surface-active" : inMonth ? "bg-bg" : "bg-bg-subtle")}
				data-calendar-day={day}
				data-calendar-out={inMonth ? undefined : ""}
			>
				<!-- Wide: the empty part adds an entry. Narrow: the whole day opens it. -->
				<button type="button" class="absolute inset-0 hidden cursor-cell @3xl:block" aria-label={`Add an entry on ${dayName(day)}`} onclick={() => onadd(day)}></button>
				<button type="button" class="absolute inset-0 @3xl:hidden" aria-label={`Open ${dayName(day)}, ${items.length} ${items.length === 1 ? "thing" : "things"}`} onclick={() => onday(day)}></button>
				<button
					type="button"
					class={cx("relative z-10 grid size-7 place-items-center self-start rounded-full text-small tabular-nums hover:bg-surface-hover", day === today ? "bg-accent font-semibold text-accent-contrast hover:bg-accent-hover" : inMonth ? "text-fg" : "text-fg-muted")}
					title={`Open ${dayName(day)}`}
					onclick={() => onday(day)}>{Number(day.slice(8))}</button
				>
				<div class="pointer-events-none relative z-10 hidden min-w-0 flex-col gap-0.5 @3xl:flex">
					{#each items.slice(0, SHOWN) as item ("date" in item ? `${item.date.kind}:${item.date.ref}:${item.date.label}` : item.entry.id)}
						<div class="pointer-events-auto min-w-0"><CalendarChip {item} selected={"entry" in item && item.entry.id === selected} {onpick} /></div>
					{/each}
					{#if items.length > SHOWN}
						<button type="button" class="pointer-events-auto self-start rounded-control px-1.5 text-small text-fg-muted hover:bg-surface-hover hover:text-fg" onclick={() => onday(day)}>{items.length - SHOWN} more</button>
					{/if}
				</div>
				{#if items.length}
					<span class="pointer-events-none flex flex-wrap gap-0.5 px-1 @3xl:hidden" aria-hidden="true">
						{#each items.slice(0, 6) as item, k (k)}<span class={cx("size-1.5 rounded-full", "entry" in item ? (item.entry.mine ? "bg-accent-text" : "bg-fg-muted") : "border border-fg-muted")}></span>{/each}
					</span>
				{/if}
			</div>
		{/each}
	</div>
</div>
