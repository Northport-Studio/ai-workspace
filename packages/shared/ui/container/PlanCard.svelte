<script lang="ts" module>
	export interface PlanStep {
		id: string;
		text: string;
		state: "done" | "running" | "pending" | "blocked";
		/** Trailing tag: read, plan, edit, verify, … */
		kind?: string;
		/** What the agent left for whoever goes on: shown under the step. */
		note?: string | null;
	}

	/** A group of steps from the agent's progress file, committed as one. */
	export interface PlanPhase {
		id: string;
		title: string;
		steps: PlanStep[];
		/** The commit that finished it, short. */
		commit?: string | null;
		/** The phase the work is in. */
		current?: boolean;
	}
</script>

<script lang="ts">
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** Model and effort, e.g. "CLAUDE OPUS · HIGH". */
		meta: string;
		/** The steps of a plan without phases. Ignored when `phases` has any. */
		steps: PlanStep[];
		/** The steps grouped by phase, each with its own count and the commit that finished it. */
		phases?: PlanPhase[];
		/** What the card reads at its head: "AGENT PLAN", or "PROGRESS" for the progress file. */
		label?: string;
	}

	let { meta, steps, phases = [], label = "AGENT PLAN" }: Props = $props();

	const groups = $derived(phases.length > 0 ? phases : [{ id: "all", title: "", steps, commit: null, current: false }]);
	const all = $derived(groups.flatMap((group) => group.steps));
	const doneCount = $derived(all.filter((s) => s.state === "done").length);
</script>

{#snippet row(step: PlanStep)}
	<div class={cx("flex items-center gap-[10px] text-[12.5px]", step.state === "pending" ? "text-fg-4" : step.state === "blocked" ? "text-amber" : "text-fg")} data-plan-step={step.state}>
		{#if step.state === "running"}
			<Spinner />
		{:else}
			<span class={cx("w-[12px] flex-none font-mono text-[12px]", step.state === "done" ? "text-green" : step.state === "blocked" ? "text-amber" : "text-fg-7")} aria-hidden="true">{step.state === "done" ? "✓" : step.state === "blocked" ? "!" : "○"}</span>
		{/if}
		<span class="min-w-0 flex-1">{step.text}</span>
		{#if step.kind}<span class="flex-none font-mono text-[10.5px] text-fg-4">{step.kind}</span>{/if}
	</div>
	{#if step.note}<div class="-mt-[4px] whitespace-pre-line pl-[22px] text-[11.5px] leading-[1.45] text-fg-4">{step.note}</div>{/if}
{/snippet}

<div class="mb-[6px] flex flex-col gap-[8px] rounded-[12px] bg-paper-panel px-[14px] py-[12px] text-fg">
	<div class="flex items-center gap-[8px]">
		<span class="min-w-0 flex-1 truncate font-mono text-[10.5px] font-medium tracking-[.05em] text-accent-text">{label} · {meta}</span>
		<span class="flex-none font-mono text-[10.5px] text-fg-4">{doneCount}/{all.length} steps</span>
	</div>
	{#each groups as group, i (group.id)}
		{#if group.title}
			{@const done = group.steps.filter((s) => s.state === "done").length}
			<div class={cx("flex items-center gap-[8px] font-mono text-[10.5px] tracking-[.03em]", i > 0 && "mt-[4px] border-t border-line-dim pt-[8px]", group.current ? "text-fg-2" : "text-fg-4")} data-plan-phase={i + 1}>
				<span class="min-w-0 flex-1 truncate">PHASE {i + 1} · {group.title}</span>
				{#if group.commit && done === group.steps.length}<span class="flex-none text-green" title="Committed as {group.commit}">{group.commit}</span>{/if}
				<span class="flex-none">{done}/{group.steps.length}</span>
			</div>
		{/if}
		{#each group.steps as step (step.id)}
			{@render row(step)}
		{/each}
	{/each}
</div>
