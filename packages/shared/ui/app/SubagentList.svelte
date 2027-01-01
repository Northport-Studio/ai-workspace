<script lang="ts" module>
	import type { StatusTone } from "../Status.svelte";

	export type SubagentStatus = "running" | "completed" | "failed" | "stopped";

	export interface SubagentRow {
		id: string;
		/** What it was asked to do, in a few words: `Count files`. */
		description: string;
		/** Which kind of agent: `general-purpose`, `Explore`. */
		agentType?: string;
		status: SubagentStatus;
		/** ISO times: how long it ran is counted from these. */
		startedAt: string;
		endedAt?: string;
		/** What it is doing now. */
		lastStep?: string;
		/** It can be stopped on its own. */
		canStop: boolean;
	}

	const STATUS: Record<SubagentStatus, { tone: StatusTone; label: string }> = {
		running: { tone: "info", label: "Running" },
		completed: { tone: "ok", label: "Done" },
		failed: { tone: "danger", label: "Failed" },
		stopped: { tone: "neutral", label: "Stopped" },
	};

	export const subagentStatus = (status: SubagentStatus) => STATUS[status];

	/** "8s", "2m 05s", "1h 03m": how long a subagent ran, or has run so far (`now`). */
	export function subagentDuration(row: Pick<SubagentRow, "startedAt" | "endedAt">, now: number): string {
		const end = row.endedAt ? Date.parse(row.endedAt) : now;
		const seconds = Math.max(0, Math.floor((end - Date.parse(row.startedAt)) / 1000));
		if (seconds < 60) return `${seconds}s`;
		const minutes = Math.floor(seconds / 60);
		if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
		return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";

	interface Props {
		subagents: SubagentRow[];
		/** The current time, ticking while any runs: durations count up from it. */
		now: number;
		/** Ids asked to stop whose status has not changed yet. */
		stopping?: string[];
		/** Header text: `Running agents (2)`. */
		title?: string;
		onopen: (id: string) => void;
		/** Absent: no Stop buttons (a finished turn). */
		onstop?: (id: string) => void;
		/**
		 * The agents that have ended are not in `subagents` but behind one row under it: `label` says how many
		 * (`View 6 completed agents`), `tally` how they ended (`5 done, 1 failed`).
		 */
		completed?: { label: string; tally?: string } | null;
		/** That row was pressed: the app lists them. */
		oncompleted?: () => void;
	}

	let { subagents, now, stopping = [], title, onopen, onstop, completed = null, oncompleted }: Props = $props();
</script>

<section class="flex flex-col gap-1" aria-label={title ?? "Subagents"} data-subagent-list>
	{#if title && subagents.length > 0}
		<h3 class="m-0 px-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{title}</h3>
	{/if}
	{#if subagents.length > 0}
	<ul class="m-0 flex list-none flex-col gap-0.5 p-0">
		{#each subagents as row (row.id)}
			{@const status = STATUS[row.status]}
			{@const halting = stopping.includes(row.id)}
			<li class="group flex min-w-0 items-center gap-1.5 rounded-(--r-2) pr-1 transition-colors duration-150 hover:bg-(--hover)" data-subagent={row.id} data-subagent-status={row.status}>
				<button type="button" class="flex min-w-0 flex-1 cursor-pointer items-start gap-2 border-none bg-transparent px-1.5 py-1.5 text-left" title="Open {row.description}" onclick={() => onopen(row.id)}>
					<span class="flex min-w-0 flex-1 flex-col gap-0.5">
						<span class="flex min-w-0 items-baseline gap-2">
							<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) text-fg">{row.description}</span>
							<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2) tabular-nums" data-subagent-duration>{subagentDuration(row, now)}</span>
						</span>
						<span class="flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
							<span class="flex-none" data-subagent-state><Status variant="plain" tone={halting ? "neutral" : status.tone} label={halting ? "Stopping…" : status.label} /></span>
							{#if row.agentType}<span class="flex-none">{row.agentType}</span>{/if}
							{#if row.status === "running" && row.lastStep}<span class="min-w-0 truncate">{row.lastStep}</span>{/if}
						</span>
					</span>
					<Icon name="chevron-right" size={16} class="mt-1 flex-none text-(--text-2)" />
				</button>
				{#if onstop && row.canStop}
					<button
						type="button"
						class="flex h-7 flex-none cursor-pointer items-center gap-1 rounded-(--r-2) border border-line-strong bg-transparent px-2 text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) disabled:cursor-default disabled:opacity-60"
						disabled={halting}
						title="Stop this subagent only; the agent carries on"
						aria-label="Stop {row.description}"
						data-subagent-stop
						onclick={() => onstop(row.id)}><Icon name="square" size={14} />Stop</button
					>
				{/if}
			</li>
		{/each}
	</ul>
	{/if}
	{#if completed && oncompleted}
		<button
			type="button"
			class={["flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-(--r-2) border border-line bg-(--panel) px-2.5 text-left text-(length:--text-sm)/(--lh) font-medium text-fg transition-colors duration-150 hover:bg-(--hover)", subagents.length > 0 && "mt-1"]}
			data-subagents-completed
			onclick={oncompleted}
		>
			<Icon name="circle-check" size={16} class="flex-none text-ok-text" />
			<span class="flex-none">{completed.label}</span>
			<span class="min-w-0 flex-1 truncate text-right font-normal text-(--text-2)">{completed.tally ?? ""}</span>
			<Icon name="chevron-right" size={16} class="flex-none text-(--text-2)" />
		</button>
	{/if}
</section>
