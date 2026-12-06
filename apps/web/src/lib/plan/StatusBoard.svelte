<script lang="ts">
	/*
	 * One cycle's tasks by status: To do, Doing, In review, Done. The columns are plain headings with a rule under them,
	 * and a task dropped on one takes its status. To do has "Add a task".
	 */
	import type { TaskDto, TaskStatus } from "@yard/shared/contract";
	import { Icon, TextField } from "@yard/shared/ui";
	import TaskCard from "./TaskCard.svelte";
	import { taskDrop } from "./drop.ts";
	import { BOARD, STATUS_LABEL } from "./plan.svelte.ts";

	interface Props {
		tasks: TaskDto[];
		now: string;
		canEdit: boolean;
		selectedId: string | null;
		onopen: (task: TaskDto) => void;
		ondone: (task: TaskDto, done: boolean) => void;
		onstatus: (taskIds: string[], status: TaskStatus) => void;
		onadd: (title: string) => Promise<boolean>;
	}
	let { tasks, now, canEdit, selectedId, onopen, ondone, onstatus, onadd }: Props = $props();

	let adding = $state(false);
	let title = $state("");
	async function add() {
		const text = title.trim();
		if (text && (await onadd(text))) title = "";
	}
</script>

<div class="grid grid-cols-4 gap-5 max-lg:grid-cols-2 max-sm:grid-cols-1" data-plan-board>
	{#each BOARD as status (status)}
		{@const list = tasks.filter((t) => t.status === status)}
		<div class="flex min-w-0 flex-col gap-2 rounded-panel data-drop-over:bg-surface-hover" use:taskDrop={{ ondrop: (ids) => onstatus(ids, status), enabled: canEdit }} data-plan-column={status}>
			<div class="flex items-baseline gap-2 border-b-2 border-line pb-1.5">
				<span class="text-body font-semibold">{STATUS_LABEL[status]}</span>
				<span class="flex-1"></span>
				<span class="text-small text-fg-muted tabular-nums">{list.length}</span>
			</div>
			{#each list as task (task.id)}
				<TaskCard {task} area={task.area} {now} selected={selectedId === task.id} disabled={!canEdit} {onopen} {ondone} />
			{/each}
			{#if status === "todo" && canEdit}
				{#if adding}
					<form onsubmit={(event) => (event.preventDefault(), add())}>
						<TextField size="sm" autofocus ariaLabel="Add a task" placeholder="Task title, then Enter" value={title} oninput={(value) => (title = value)} onkeydown={(event) => event.key === "Escape" && (adding = false)} />
					</form>
				{:else}
					<button type="button" class="flex items-center gap-1.5 self-start px-1 py-1 text-small text-fg-muted hover:text-fg" onclick={() => (adding = true)} data-plan-add-task="todo"><Icon name="plus" size={14} />Add a task</button>
				{/if}
			{/if}
		</div>
	{/each}
</div>
