<script lang="ts">
	/*
	 * An open task, in the side panel: done and its title; status, assignee, goal, cycle (with "Move to Cycle 25"),
	 * due; notes; the project doing it, or Start a project; and, from the page, its links and comments. Title and notes
	 * save when the field is left.
	 */
	import type { Snippet } from "svelte";
	import type { CycleDto, CycleGoalDto, TaskDto, TaskStatus } from "@yard/shared/contract";
	import { Button, Checkbox, Icon, Select, SidePanel, TextArea, TextField, cx } from "@yard/shared/ui";
	import { STATUS_LABEL, fromLabel } from "./plan.svelte.ts";

	export type TaskChange = Partial<{ title: string; body: string | null; status: TaskStatus; assigneeId: string | null; cycleId: string | null; cycleGoalId: string | null; dueOn: string | null }>;
	interface Props {
		task: TaskDto;
		/** Cycles a task can move to, and the one after its own. */
		cycles: CycleDto[];
		goals: CycleGoalDto[];
		people: { userId: string; name: string }[];
		canEdit: boolean;
		/** Where the project doing it opens. */
		projectHref: string | null;
		starting: boolean;
		onchange: (change: TaskChange) => void;
		onstart: () => void;
		onremove: () => void;
		onclose: () => void;
		linked?: Snippet;
	}
	let { task, cycles, goals, people, canEdit, projectHref, starting, onchange, onstart, onremove, onclose, linked }: Props = $props();

	let title = $state("");
	let body = $state("");
	let shown = $state<string | null>(null);
	$effect.pre(() => {
		if (shown === task.id) return;
		shown = task.id;
		title = task.title;
		body = task.body ?? "";
	});

	const statusOptions = (Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }));
	const personOptions = $derived([{ value: "", label: "No one" }, ...people.map((p) => ({ value: p.userId, label: p.name }))]);
	const goalOptions = $derived([{ value: "", label: "No goal" }, ...goals.map((g) => ({ value: g.id, label: `${g.area} · ${g.title}` }))]);
	const cycleOptions = $derived([{ value: "", label: "Backlog" }, ...cycles.map((c) => ({ value: c.id, label: c.name }))]);
	/** The cycle after the task's own, for "Move to". */
	const after = $derived.by(() => {
		const own = cycles.find((c) => c.id === task.cycleId);
		if (!own || own.kind === "event") return null;
		return cycles.filter((c) => c.kind === "cycle" && c.startsOn > own.startsOn).sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0] ?? null;
	});
	const done = $derived(task.status === "done");
	const from = $derived(fromLabel(task));
	const pulls = $derived(task.project?.pulls ?? []);
	const saveTitle = () => title.trim() && title.trim() !== task.title && onchange({ title: title.trim() });
	const saveBody = () => body !== (task.body ?? "") && onchange({ body: body || null });
</script>

