<script lang="ts">
	/*
	 * The Progress card of a project's page: how much of the plan is done and in progress (the same bar as the
	 * project's row and the plan under its spec, from `projectPlan`), then the plan's steps with their state, folded to
	 * the ones being worked on and those around them. The whole plan, with its phases, commits and the last check, is
	 * under the opened spec ("Plan and progress").
	 */
	import { Icon, PageCard, PlanBar } from "@yard/shared/ui";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import { planWaits, projectPlan } from "./progress.ts";
	import { planRows, planWindow, stepsDone, type PlanRow } from "./project-page.ts";

	interface Props {
		container: ContainerDto;
		/** "Plan and progress": the plan under the opened spec. */
		onplan: () => void;
	}

	let { container, onplan }: Props = $props();

	const plan = $derived(projectPlan(container));
	const rows = $derived(planRows(container));
	let all = $state(false);
	const shown = $derived(all ? { rows, more: 0 } : planWindow(rows));
	const working = $derived(container.agentState === "running" || container.agentState === "background");

	const ICON = { done: "check-circle", current: "loader", blocked: "alert", later: "circle" } as const;
	const TONE = { done: "text-ok-text", current: "text-info-text", blocked: "text-warn-text", later: "text-fg-muted" } as const;
	const WORD: Record<PlanRow["state"], string> = { done: "Done", current: "In progress", blocked: "Needs your answer", later: "Not started" };
	const LINK = "min-h-6 self-start border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11";
</script>

<PageCard title="Progress" data={{ "data-project-card": "progress", "data-plan-steps": `${plan?.done ?? 0}/${plan?.total ?? 0}`, "data-plan-active": String(plan?.active ?? 0) }}>
	{#snippet aside()}{plan ? stepsDone(plan.done, plan.total, plan.unit) : ""}{/snippet}
	{#if !plan}
		<p class="m-0 text-body text-fg-muted" data-plan-state="empty">{working ? "The agent has not written its plan yet." : "No plan yet. The agent writes one when it starts work."}</p>
	{:else}
		<PlanBar done={plan.done} active={plan.active} total={plan.total} unit={plan.unit} warn={planWaits(container, plan)} legend />
		<ol class="m-0 flex list-none flex-col gap-0.5 p-0" data-plan-rows>
			{#each shown.rows as row, i (i)}
				<li class="flex items-start gap-2 py-1 text-body" data-plan-row={row.state}>
					<Icon name={ICON[row.state]} size={18} class="mt-0.5 flex-none {TONE[row.state]}" label={WORD[row.state]} />
					<span class={["min-w-0 flex-1 [overflow-wrap:anywhere]", row.state === "later" && "text-fg-muted"]}>
						{row.text}
						{#if row.state === "current"}<span class="whitespace-nowrap text-small text-info-text">In progress</span>{:else if row.state === "blocked"}<span class="whitespace-nowrap text-small text-warn-text">Needs your answer</span>{/if}
					</span>
				</li>
			{/each}
		</ol>
		<div class="flex flex-wrap items-center gap-x-4 gap-y-1">
			{#if shown.more > 0}
				<button type="button" class={LINK} data-plan-more onclick={() => (all = true)}>Show {shown.more} more {shown.more === 1 ? "step" : "steps"}</button>
			{:else if all && rows.length > planWindow(rows).rows.length}
				<button type="button" class={LINK} onclick={() => (all = false)}>Show fewer steps</button>
			{/if}
			<button type="button" class={LINK} data-plan-open onclick={onplan}>Plan and progress</button>
		</div>
	{/if}
</PageCard>
