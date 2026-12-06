<script lang="ts">
	/*
	 * The Cycles view: the cycle before, folded to what got done and what rolled over; the shown cycle, with the
	 * rollover line and Undo; and the two after it. Each column takes dropped tasks (from another cycle or the backlog
	 * rail) and has its own "Add a task". Columns are plain: a heading with a rule under it, no border or fill.
	 */
	import type { CycleDto, TaskDto } from "@yard/shared/contract";
	import { Button, Icon, IconButton, TextField, cx } from "@yard/shared/ui";
	import TaskCard from "./TaskCard.svelte";
	import { taskDrop } from "./drop.ts";
	import { range } from "./plan.svelte.ts";

	interface Props {
		past: CycleDto | null;
		current: CycleDto;
		next: CycleDto[];
		/** Each cycle's tasks, already filtered; dropped ones left out. */
		tasks: Record<string, TaskDto[]>;
		/** True while a cycle's tasks are still loading. */
		loading?: boolean;
		now: string;
		canEdit: boolean;
		selectedId: string | null;
		onopen: (task: TaskDto) => void;
		ondone: (task: TaskDto, done: boolean) => void;
		onmove: (taskIds: string[], cycleId: string) => void;
		onadd: (cycleId: string, title: string) => Promise<boolean>;
		onundo: (fromCycleId: string) => void;
		onpick: (cycleId: string) => void;
	}
	let { past, current, next, tasks, loading = false, now, canEdit, selectedId, onopen, ondone, onmove, onadd, onundo, onpick }: Props = $props();

	let unfolded = $state(false);
	let adding = $state<string | null>(null);
	let title = $state("");
	async function add(cycleId: string) {
		const text = title.trim();
		if (text && (await onadd(cycleId, text))) title = "";
	}

	const of = (id: string) => (tasks[id] ?? []).filter((t) => t.status !== "dropped");
	const count = (id: string) => {
		const list = of(id);
		return `${list.filter((t) => t.status === "done").length}/${list.length}`;
	};
	/** The cycle before: what got done there, and what rolled from it into the shown one. */
	const pastDone = $derived(past ? of(past.id).filter((t) => t.status === "done") : []);
	const pastOpen = $derived(past ? of(past.id).filter((t) => t.status !== "done") : []);
	const rolledOut = $derived(past ? of(current.id).filter((t) => t.rolledFrom?.id === past.id) : []);
	const open = (cycle: CycleDto) => !cycle.archivedAt && cycle.endsOn >= now;
</script>

