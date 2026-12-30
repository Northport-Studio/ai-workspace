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
	/* The steps of an agent's plan, on `Card`: for the demos in the docs, and the spec pane in the catalog. */
	import { Card, cx, Icon, Spinner } from "@yard/shared/ui";

	interface Props {
		/** Model and effort, e.g. "Claude Opus, high effort". */
		meta: string;
		/** The steps of a plan without phases. Ignored when `phases` has any. */
		steps: PlanStep[];
		/** The steps grouped by phase, each with its own count and the commit that finished it. */
		phases?: PlanPhase[];
		/** What the card reads at its head: "Agent plan", or "Progress" for the progress file. */
		label?: string;
	}

	let { meta, steps, phases = [], label = "Agent plan" }: Props = $props();

	const groups = $derived(phases.length > 0 ? phases : [{ id: "all", title: "", steps, commit: null, current: false }]);
	const all = $derived(groups.flatMap((group) => group.steps));
	const doneCount = $derived(all.filter((s) => s.state === "done").length);
</script>

{#snippet row(step: PlanStep)}
	<div class={cx("flex items-center gap-2.5 text-(length:--text-md)/(--lh)", step.state === "pending" ? "text-(--text-2)" : step.state === "blocked" ? "text-warn-text" : "text-fg")} data-plan-step={step.state}>
		{#if step.state === "running"}
			<Spinner />
		{:else}
			<span class={cx("grid w-4 flex-none place-items-center", step.state === "done" ? "text-ok-text" : step.state === "blocked" ? "text-warn-text" : "text-(--text-2)")}><Icon name={step.state === "done" ? "check" : step.state === "blocked" ? "alert" : "circle"} size={16} label={step.state === "done" ? "Done" : step.state === "blocked" ? "Blocked" : "To do"} /></span>
		{/if}
		<span class="min-w-0 flex-1">{step.text}</span>
		{#if step.kind}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{step.kind}</span>{/if}
	</div>
	{#if step.note}<div class="-mt-1 whitespace-pre-line pl-[26px] text-(length:--text-sm)/(--lh) text-(--text-2)">{step.note}</div>{/if}
{/snippet}

<Card class="mb-1.5">
	{#snippet head()}<span class="font-medium text-fg">{label}</span> <span class="font-normal text-(--text-2)">({meta})</span>{/snippet}
	{#snippet actions()}<span class="tabular-nums font-normal text-(--text-2)">{doneCount}/{all.length} steps</span>{/snippet}
	{#each groups as group, i (group.id)}
		{#if group.title}
			{@const done = group.steps.filter((s) => s.state === "done").length}
			<div class={cx("flex items-center gap-2 text-(length:--text-sm)/(--lh) font-medium", i > 0 && "mt-1 border-t border-line pt-2", group.current ? "text-fg" : "text-(--text-2)")} data-plan-phase={i + 1}>
				<span class="min-w-0 flex-1 truncate">Phase {i + 1}: {group.title}</span>
				{#if group.commit && done === group.steps.length}<span class="flex-none font-mono font-normal text-ok-text" title="Committed as {group.commit}">{group.commit}</span>{/if}
				<span class="flex-none tabular-nums">{done}/{group.steps.length}</span>
			</div>
		{/if}
		{#each group.steps as step (step.id)}
			{@render row(step)}
		{/each}
	{/each}
</Card>
