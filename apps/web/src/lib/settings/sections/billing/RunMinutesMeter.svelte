<script lang="ts">
	/* Run minutes (O27): this month against the plan, and the months before. Stateless. */
	import { Meter } from "@yard/shared/ui";
	import { minutesMeter, periodName, type RunMinutes } from "./billing.svelte.ts";

	interface Props {
		periods: RunMinutes[];
		/** How many earlier months to list. */
		history?: number;
	}

	let { periods, history = 5 }: Props = $props();

	const current = $derived(periods[0] ?? null);
	const meter = $derived(current ? minutesMeter(current) : null);
</script>

<div class="p-setgroup-body" data-run-minutes>
	{#if current && meter}
		<div class="p-setting">
			<div class="p-setting-text">
				<span class="p-setting-label">{periodName(current.period)}</span>
				<div class="p-setting-desc">Runs on another machine, from the CLI or an automation{current.boxMinutes ? `; ${current.boxMinutes.toLocaleString("en-US")} on Yard's boxes` : ""}</div>
			</div>
			<div class="p-setting-ctl rm-meter"><Meter label="Run minutes this month" value={meter.value} text={meter.text} /></div>
		</div>
		{#each periods.slice(1, 1 + history) as p (p.period)}
			<div class="p-setting">
				<div class="p-setting-text"><span class="p-setting-label">{periodName(p.period)}</span></div>
				<div class="p-setting-ctl"><span class="p-c3">{minutesMeter(p).text}</span></div>
			</div>
		{/each}
	{:else}
		<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">No runs yet</span><div class="p-setting-desc">Minutes count from <code>yard run --on</code> and automations that run on another machine</div></div></div>
	{/if}
</div>

<style>
	.rm-meter {
		width: 240px;
	}
</style>
