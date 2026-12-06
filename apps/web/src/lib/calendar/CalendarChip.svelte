<script lang="ts" module>
	import type { CalendarDate, CalendarEntryDto } from "@yard/shared/contract";
	import type { IconName } from "@yard/shared/ui";

	/** How each kind of date reads: its icon and tone. Never colour alone: the icon and the words say what it is. */
	export const DATE_KIND: Record<CalendarDate["kind"], { icon: IconName; tone: string; name: string }> = {
		milestone: { icon: "target", tone: "text-accent-text", name: "Key date" },
		due: { icon: "check", tone: "text-warn-text", name: "Due" },
		mention: { icon: "file-text", tone: "text-fg-muted", name: "Mentioned in" },
	};
	/** A date's one line: "COB · Cycle 4", "T-12 Ship the bulk bar", "Launch notes". */
	export const dateText = (d: CalendarDate): string => (d.kind === "milestone" ? `${d.label}${d.detail ? ` · ${d.detail}` : ""}` : d.kind === "due" ? `${d.detail ? `${d.detail} ` : ""}${d.label}` : d.label);
	export const entryTime = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
	export type ChipItem = { date: CalendarDate; href: string } | { entry: CalendarEntryDto };
</script>

<script lang="ts">
	/*
	 * One thing on a day, as a single line: a key date, a due date or a mention (a link to where it comes from), or an
	 * entry (opens beside). An entry shows its time unless it is all day, a lock when it is private, and whose it is when
	 * it is not mine; its left edge is olive for mine, grey for others'.
	 */
	import { Icon, cx } from "@yard/shared/ui";

	interface Props {
		item: ChipItem;
		/** The entry that is open beside. */
		selected?: boolean;
		/** Leave the time out (the hour grid shows it by place). */
		timeless?: boolean;
		onpick?: (entry: CalendarEntryDto) => void;
	}
	let { item, selected = false, timeless = false, onpick }: Props = $props();
</script>

{#if "date" in item}
	{@const kind = DATE_KIND[item.date.kind]}
	<a href={item.href} class="flex min-w-0 items-center gap-1.5 rounded-control bg-bg-subtle px-1.5 py-0.5 text-small hover:bg-surface-hover" title={`${kind.name}: ${dateText(item.date)}`} data-calendar-date={item.date.kind}>
		<Icon name={kind.icon} size={12} class={cx("shrink-0", kind.tone)} />
		<span class="truncate">{dateText(item.date)}</span>
	</a>
{:else}
	{@const entry = item.entry}
	<button
		type="button"
		class={cx(
			"flex w-full min-w-0 items-center gap-1.5 rounded-control border border-l-4 border-line px-1.5 py-0.5 text-left text-small hover:bg-surface-hover",
			entry.mine ? "border-l-accent-text" : "border-l-fg-muted",
			selected ? "bg-surface-active" : "bg-surface",
		)}
		title={`${entry.title}${entry.mine ? "" : ` · ${entry.owner.name}`}${entry.visibility === "private" ? " · only you see it" : ""}`}
		aria-pressed={selected}
		onclick={() => onpick?.(entry)}
		data-calendar-entry={entry.id}
	>
		<!-- The title keeps its room; the time and whose it is give way first. -->
		<span class="min-w-0 shrink truncate font-medium">{entry.title}</span>
		{#if !timeless && !entry.allDay}<span class="min-w-0 shrink-[100] truncate text-fg-muted tabular-nums">{entryTime(entry.startsAt)}</span>{/if}
		{#if !entry.mine}<span class="min-w-0 shrink-[200] truncate text-fg-muted">{entry.owner.name}</span>{/if}
		{#if entry.visibility === "private"}<Icon name="lock" size={12} class="ml-auto shrink-0 text-fg-muted" />{/if}
	</button>
{/if}
