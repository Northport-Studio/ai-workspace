<script lang="ts">
	/*
	 * A goal's Activity: what happened to it, newest first. Its iterations (why each started and how it ended), plan changes (with Undo while they hold), sections its agent
	 * added to goal.md, stages done (their checkpoints), health updates, a pause, and when it was set. Each stage links
	 * to Stages.
	 */
	import { Icon, PlanChangeCard } from "@yard/shared/ui";
	import { ITERATION_OUTCOME, ITERATION_REASON, type GoalDto } from "#lib/state/goals.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { goalHref } from "./goal-page.ts";

	interface Props {
		session: WorkspaceSession;
		goal: GoalDto;
		base: string;
	}

	let { session, goal, base }: Props = $props();

	type Entry = { at: string; icon: "pencil" | "check-circle" | "pause" | "target" | "activity" | "file-text" | "refresh"; text: string; change?: GoalDto["changes"][number]; stage?: number; iteration?: number };

	const entries = $derived.by((): Entry[] => {
		const list: Entry[] = [{ at: goal.createdAt, icon: "target", text: `${goal.createdBy?.name ?? "Someone"} set the goal` }];
		for (const c of goal.changes) list.push(c.kind === "plan" ? { at: c.createdAt, icon: "pencil", text: c.summary, change: c } : { at: c.createdAt, icon: "file-text", text: `The goal agent added ${c.heading ?? "a section"} to goal.md from a message${c.undoneAt ? " (undone)" : ""}` });
		for (const s of goal.stages) if (s.doneAt) list.push({ at: s.doneAt, icon: "check-circle", text: `Stage ${s.index} · ${s.title} is done${s.tag ? `, tagged ${s.tag}` : ""}`, stage: s.index });
		if (goal.healthAt && goal.healthText) list.push({ at: goal.healthAt, icon: "activity", text: goal.healthText });
		if (goal.pausedAt) list.push({ at: goal.pausedAt, icon: "pause", text: `Paused by ${goal.pausedBy?.name ?? "someone"}` });
		for (const it of goal.iterations) list.push({ at: it.startedAt, icon: "refresh", text: `Iteration ${it.index} · ${it.detail ?? ITERATION_REASON[it.reason]} · ${it.running ? "running" : it.outcome ? ITERATION_OUTCOME[it.outcome] : "ended"}${it.summary ? `: ${it.summary}` : ""}`, iteration: it.index });
		return list.sort((a, b) => b.at.localeCompare(a.at));
	});

	let undoing = $state<string | null>(null);
	async function undo(changeId: string) {
		undoing = changeId;
		try {
			await session.goals!.undo(goal.id, changeId);
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			undoing = null;
		}
	}
	const canEdit = $derived(session.canEdit && session.workspace?.role !== "viewer");
</script>

<ol class="m-0 flex list-none flex-col gap-3 p-0" data-goal-activity>
	{#each entries as entry, i (i)}
		<li class="flex gap-3" data-goal-activity-iteration={entry.iteration}>
			<Icon name={entry.icon} size={16} class="mt-1 flex-none text-fg-muted" />
			<div class="flex min-w-0 flex-1 flex-col gap-1.5">
				<span class="text-body">
					{entry.text}
					{#if entry.stage}· <a class="text-small text-accent-text underline underline-offset-2" href={goalHref(base, goal.id, "stages")}>Stages</a>{/if}
					<span class="text-small text-fg-muted"> · {relativeTime(entry.at)}</span>
				</span>
				{#if entry.change && entry.change.diff.length}
					<div class="max-w-[520px]">
						<PlanChangeCard title={entry.change.summary === "First plan" ? "The plan" : "Plan change"} note={entry.change.summary === "First plan" ? "Written from the decisions so far." : undefined} lines={entry.change.diff} undone={!!entry.change.undoneAt} busy={undoing === entry.change.id} onundo={canEdit ? () => void undo(entry.change!.id) : undefined} />
					</div>
				{/if}
			</div>
		</li>
	{/each}
</ol>
