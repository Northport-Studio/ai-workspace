<script lang="ts">
	/*
	 * Day and week as an hour grid: a head with each day, an all-day lane (key dates, due dates, mentions, all-day
	 * entries and entries that run past midnight), then the hours, with timed entries placed by their time and
	 * side by side where they overlap. A line marks now on today. Clicking an empty half hour adds an entry there;
	 * a day's name opens that day. It opens scrolled to the morning, or to the first entry when that is earlier.
	 */
	import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
	import { cx } from "@yard/shared/ui";
	import CalendarChip, { entryTime } from "./CalendarChip.svelte";
	import { byStart, datesOn, entriesOn, hhmm, nextSlot, placeTimed, spansDays } from "./calendar.svelte.ts";

	interface Props {
		days: string[];
		today: string;
		/** Minutes after midnight now, for the line on today. */
		nowMinutes: number;
		entries: CalendarEntryDto[];
		dates: CalendarDate[];
		/** The entry open beside, if any. */
		selected?: string | null;
		/** Where a key date, due date or mention links to. */
		hrefOf: (date: CalendarDate) => string;
		onpick: (entry: CalendarEntryDto) => void;
		/** Add an entry on a day, from `start` to `end` (`HH:MM`). */
		onadd: (day: string, start: string, end: string) => void;
		/** Open one day (its name, or "more" in the lane). */
		onday: (day: string) => void;
	}
	let { days, today, nowMinutes, entries, dates, selected = null, hrefOf, onpick, onadd, onday }: Props = $props();

	/** Pixels an hour takes. */
	const HOUR = 48;
	const HOURS = Array.from({ length: 24 }, (_, h) => h);
	const single = $derived(days.length === 1);
	/** How many lane items a day shows before "+N more" (all of them on a single day). */
	const LANE = 3;

	const lane = $derived(
		days.map((day) => {
			const items = [...datesOn(dates, day).map((date) => ({ date, href: hrefOf(date) })), ...entriesOn(entries, day).filter(spansDays).sort(byStart).map((entry) => ({ entry }))];
			return { day, items, shown: single ? items : items.slice(0, LANE) };
		}),
	);
	const placed = $derived(days.map((day) => placeTimed(entries, day)));

	const scrollToMorning = (el: HTMLElement) => {
		const first = Math.min(8 * 60, ...placed.flat().map((p) => p.start));
		el.scrollTop = Math.max(0, ((first - 30) / 60) * HOUR);
	};
	function add(event: MouseEvent, day: string) {
		// A key (Enter or Space) has no place to read: the next free hour.
		if (event.detail === 0) {
			const slot = nextSlot(day);
			return onadd(day, slot.start, slot.end);
		}
		const half = Math.max(0, Math.min(47, Math.floor(event.offsetY / (HOUR / 2))));
		onadd(day, hhmm(half * 30), half >= 46 ? "23:59" : hhmm(half * 30 + 60));
	}
	/** An hour as the browser's clock writes it: "9 AM" or "09". */
	const hourLabel = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: "numeric" });
	const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
	const dayName = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
</script>

