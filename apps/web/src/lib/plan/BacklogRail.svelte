<script lang="ts">
	/*
	 * The backlog beside the cycles: tasks with no cycle. Its cards are dragged onto a cycle to plan them, and a task
	 * dropped here leaves its cycle. "Add to the backlog" at the end.
	 */
	import type { TaskDto } from "@yard/shared/contract";
	import { Icon, IconButton, TextField } from "@yard/shared/ui";
	import TaskCard from "./TaskCard.svelte";
	import { taskDrop } from "./drop.ts";

	interface Props {
		tasks: TaskDto[];
		now: string;
		canEdit: boolean;
		selectedId: string | null;
		onopen: (task: TaskDto) => void;
		ondone: (task: TaskDto, done: boolean) => void;
		onmove: (taskIds: string[]) => void;
		onadd: (title: string) => Promise<boolean>;
		onclose: () => void;
	}
	let { tasks, now, canEdit, selectedId, onopen, ondone, onmove, onadd, onclose }: Props = $props();

	let adding = $state(false);
	let title = $state("");
	async function add() {
		const text = title.trim();
		if (text && (await onadd(text))) title = "";
	}
</script>

<aside class="flex w-80 flex-none flex-col gap-2 overflow-y-auto border-l border-line bg-bg-subtle px-3 py-3 data-drop-over:bg-surface-hover max-md:hidden" use:taskDrop={{ ondrop: onmove, enabled: canEdit }} aria-label="Backlog" data-plan-backlog>
	<div class="flex items-baseline gap-2">
		<h2 class="m-0 text-body font-semibold">Backlog</h2>
		<span class="text-small text-fg-muted">{tasks.length} not in a cycle</span>
		<span class="flex-1"></span>
		<IconButton label="Close the backlog" size={24} onclick={onclose}><Icon name="close" size={14} /></IconButton>
	</div>
	{#if canEdit}<p class="m-0 text-small text-fg-muted">Drag a task onto a cycle to plan it.</p>{/if}
	{#each tasks as task (task.id)}
		<TaskCard {task} area={task.area} {now} selected={selectedId === task.id} disabled={!canEdit} {onopen} {ondone} />
	{:else}
		<p class="m-0 text-small text-fg-muted">Nothing in the backlog.</p>
	{/each}
	{#if canEdit}
		{#if adding}
			<form onsubmit={(event) => (event.preventDefault(), add())}>
				<TextField size="sm" autofocus ariaLabel="Add to the backlog" placeholder="Task title, then Enter" value={title} oninput={(value) => (title = value)} onkeydown={(event) => event.key === "Escape" && (adding = false)} />
			</form>
		{:else}
			<button type="button" class="flex items-center gap-1.5 self-start px-1 py-1 text-small text-fg-muted hover:text-fg" onclick={() => (adding = true)} data-plan-add-task="backlog"><Icon name="plus" size={14} />Add to the backlog</button>
		{/if}
	{/if}
</aside>
