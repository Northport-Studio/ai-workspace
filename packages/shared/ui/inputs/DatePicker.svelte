<script lang="ts" module>
	/** A picked range; `end` is unset while the second day is still to be picked. */
	export interface DateRange {
		start: Date;
		end?: Date;
	}

	/** A quick choice beside the month: a phrase ("in 3 days", read by `parseDate`), a day, or null for "No date". */
	export interface DatePreset {
		label: string;
		value: string | Date | null;
	}

	export const DEFAULT_PRESETS: DatePreset[] = [
		{ label: "Today", value: "today" },
		{ label: "Tomorrow", value: "tomorrow" },
		{ label: "In 3 days", value: "in 3 days" },
		{ label: "Next week", value: "next week" },
		{ label: "No date", value: null },
	];
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import { addMonths, clampDay, dateKey, day, monthGrid, parseDate, sameDay, weekdays } from "./dates.ts";

	type Value = Date | DateRange | null;

	interface Props {
		value: Value;
		mode?: "single" | "range";
		min?: Date;
		max?: Date;
		presets?: DatePreset[];
		placeholder?: string;
		weekStart?: 0 | 1;
		/** The field's accessible name ("Due date"). */
		label: string;
		/** Shows the calendar in place, always open (the catalog, a settings page). */
		inline?: boolean;
		locale?: string;
		/** "Today" for the calendar's mark and the phrases. */
		today?: Date;
		disabled?: boolean;
		onChange: (value: Value) => void;
		class?: string;
	}

	let { value, mode = "single", min, max, presets = DEFAULT_PRESETS, placeholder = "No date", weekStart = 1, label, inline = false, locale, today = new Date(), disabled = false, onChange, class: klass = "" }: Props = $props();

	let open = $state(false); // ui-state: the popover is open
	let typed = $state<string | null>(null); // ui-state: what is being typed in the field, until it is read
	let focus = $state<Date | null>(null); // ui-state: the day with focus in the grid
	let grid = $state<HTMLElement>(); // ui-state: the grid, to move focus
	let field = $state<HTMLInputElement>(); // ui-state: the field, to return focus on close
	const uid = $props.id();

	const start = $derived(value instanceof Date ? value : (value?.start ?? null));
	const end = $derived(value instanceof Date ? null : (value?.end ?? null));
	const now = $derived(day(today));
	const shown = $derived(focus ?? start ?? now);
	const days = $derived(monthGrid(shown.getFullYear(), shown.getMonth(), weekStart));
	const dows = $derived(weekdays(weekStart, locale));
	const fmt = $derived(new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }));
	const title = $derived(new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(shown));
	const text = $derived(start ? (end ? `${fmt.format(start)} - ${fmt.format(end)}` : fmt.format(start)) : "");
	const invalid = $derived(typed !== null && typed.trim() !== "" && parseDate(typed, today) === null);

	const off = (d: Date) => (min && d < day(min)) || (max && d > day(max));

	function pick(d: Date) {
		if (off(d)) return;
		if (mode === "range") {
			if (!start || end || d < start) onChange({ start: d });
			else {
				onChange({ start, end: d });
				close();
			}
		} else {
			onChange(d);
			close();
		}
	}

	function close() {
		if (inline) return;
		open = false;
		focus = null;
		field?.focus();
	}

	function preset(p: DatePreset) {
		const d = p.value === null ? null : p.value instanceof Date ? day(p.value) : parseDate(p.value, today);
		if (p.value !== null && !d) return;
		onChange(d && mode === "range" ? { start: d } : d);
		if (mode === "single" || !d) close();
	}

	function moveTo(d: Date) {
		focus = clampDay(d, min, max);
		queueMicrotask(() => grid?.querySelector<HTMLElement>("[data-focus='true']")?.focus());
	}

	function gridKey(e: KeyboardEvent) {
		const next = dateKey(e.key, e.shiftKey, shown, weekStart);
		if (next) {
			e.preventDefault();
			moveTo(next);
		} else if (e.key === "Escape" && !inline) {
			e.preventDefault();
			e.stopPropagation();
			close();
		}
	}

	function fieldKey(e: KeyboardEvent) {
		if (e.key === "Enter") {
			e.preventDefault();
			if (typed !== null && typed.trim() !== "") {
				const d = parseDate(typed, today);
				if (d) {
					typed = null;
					pick(clampDay(d, min, max));
				}
			} else if (!open) open = true;
		} else if (e.key === "ArrowDown") {
			e.preventDefault();
			open = true;
			moveTo(start ?? now);
		} else if (e.key === "Escape" && open) {
			e.stopPropagation();
			typed = null;
			close();
		}
	}