{#snippet heading(cycle: CycleDto, isCurrent: boolean)}
	<div class={cx("flex items-baseline gap-2 border-b-2 pb-1.5", isCurrent ? "border-accent" : "border-line")}>
		<button type="button" class="text-body font-semibold whitespace-nowrap hover:underline" onclick={() => onpick(cycle.id)}>{cycle.name}</button>
		<span class="truncate text-small text-fg-muted whitespace-nowrap">{range(cycle.startsOn, cycle.endsOn)}</span>
		{#if isCurrent && cycle.startsOn <= now && now <= cycle.endsOn}<span class="text-small font-medium text-accent-text">Now</span>{/if}
		<span class="flex-1"></span>
		<span class="text-small text-fg-muted tabular-nums">{count(cycle.id)}</span>
	</div>
{/snippet}

{#snippet adder(cycle: CycleDto)}
	{#if canEdit && open(cycle)}
		{#if adding === cycle.id}
			<form class="flex flex-col gap-1" onsubmit={(event) => (event.preventDefault(), add(cycle.id))}>
				<TextField size="sm" autofocus ariaLabel={`Add a task to ${cycle.name}`} placeholder="Task title, then Enter" value={title} oninput={(value) => (title = value)} onkeydown={(event) => event.key === "Escape" && (adding = null)} />
			</form>
		{:else}
			<button type="button" class="flex items-center gap-1.5 self-start px-1 py-1 text-small text-fg-muted hover:text-fg" onclick={() => ((adding = cycle.id), (title = ""))} data-plan-add-task={cycle.id}><Icon name="plus" size={14} />Add a task</button>
		{/if}
	{/if}
{/snippet}

{#snippet column(cycle: CycleDto, isCurrent: boolean)}
	<div
		class={cx("flex flex-col gap-2 rounded-panel data-drop-over:bg-surface-hover", isCurrent ? "min-w-72 flex-[1.4]" : "min-w-60 flex-1")}
		use:taskDrop={{ ondrop: (ids) => onmove(ids, cycle.id), enabled: canEdit && open(cycle) }}
		data-plan-cycle={cycle.name}
		data-current={isCurrent || undefined}
	>
		{@render heading(cycle, isCurrent)}
		{#if cycle.rolledIn}
			<div class="flex items-center gap-2 text-small text-fg-muted" data-plan-rollover>
				<Icon name="refresh" size={14} />
				<span class="min-w-0 flex-1">{cycle.rolledIn.count} unfinished {cycle.rolledIn.count === 1 ? "task" : "tasks"} rolled over from {cycle.rolledIn.from.name}</span>
				{#if canEdit}<Button size="xs" variant="ghost" onclick={() => cycle.rolledIn && onundo(cycle.rolledIn.from.id)} data-plan-rollover-undo>Undo</Button>{/if}
			</div>
		{/if}
		{#each of(cycle.id) as task (task.id)}
			<TaskCard {task} area={task.area} {now} selected={selectedId === task.id} disabled={!canEdit} {onopen} {ondone} />
		{:else}
			{#if loading}<span class="px-1 text-small text-fg-muted">Loading…</span>{/if}
		{/each}
		{@render adder(cycle)}
	</div>
{/snippet}

<div class="flex min-h-0 gap-5 overflow-x-auto pb-2" data-plan-cycles>
	{#if past}
		<div class={cx("flex flex-none flex-col gap-2 rounded-panel data-drop-over:bg-surface-hover", unfolded ? "w-72" : "w-52")} use:taskDrop={{ ondrop: (ids) => onmove(ids, past.id), enabled: canEdit && !past.archivedAt }} data-plan-cycle-past={past.name}>
			<div class="flex items-baseline gap-2 border-b-2 border-line pb-1.5">
				<button type="button" class="text-body font-semibold whitespace-nowrap hover:underline" onclick={() => onpick(past.id)}>{past.name}</button>
				<span class="truncate text-small text-fg-muted whitespace-nowrap">{range(past.startsOn, past.endsOn)}</span>
				<span class="flex-1"></span>
				<IconButton label={unfolded ? "Fold" : "Unfold"} size={20} onclick={() => (unfolded = !unfolded)} data-plan-past-fold><Icon name={unfolded ? "chevron-left" : "chevron-right"} size={14} /></IconButton>
			</div>
			{#if unfolded}
				{#each of(past.id) as task (task.id)}
					<TaskCard {task} area={task.area} {now} selected={selectedId === task.id} disabled={!canEdit} {onopen} {ondone} />
				{/each}
			{:else}
				<span class="text-small text-fg-muted">{[`${pastDone.length} done`, rolledOut.length ? `${rolledOut.length} rolled over` : null, pastOpen.length ? `${pastOpen.length} still open` : null].filter(Boolean).join(" · ")}</span>
				<ul class="m-0 flex list-none flex-col gap-1 p-0">
					{#each [...pastDone, ...pastOpen] as task (task.id)}
						<li class="flex items-start gap-1.5 text-small text-fg-muted">
							<Icon name={task.status === "done" ? "check" : "dots"} size={14} class="mt-0.5 flex-none" />
							<button type="button" class="min-w-0 flex-1 truncate text-left hover:text-fg" title={task.title} onclick={() => onopen(task)}>{task.title}</button>
						</li>
					{/each}
					{#each rolledOut as task (task.id)}
						<li class="flex items-start gap-1.5 text-small text-fg-muted">
							<Icon name="refresh" size={14} class="mt-0.5 flex-none" />
							<button type="button" class="min-w-0 flex-1 truncate text-left hover:text-fg" title={`${task.title} · now in ${current.name}`} onclick={() => onopen(task)}>{task.title}</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
	{@render column(current, true)}
	{#each next as cycle (cycle.id)}{@render column(cycle, false)}{/each}
</div>
