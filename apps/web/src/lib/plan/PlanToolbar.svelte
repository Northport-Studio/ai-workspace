<script lang="ts">
	/*
	 * Over the tasks: Cycles / Board, then filters (Mine, a goal, an assignee), Find a task, and the Backlog rail's
	 * toggle with its count.
	 */
	import type { CycleGoalDto } from "@yard/shared/contract";
	import { Button, Icon, Segmented, Select, TextField } from "@yard/shared/ui";
	import type { TaskFilter } from "./plan.svelte.ts";

	export type PlanView = "cycles" | "board";
	interface Props {
		view: PlanView;
		/** An event has no other cycles: only its board. */
		views: PlanView[];
		filter: TaskFilter;
		goals: CycleGoalDto[];
		people: { userId: string; name: string }[];
		backlog: number;
		backlogOpen: boolean;
		onview: (view: PlanView) => void;
		onfilter: (filter: TaskFilter) => void;
		onbacklog: () => void;
	}
	let { view, views, filter, goals, people, backlog, backlogOpen, onview, onfilter, onbacklog }: Props = $props();

	const LABEL: Record<PlanView, string> = { cycles: "Cycles", board: "Board" };
	const goalOptions = $derived([{ value: "", label: "All goals" }, ...goals.map((g) => ({ value: g.id, label: `${g.area} · ${g.title}` }))]);
	const personOptions = $derived([{ value: "", label: "Everyone" }, ...people.map((p) => ({ value: p.userId, label: p.name }))]);
	const set = (change: Partial<TaskFilter>) => onfilter({ ...filter, ...change });
</script>

<div class="flex flex-wrap items-center gap-2" data-plan-toolbar>
	{#if views.length > 1}
		<Segmented label="View" value={view} items={views.map((v) => ({ value: v, label: LABEL[v] }))} onchange={(value) => onview(value as PlanView)} data-plan-view />
		<span class="mx-1 h-5 w-px bg-line"></span>
	{/if}
	<Button size="sm" variant={filter.mine ? "secondary" : "ghost"} pressed={filter.mine} onclick={() => set({ mine: !filter.mine })} data-plan-mine><Icon name="user" size={14} />Mine</Button>
	{#if goals.length}<Select size="sm" label="Goal" hideLabel value={filter.goalId ?? ""} options={goalOptions} onchange={(value) => set({ goalId: value || null })} />{/if}
	<Select size="sm" label="Assignee" hideLabel value={filter.assigneeId ?? ""} options={personOptions} onchange={(value) => set({ assigneeId: value || null })} />
	<span class="flex-1"></span>
	<TextField size="sm" type="search" ariaLabel="Find a task" placeholder="Find a task" class="w-56 max-sm:w-full" value={filter.query} oninput={(value) => set({ query: value })} data={{ "data-plan-find": "" }} />
	<Button size="sm" variant={backlogOpen ? "secondary" : "ghost"} onclick={onbacklog} pressed={backlogOpen} data-plan-backlog-toggle><Icon name="archive" size={14} />Backlog · {backlog}</Button>
</div>