</script>

{#snippet calendar()}
	<div class="p-datepicker">
		<div class="p-cal">
			<div class="p-cal-head">
				<span class="p-cal-title" id="{uid}-title">{title}</span>
				<button type="button" class="p-ib" aria-label="Previous month" onclick={() => (focus = addMonths(shown, -1))}><Icon name="chevron-left" size={16} class="p-i" /></button>
				<button type="button" class="p-ib" aria-label="Next month" onclick={() => (focus = addMonths(shown, 1))}><Icon name="chevron-right" size={16} class="p-i" /></button>
			</div>
			<div class="p-cal-grid" role="grid" aria-labelledby="{uid}-title" tabindex="-1" bind:this={grid} onkeydown={gridKey}>
				{#each dows as d, i (i)}<span class="p-cal-dow" role="columnheader">{d}</span>{/each}
				{#each days as d (d.getTime())}
					{@const inRange = !!start && !!end && d > start && d < end}
					{@const isStart = mode === "range" && sameDay(d, start) && !!end}
					{@const isEnd = mode === "range" && sameDay(d, end)}
					<button
						type="button"
						class="p-cal-day"
						class:is-today={sameDay(d, now)}
						class:is-out={d.getMonth() !== shown.getMonth()}
						class:is-range={inRange}
						class:is-start={isStart}
						class:is-end={isEnd}
						class:is-selected={!isStart && !isEnd && (sameDay(d, start) || sameDay(d, end))}
						role="gridcell"
						aria-selected={sameDay(d, start) || sameDay(d, end)}
						aria-current={sameDay(d, now) ? "date" : undefined}
						aria-disabled={off(d) || undefined}
						aria-label={d.toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
						data-focus={sameDay(d, shown)}
						tabindex={sameDay(d, shown) ? 0 : -1}
						onclick={() => pick(d)}>{d.getDate()}</button
					>
				{/each}
			</div>
		</div>
		{#if presets.length}
			<div class="p-cal-quick" role="menu" aria-label="Presets">
				{#each presets as p (p.label)}
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<div class="p-mi" role="menuitem" tabindex="-1" onclick={() => preset(p)}>{p.label}</div>
				{/each}
			</div>
		{/if}
	</div>
	<div class="p-cal-foot">
		Type a date or "in 3 days"
		{#if !inline}<button type="button" class="p-btn sm primary" onclick={close}>Done</button>{/if}
	</div>
{/snippet}

<div class="relative inline-flex flex-col gap-1 {klass}">
	{#if !inline}
		<div class="p-input" class:is-error={invalid} class:is-disabled={disabled} style:width="238px">
			<Icon name="calendar" size={16} class="p-i" />
			<input
				bind:this={field}
				value={typed ?? text}
				{placeholder}
				{disabled}
				aria-label={label}
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-invalid={invalid || undefined}
				oninput={(e) => (typed = e.currentTarget.value)}
				onblur={() => !invalid && (typed = null)}
				onkeydown={fieldKey}
				onclick={() => (open = true)}
			/>
		</div>
	{/if}
	{#if inline || open}
		<div
			class="p-popover static"
			role="dialog"
			aria-label={label}
			style:position={inline ? undefined : "absolute"}
			style:top={inline ? undefined : "calc(100% + 4px)"}
			style:z-index={inline ? undefined : "60"}
			onfocusout={(e) => !inline && e.relatedTarget && !e.currentTarget.parentElement?.contains(e.relatedTarget as Node) && ((open = false), (focus = null))}
		>
			{@render calendar()}
		</div>
	{/if}
</div>
