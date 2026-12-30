<script lang="ts">
	/*
	 * A tile per priority (Must, Should, Nice to have) with how many of its criteria are met and a thin bar; a tile
	 * whose criteria are all met turns green. On the Criteria card and above the Plan tab's criteria.
	 */
	import { PlanBar } from "@yard/shared/ui";
	import { CRITERION_PRIORITIES } from "@yard/shared";
	import { BADGE, PRIORITY_LABEL, PRIORITY_TONE } from "./CriterionMarks.svelte";
	import { countLeft, type CriteriaSummary } from "./project-page.ts";

	interface Props {
		priorities: CriteriaSummary["priorities"];
	}

	let { priorities }: Props = $props();
</script>

<div class="grid grid-cols-3 gap-2" data-criteria-priorities>
	{#each CRITERION_PRIORITIES as priority (priority)}
		{@const count = priorities[priority]}
		{@const full = count.total > 0 && countLeft(count) === 0}
		<div class={["flex min-w-0 flex-col gap-1.5 rounded-(--r-2) border px-2.5 py-2", full ? "border-ok bg-ok-bg" : "border-line"]} data-criteria-tile={priority} data-met={`${count.done}/${count.total}`} data-full={full || undefined}>
			<span class="flex min-w-0"><span class="{BADGE} {PRIORITY_TONE[priority]} h-auto min-h-6 max-w-full whitespace-normal py-0.5">{PRIORITY_LABEL[priority]}</span></span>
			<span class="text-reading font-bold tabular-nums">{count.done} <span class="text-(length:--text-sm)/(--lh) font-normal text-(--text-2)">of {count.total}</span></span>
			<PlanBar done={count.done} total={Math.max(0, count.total - count.skipped)} unit="{PRIORITY_LABEL[priority].toLowerCase()} criteria" size="sm" />
		</div>
	{/each}
</div>
