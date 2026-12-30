<script lang="ts">
	import { COMPONENT_STATE, type ComponentState, type DayState, dayBars, formatUptime, problemDays, TONE_ICON } from "../../src/status/index.ts";
	import Status from "../Status.svelte";
	import { TONE_BG } from "../tone.ts";

	interface Props {
		name: string;
		description?: string | null;
		state: ComponentState;
		/** Oldest first; the last 90 days. On a phone only the last 30 show. */
		days: { date: string; state: DayState }[];
		uptime30d: number | null;
		uptime90d: number | null;
	}

	let { name, description = null, state, days, uptime30d, uptime90d }: Props = $props();

	const view = $derived(COMPONENT_STATE[state]);
	const bars = $derived(dayBars(days));
	const bad = $derived(problemDays(days));
	const bad30 = $derived(problemDays(days.slice(-30)));
	/** A day with no data is a light grey bar. */
	const BAR = { ...TONE_BG, neutral: "bg-(--line)" };
	const daysWith = (n: number) => (n ? `, ${n} ${n === 1 ? "day" : "days"} with problems` : "");
</script>

<div class="flex flex-col gap-3">
	<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
		<div class="min-w-0 flex-1">
			<h3 class="m-0 break-words text-(length:--text-md)/(--lh) font-semibold">{name}</h3>
			{#if description}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{description}</p>{/if}
		</div>
		<Status label={view.label} tone={view.tone} icon={TONE_ICON[view.tone]} variant="plain" />
	</div>
	<div class="flex h-7 gap-0.5" role="img" aria-label={`${name}, last 90 days: ${bad ? `${bad} ${bad === 1 ? "day" : "days"} with problems` : "no days with problems"}`}>
		{#each bars as bar, i (bar.date)}
			<span class={`min-w-0 flex-1 ${BAR[bar.tone]} ${i < bars.length - 30 ? "max-sm:hidden" : ""}`} title={bar.title}></span>
		{/each}
	</div>
	<div class="flex justify-between gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<span class="whitespace-nowrap"><span class="max-sm:hidden">90 days ago</span><span class="sm:hidden">30 days ago</span></span>
		<span class="text-center"><span class="max-sm:hidden">{formatUptime(uptime90d)} up{daysWith(bad)}</span><span class="sm:hidden">{formatUptime(uptime30d)} up</span></span>
		<span class="whitespace-nowrap">Today</span>
	</div>
</div>