<SidePanel title={task.ref} {onclose} data={{ "data-plan-task-panel": task.ref }}>
	<div class="flex items-start gap-2">
		<span class="mt-1.5 flex-none"><Checkbox checked={done} label={done ? "Mark not done" : "Mark done"} disabled={!canEdit} onchange={(next) => onchange({ status: next ? "done" : "todo" })} /></span>
		{#if canEdit}
			<TextField size="md" ariaLabel="Title" class="flex-1" value={title} oninput={(value) => (title = value)} onenter={saveTitle} data={{ "data-plan-task-title": "" }} />
		{:else}
			<h3 class={cx("m-0 text-h3 font-semibold", done && "text-fg-muted line-through")}>{task.title}</h3>
		{/if}
	</div>
	{#if from}<p class="m-0 flex items-center gap-1.5 text-small text-fg-muted"><Icon name="refresh" size={12} />Rolled over from {task.rolledFrom?.name}{task.rolledCount > 1 ? ` · ${task.rolledCount} times` : ""}</p>{/if}

	<dl class="m-0 grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-small" onfocusout={saveTitle}>
		<dt class="text-fg-muted">Status</dt>
		<dd class="m-0"><Select size="sm" label="Status" hideLabel disabled={!canEdit} value={task.status} options={statusOptions} onchange={(value) => onchange({ status: value as TaskStatus })} /></dd>
		<dt class="text-fg-muted">Assignee</dt>
		<dd class="m-0"><Select size="sm" label="Assignee" hideLabel disabled={!canEdit} value={task.assignee?.id ?? ""} options={personOptions} onchange={(value) => onchange({ assigneeId: value || null })} /></dd>
		{#if task.cycleId && goals.length}
			<dt class="text-fg-muted">Goal</dt>
			<dd class="m-0"><Select size="sm" label="Goal" hideLabel disabled={!canEdit} value={task.cycleGoalId ?? ""} options={goalOptions} onchange={(value) => onchange({ cycleGoalId: value || null })} /></dd>
		{/if}
		<dt class="text-fg-muted">Cycle</dt>
		<dd class="m-0 flex flex-wrap items-center gap-2">
			<Select size="sm" label="Cycle" hideLabel disabled={!canEdit} value={task.cycleId ?? ""} options={cycleOptions} onchange={(value) => onchange({ cycleId: value || null })} />
			{#if after && canEdit && !done}<Button size="sm" variant="ghost" onclick={() => onchange({ cycleId: after.id })} data-plan-move-next>Move to {after.name}</Button>{/if}
		</dd>
		<dt class="text-fg-muted">Due</dt>
		<dd class="m-0"><input type="date" aria-label="Due" disabled={!canEdit} class="h-8 rounded-control border border-line bg-bg px-2 text-small text-fg" value={task.dueOn ?? ""} onchange={(event) => onchange({ dueOn: event.currentTarget.value || null })} /></dd>
	</dl>

	<div class="flex flex-col gap-1.5">
		<span class="text-small font-semibold">Notes</span>
		<TextArea rows={3} autosize ariaLabel="Notes" placeholder="Notes, links, mentions" disabled={!canEdit} value={body} oninput={(value) => (body = value)} onblur={saveBody} />
	</div>

	<div class="flex flex-col gap-1.5 border-t border-line pt-3" data-plan-task-project>
		{#if task.project}
			<div class="flex items-center gap-2 text-small">
				<Icon name="layers" size={14} />
				<span class="font-semibold">{task.project.title}</span>
				<span class="text-fg-muted">· {task.project.agentState !== "idle" ? "Agent working" : task.project.status}</span>
				<span class="flex-1"></span>
				{#if projectHref}<Button size="sm" variant="ghost" href={projectHref}>Open</Button>{/if}
			</div>
			{#each pulls as pull (pull.number)}
				<a class={cx("flex items-center gap-1.5 text-small hover:text-fg", pull.state === "merged" ? "text-accent-text" : "text-fg-muted")} href={pull.url} target="_blank" rel="noreferrer"><Icon name={pull.state === "merged" ? "merge" : "pull-request"} size={12} />#{pull.number} {pull.state}</a>
			{:else}
				<span class="text-small text-fg-muted">No pull request yet</span>
			{/each}
		{:else if canEdit}
			<div class="flex items-center gap-2">
				<span class="flex-1 text-small text-fg-muted">A project works on this task with its notes as context.</span>
				<Button size="sm" variant="secondary" loading={starting} onclick={onstart} data-plan-start-project>Start a project</Button>
			</div>
		{/if}
	</div>

	{#if linked}<div class="-mx-4 border-t border-line">{@render linked()}</div>{/if}

	{#snippet foot()}
		{#if canEdit}<Button size="sm" variant="ghost" onclick={onremove} data-plan-task-delete><Icon name="trash" size={14} />Delete task</Button>{/if}
	{/snippet}
</SidePanel>
