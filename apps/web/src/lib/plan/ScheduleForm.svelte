<script lang="ts">
	/*
	 * How often cycles start: weekly, every 2 weeks, monthly on a date, monthly on a weekday ("the first Thursday"),
	 * or every N weeks or months. Under it, the cycles it would make. Used by Cycle settings and the empty Plan page.
	 */
	import type { CycleNameStyle, CyclePreview } from "@yard/shared/contract";
	import { ordinal, preview } from "@yard/shared/plan";
	import { Select, cx } from "@yard/shared/ui";
	import { addDays, nextWeekday, range, ruleOf, type ScheduleDraft } from "./plan.svelte.ts";

	interface Props {
		draft: ScheduleDraft;
		nameStyle: CycleNameStyle;
		/** The number the first previewed cycle gets. */
		firstNumber: number;
		now: string;
		/** Cycles that stay as they are (the running one), listed first; the schedule applies after them. */
		lead?: CyclePreview[];
		/** Show "Custom: every N weeks or months". */
		custom?: boolean;
		title?: string;
		disabled?: boolean;
		onchange: (draft: ScheduleDraft) => void;
	}
	let { draft, nameStyle, firstNumber, now, lead = [], custom = true, title = "Coming up", disabled = false, onchange }: Props = $props();

	const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((label, i) => ({ value: String(i + 1), label }));
	const DAYS = Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: ordinal(i + 1) }));
	const NTH = [
		{ value: "1", label: "first" },
		{ value: "2", label: "second" },
		{ value: "3", label: "third" },
		{ value: "4", label: "fourth" },
		{ value: "-1", label: "last" },
	];
	const UNITS = [
		{ value: "weeks", label: "weeks" },
		{ value: "months", label: "months" },
	];
	const CHOICES: { value: ScheduleDraft["choice"]; label: string }[] = $derived([
		{ value: "weekly", label: "Weekly" },
		{ value: "biweekly", label: "Every 2 weeks" },
		{ value: "monthly_date", label: "Monthly, on a date" },
		{ value: "monthly_weekday", label: "Monthly, on a weekday" },
		...(custom ? [{ value: "custom" as const, label: "Custom" }] : []),
	]);

	const set = (change: Partial<ScheduleDraft>) => onchange({ ...draft, ...change });
	/** A new weekday moves the first cycle to that weekday, on or after the day picked. */
	const setWeekday = (value: string) => set({ weekday: Number(value), anchorOn: nextWeekday(draft.anchorOn, Number(value)) });
	const weekly = $derived(draft.choice === "weekly" || draft.choice === "biweekly" || (draft.choice === "custom" && draft.unit === "weeks"));
	const cycles = $derived([...lead, ...preview(ruleOf(draft), nameStyle, firstNumber, lead.length ? addDays(lead.at(-1)!.endsOn, 1) : now, 3 - lead.length)]);
	const when = (c: { startsOn: string; endsOn: string }) => (c.startsOn <= now && now <= c.endsOn ? "now" : c.startsOn === addDays(now, 1) ? "starts tomorrow" : null);
</script>

{#snippet when_(label: string)}<span class="text-small text-fg-muted">{label}</span>{/snippet}

<div class="flex flex-col gap-4" data-plan-schedule-form>
	<div class="flex flex-col gap-1" role="radiogroup" aria-label="How often cycles start">
		{#each CHOICES as choice (choice.value)}
			{@const on = draft.choice === choice.value}
			<div class={cx("flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 rounded-control px-2 py-1", on && "bg-surface-active")} data-plan-cadence={choice.value}>
				<label class="flex w-52 items-center gap-2.5 text-body">
					<input type="radio" name="plan-cadence" class="size-4 accent-accent" checked={on} {disabled} onchange={() => set({ choice: choice.value })} />
					<span class={cx(on && "font-semibold")}>{choice.label}</span>
				</label>
				{#if choice.value === "weekly" || choice.value === "biweekly"}
					{@render when_("starting")}
					<Select size="sm" label="Weekday" hideLabel disabled={disabled || !on} value={String(draft.weekday)} options={WEEKDAYS} onchange={setWeekday} />
					{#if on}
						{@render when_("from")}
						<input type="date" aria-label="First cycle from" {disabled} class="h-8 rounded-control border border-line bg-bg px-2 text-small text-fg" value={draft.anchorOn} onchange={(event) => event.currentTarget.value && set({ anchorOn: nextWeekday(event.currentTarget.value, draft.weekday) })} />
					{/if}
				{:else if choice.value === "monthly_date"}
					{@render when_("on the")}
					<Select size="sm" label="Day of the month" hideLabel disabled={disabled || !on} value={String(draft.monthDay)} options={DAYS} onchange={(value) => set({ monthDay: Number(value) })} />
				{:else if choice.value === "monthly_weekday"}
					{@render when_("on the")}
					<Select size="sm" label="Which" hideLabel disabled={disabled || !on} value={String(draft.nth)} options={NTH} onchange={(value) => set({ nth: Number(value) as ScheduleDraft["nth"] })} />
					<Select size="sm" label="Weekday" hideLabel disabled={disabled || !on} value={String(draft.weekday)} options={WEEKDAYS} onchange={setWeekday} />
				{:else}
					{@render when_("every")}
					<input type="number" min="1" max="12" aria-label="Every" disabled={disabled || !on} class="h-8 w-14 rounded-control border border-line bg-bg px-2 text-small text-fg" value={draft.every} onchange={(event) => set({ every: Math.min(12, Math.max(1, Number(event.currentTarget.value) || 1)) })} />
					<Select size="sm" label="Unit" hideLabel disabled={disabled || !on} value={draft.unit} options={UNITS} onchange={(value) => set({ unit: value as ScheduleDraft["unit"] })} />
					{#if on && !weekly}
						{@render when_("on the")}
						<Select size="sm" label="Day of the month" hideLabel {disabled} value={String(draft.monthDay)} options={DAYS} onchange={(value) => set({ monthDay: Number(value) })} />
					{:else}
						{@render when_("starting")}
						<Select size="sm" label="Weekday" hideLabel disabled={disabled || !on} value={String(draft.weekday)} options={WEEKDAYS} onchange={setWeekday} />
					{/if}
				{/if}
			</div>
		{/each}
	</div>
	<div class="flex flex-col gap-1.5" data-plan-schedule-preview>
		<span class="text-small text-fg-muted">{title}</span>
		<ol class="m-0 flex list-none flex-col gap-1 border-l-2 border-line py-0.5 pl-3">
			{#each cycles as c (c.startsOn)}
				<li class="grid grid-cols-[7rem_9rem_auto] gap-2 text-small">
					<span class="font-semibold">{c.name}</span>
					<span class="text-fg-muted">{range(c.startsOn, c.endsOn)}</span>
					<span class="text-fg-muted">{when(c) ?? ""}</span>
				</li>
			{/each}
		</ol>
	</div>
</div>
