<script lang="ts" module>
	import type { StatusTone } from "../Status.svelte";

	/** A step of the project's plan as the card lists it. */
	export interface ProjectStateStep {
		text: string;
		state: "done" | "active" | "todo" | "blocked";
	}

	/** Where a project stands, as its card (beside the sidebar) and a phone's sheet show it. */
	export interface ProjectState {
		title: string;
		status: { label: string; tone: StatusTone };
		/** The repository and branch it works on (the first, when it has several). */
		repo?: { name: string; branch: string } | null;
		/** Its plan: the progress file's steps, else the agent's task list. */
		steps?: ProjectStateStep[];
		/** "Claude Code", "Codex"; null when no agent was chosen yet. */
		agent?: string | null;
		additions: number;
		deletions: number;
		/** The last checks: "Passed", "2 failing", "Running", "Not run". */
		checks: { label: string; tone: StatusTone };
		/** The latest activity and when ("1 min ago"). */
		update?: { when: string; text: string } | null;
		/** Who started it and when. */
		started?: { by: string; when: string } | null;
	}
</script>

<script lang="ts">
	/*
	 * A project's state on one card: its title and status, repository and branch, "Step N of M" with a segmented bar
	 * and the steps, the agent, the lines changed, the checks, the last update, and who started it, with Open.
	 */
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import { TONE_TEXT } from "../tone.ts";

	interface Props extends ProjectState {
		/** "Open" at the foot of the card; left out where the sheet has its own buttons. */
		onopen?: () => void;
	}

	let { title, status, repo = null, steps = [], agent = null, additions, deletions, checks, update = null, started = null, onopen }: Props = $props();

	/** The step being worked on (the first one not done), 1-based; the last one when all are done. */
	const at = $derived.by(() => {
		const active = steps.findIndex((step) => step.state === "active" || step.state === "blocked");
		const next = active >= 0 ? active : steps.findIndex((step) => step.state === "todo");
		return next >= 0 ? next + 1 : steps.length;
	});
	/** Long plans show a window of steps around the one being worked on. */
	const WINDOW = 6;
	const shown = $derived.by(() => {
		if (steps.length <= WINDOW) return steps.map((step, i) => ({ step, i }));
		const start = Math.max(0, Math.min(at - 3, steps.length - WINDOW));
		return steps.slice(start, start + WINDOW).map((step, i) => ({ step, i: start + i }));
	});
	const SEGMENT: Record<ProjectStateStep["state"], string> = { done: "bg-ok", active: "bg-info", blocked: "bg-warn", todo: "bg-line-strong" };
	const TONE: Record<StatusTone, string> = { ...TONE_TEXT, neutral: "text-fg" };
	const initial = (name: string) => name.trim()[0]?.toUpperCase() ?? "?";
</script>

<div class="flex flex-col text-(length:--text-sm)/(--lh) text-fg" data-project-state>
	<div class="flex flex-col gap-1.5 px-3 pb-2.5 pt-3">
		<div class="flex items-start gap-2">
			<span class="line-clamp-2 min-w-0 flex-1 text-(length:--text-md)/(--lh) font-semibold" data-project-state-title>{title}</span>
			<Status label={status.label} tone={status.tone} class="flex-none" />
		</div>
		{#if repo}
			<span class="flex min-w-0 items-center gap-3 text-(--text-2)" data-project-state-repo>
				<span class="flex min-w-0 items-center gap-1"><Icon name="book-marked" size={12} class="flex-none" /><span class="truncate">{repo.name}</span></span>
				<span class="flex min-w-0 items-center gap-1"><Icon name="git-branch" size={12} class="flex-none" /><span class="truncate font-mono">{repo.branch}</span></span>
			</span>
		{/if}
	</div>

	{#if steps.length}
		<div class="flex flex-col gap-2 border-t border-line px-3 py-2.5" data-project-state-steps>
			<span class="font-semibold" data-project-state-step>Step {at} of {steps.length}</span>
			<span class="flex gap-1" aria-hidden="true">
				{#each steps as step, i (i)}<span class={["h-1 flex-1 rounded-full", SEGMENT[step.state]]}></span>{/each}
			</span>
			<ul class="m-0 flex list-none flex-col gap-1 p-0">
				{#each shown as { step, i } (i)}
					<li class={["flex min-w-0 items-center gap-2", step.state === "active" || step.state === "blocked" ? "font-medium text-fg" : "text-(--text-2)"]} data-step-state={step.state}>
						{#if step.state === "done"}<Icon name="circle-check" size={14} class="flex-none text-ok-text" label="Done" />
						{:else if step.state === "active"}<Icon name="loader-circle" size={14} class="flex-none text-info-text" label="In progress" />
						{:else if step.state === "blocked"}<Icon name="circle-alert" size={14} class="flex-none text-warn-text" label="Blocked" />
						{:else}<Icon name="circle" size={14} class="flex-none" label="To do" />{/if}
						<span class="min-w-0 truncate" title={step.text}>{step.text}</span>
					</li>
				{/each}
			</ul>
		</div>
	{/if}

	<dl class="m-0 grid grid-cols-3 gap-2 border-t border-line px-3 py-2.5">
		<div class="flex min-w-0 flex-col gap-0.5"><dt class="text-(--text-2)">Agent</dt><dd class="m-0 truncate font-medium" data-project-state-agent>{agent ?? "None yet"}</dd></div>
		<div class="flex min-w-0 flex-col gap-0.5">
			<dt class="text-(--text-2)">Changes</dt>
			<dd class="m-0 flex gap-1.5 font-mono font-medium" data-project-state-changes><span class="text-ok-text" aria-label="{additions} lines added">+{additions}</span><span class="text-danger-text" aria-label="{deletions} lines removed">−{deletions}</span></dd>
		</div>
		<div class="flex min-w-0 flex-col gap-0.5"><dt class="text-(--text-2)">Checks</dt><dd class={["m-0 truncate font-medium", TONE[checks.tone]]} data-project-state-checks>{checks.label}</dd></div>
	</dl>

	{#if update}
		<div class="flex flex-col gap-1 border-t border-line px-3 py-2.5" data-project-state-update>
			<span class="text-(--text-2)">Last update · {update.when}</span>
			<span class="line-clamp-3">{update.text}</span>
		</div>
	{/if}

	{#if started || onopen}
		<div class="flex items-center gap-2 border-t border-line px-3 py-2">
			{#if started}
				<span class="grid size-5 flex-none place-items-center rounded-full bg-(--hover) text-(length:--text-sm)/(--lh) font-semibold" aria-hidden="true">{initial(started.by)}</span>
				<span class="min-w-0 flex-1 truncate text-(--text-2)" data-project-state-started>Started by {started.by} · {started.when}</span>
			{:else}<span class="flex-1"></span>{/if}
			{#if onopen}
				<button type="button" class="flex flex-none items-center gap-0.5 rounded-(--r-2) border-none bg-transparent px-1 py-0.5 text-(length:--text-sm)/(--lh) font-semibold text-accent-text hover:underline" data-project-state-open onclick={onopen}>Open<Icon name="chevron-right" size={12} /></button>
			{/if}
		</div>
	{/if}
</div>
