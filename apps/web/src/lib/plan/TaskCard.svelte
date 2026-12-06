<script lang="ts">
	/*
	 * One task on the Plan page: the shared Checkbox marks it done, the title opens it. Under the title, its ref, goal
	 * area, Doing / In review as a word, due date, pull request or agent, and "From 23" when it rolled over. Dragged
	 * with the workspace's one drag payload (`setItemDrag`), as a `task` item.
	 */
	import type { TaskDto } from "@yard/shared/contract";
	import { shortDay } from "@yard/shared/plan";
	import { Avatar, Checkbox, Icon, cx, setItemDrag } from "@yard/shared/ui";
	import { fromLabel } from "./plan.svelte.ts";

	interface Props {
		task: TaskDto;
		/** The goal's area, when the task has a goal. */
		area?: string | null;
		selected?: boolean;
		/** Today, for an overdue due date. */
		now: string;
		disabled?: boolean;
		onopen: (task: TaskDto) => void;
		ondone: (task: TaskDto, done: boolean) => void;
		ondragging?: (task: TaskDto | null) => void;
	}
	let { task, area = null, selected = false, now, disabled = false, onopen, ondone, ondragging }: Props = $props();

	const done = $derived(task.status === "done");
	const word = $derived(task.status === "doing" ? "Doing" : task.status === "review" ? "In review" : null);
	const pull = $derived(task.project?.pulls.find((p) => p.state === "open") ?? task.project?.pulls.find((p) => p.state === "merged") ?? null);
	const working = $derived(task.project && task.project.agentState !== "idle");
	const from = $derived(fromLabel(task));

	function dragstart(event: DragEvent) {
		setItemDrag(event.dataTransfer, { type: "task", id: task.id, label: `${task.ref} ${task.title}`, source: {} });
		if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
		ondragging?.(task);
	}
</script>

<div
	class={cx("flex gap-2 rounded-panel border bg-surface px-2.5 py-2", selected ? "border-accent-text" : "border-line", !disabled && "cursor-grab active:cursor-grabbing")}
	role="group"
	aria-label={`${task.ref} ${task.title}`}
	draggable={!disabled}
	ondragstart={dragstart}
	ondragend={() => ondragging?.(null)}
	data-plan-task={task.ref}
	data-status={task.status}
>
	<span class="mt-0.5 flex-none"><Checkbox checked={done} label={done ? `Mark ${task.ref} not done` : `Mark ${task.ref} done`} {disabled} onchange={(next) => ondone(task, next)} /></span>
	<div class="flex min-w-0 flex-1 flex-col gap-1">
		<button type="button" class={cx("text-left text-small text-fg hover:underline", done && "text-fg-muted line-through decoration-1")} onclick={() => onopen(task)} data-plan-task-open>{task.title}</button>
		<div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small text-fg-muted">
			<span class="font-mono tabular-nums">{task.ref}</span>
			{#if area}<span>{area}</span>{/if}
			{#if word}<span class="text-fg" data-plan-task-status>{word}</span>{/if}
			{#if task.dueOn && !done}<span class={task.dueOn < now ? "text-danger-text" : "text-warn-text"}>Due {shortDay(task.dueOn)}</span>{/if}
			{#if pull}<a class={cx("inline-flex items-center gap-1 hover:text-fg", pull.state === "merged" && "text-accent-text")} href={pull.url} target="_blank" rel="noreferrer"><Icon name={pull.state === "merged" ? "merge" : "pull-request"} size={12} />#{pull.number}</a>{/if}
			{#if working}<span class="inline-flex items-center gap-1"><Icon name="layers" size={12} />Agent working</span>{/if}
			{#if from}<span class="inline-flex items-center gap-1" title={`Rolled over from ${task.rolledFrom?.name}`} data-plan-task-from><Icon name="refresh" size={12} />{from}</span>{/if}
		</div>
	</div>
	{#if task.assignee}<Avatar name={task.assignee.name} seed={task.assignee.id} size={20} />{/if}
</div>