<div class="min-h-0 flex-1 overflow-auto" {@attach scrollToMorning} data-calendar-grid={single ? "day" : "week"}>
	<div class="min-w-0">
		<!-- The head and the all-day lane stay in view while the hours scroll under them. -->
		<div class="sticky top-0 z-20 border-b border-line bg-bg">
			<div class="grid" style:grid-template-columns={`4rem repeat(${days.length}, minmax(0, 1fr))`}>
				<div></div>
				{#each days as day (day)}
					<button type="button" class="flex items-center justify-center gap-1.5 border-l border-line py-2 text-small hover:bg-surface-hover" onclick={() => onday(day)} title={`Open ${dayName(day)}`} data-calendar-head={day}>
						<span class={cx(day === today ? "font-semibold text-accent-text" : "text-fg-muted")}>{weekdayOf(day)}</span>
						<span class={cx("grid size-7 place-items-center rounded-full font-semibold tabular-nums", day === today ? "bg-accent text-accent-contrast" : "text-fg")}>{Number(day.slice(8))}</span>
					</button>
				{/each}
			</div>
			<div class="grid border-t border-line" style:grid-template-columns={`4rem repeat(${days.length}, minmax(0, 1fr))`} data-calendar-lane>
				<div class="flex items-start justify-end px-2 py-1.5 text-right text-small text-fg-muted">All day</div>
				{#each lane as { day, items, shown } (day)}
					<div class="flex min-h-9 min-w-0 flex-col gap-0.5 border-l border-line p-1" data-calendar-day={day}>
						{#each shown as item ("date" in item ? `${item.date.kind}:${item.date.ref}:${item.date.label}` : item.entry.id)}
							<CalendarChip {item} selected={"entry" in item && item.entry.id === selected} {onpick} />
						{/each}
						{#if items.length > shown.length}
							<button type="button" class="rounded-control px-1.5 text-left text-small text-fg-muted hover:bg-surface-hover hover:text-fg" onclick={() => onday(day)}>{items.length - shown.length} more</button>
						{/if}
					</div>
				{/each}
			</div>
		</div>

		<div class="grid" style:grid-template-columns={`4rem repeat(${days.length}, minmax(0, 1fr))`}>
			<div class="relative" style:height={`${24 * HOUR}px`} aria-hidden="true">
				{#each HOURS.slice(1) as h (h)}
					<span class="absolute right-2 -translate-y-1/2 text-small whitespace-nowrap text-fg-muted tabular-nums" style:top={`${h * HOUR}px`}>{hourLabel(h)}</span>
				{/each}
			</div>
			{#each days as day, i (day)}
				<div class={cx("relative border-l border-line", day === today && "bg-bg-subtle")} style:height={`${24 * HOUR}px`} data-calendar-hours={day}>
					{#each HOURS as h (h)}
						<div class="pointer-events-none absolute inset-x-0 border-t border-line" style:top={`${h * HOUR}px`}></div>
					{/each}
					<button type="button" class="absolute inset-0 cursor-cell focus-visible:outline-2 focus-visible:outline-focus" aria-label={`Add an entry on ${dayName(day)}`} onclick={(event) => add(event, day)} data-calendar-slot={day}></button>
					{#each placed[i] ?? [] as p (p.entry.id)}
						{@const short = p.end - p.start < 60}
						<button
							type="button"
							class={cx(
								"absolute z-10 flex min-w-0 overflow-hidden rounded-control border border-l-4 border-line px-1.5 text-left text-small shadow-sm hover:bg-surface-hover",
								short ? "items-center gap-1.5" : "flex-col py-0.5",
								p.entry.mine ? "border-l-accent-text" : "border-l-fg-muted",
								p.entry.id === selected ? "bg-surface-active" : "bg-surface",
							)}
							style:top={`${(p.start / 60) * HOUR + 1}px`}
							style:height={`${((p.end - p.start) / 60) * HOUR - 2}px`}
							style:left={`calc(${(p.col / p.cols) * 100}% + 2px)`}
							style:width={`calc(${100 / p.cols}% - 4px)`}
							title={`${entryTime(p.entry.startsAt)}–${entryTime(p.entry.endsAt)} ${p.entry.title}${p.entry.mine ? "" : ` · ${p.entry.owner.name}`}${p.entry.visibility === "private" ? " · only you see it" : ""}`}
							aria-pressed={p.entry.id === selected}
							onclick={() => onpick(p.entry)}
							data-calendar-entry={p.entry.id}
						>
							<!-- The title keeps its room; on a short entry the time gives way first, the rest is in the tooltip. -->
							<span class="min-w-0 truncate font-medium">{p.entry.title}</span>
							<span class={cx("min-w-0 truncate text-fg-muted tabular-nums", short && "shrink-[100]")}>{short ? entryTime(p.entry.startsAt) : `${entryTime(p.entry.startsAt)}–${entryTime(p.entry.endsAt)}${p.entry.mine ? "" : ` · ${p.entry.owner.name}`}${p.entry.visibility === "private" ? " · private" : ""}`}</span>
						</button>
					{/each}
					{#if day === today}
						<div class="pointer-events-none absolute inset-x-0 z-10 flex items-center" style:top={`${(nowMinutes / 60) * HOUR}px`} data-calendar-now>
							<span class="-ml-1 size-2 rounded-full bg-accent-text"></span>
							<span class="h-0.5 flex-1 bg-accent-text"></span>
						</div>
					{/if}
				</div>
			{/each}
		</div>
	</div>
</div>
