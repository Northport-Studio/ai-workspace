<script lang="ts" module>
	export interface PlanStep {
		id: string;
		text: string;
		state: "done" | "running" | "pending";
		/** Trailing tag: read, plan, edit, verify, … */
		kind?: string;
	}
</script>

<script lang="ts">
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** Model and effort, e.g. "CLAUDE OPUS · HIGH". */
		meta: string;
		steps: PlanStep[];
	}

	let { meta, steps }: Props = $props();

	const doneCount = $derived(steps.filter((s) => s.state === "done").length);
</script>

<div class="mb-[6px] flex flex-col gap-[8px] rounded-[12px] bg-paper-panel px-[14px] py-[12px] text-fg">
	<div class="flex items-center gap-[8px]">
		<span class="min-w-0 flex-1 truncate font-mono text-[10.5px] font-medium tracking-[.05em] text-accent-text">AGENT PLAN · {meta}</span>
		<span class="flex-none font-mono text-[10.5px] text-fg-4">{doneCount}/{steps.length} steps</span>
	</div>
	{#each steps as step (step.id)}
		<div class={cx("flex items-center gap-[10px] text-[12.5px]", step.state === "pending" ? "text-fg-4" : "text-fg")}>
			{#if step.state === "running"}
				<Spinner />
			{:else}
				<span class={cx("w-[12px] flex-none font-mono text-[12px]", step.state === "done" ? "text-green" : "text-fg-7")} aria-hidden="true">{step.state === "done" ? "✓" : "○"}</span>
			{/if}
			<span class="min-w-0 flex-1">{step.text}</span>
			{#if step.kind}<span class="flex-none font-mono text-[10.5px] text-fg-4">{step.kind}</span>{/if}
		</div>
	{/each}
</div>
