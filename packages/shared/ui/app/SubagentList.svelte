<script lang="ts" module>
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

	const STATUS: Record<SubagentStatus, { tone: "accent" | "green" | "red" | "muted"; label: string }> = {
		running: { tone: "accent", label: "running" },
		completed: { tone: "green", label: "done" },
		failed: { tone: "red", label: "failed" },
		stopped: { tone: "muted", label: "stopped" },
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
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import StatusDot from "../StatusDot.svelte";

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
	}

	let { subagents, now, stopping = [], title, onopen, onstop }: Props = $props();
</script>

<section class="flex flex-col gap-[3px]" aria-label={title ?? "Subagents"} data-subagent-list>
	{#if title}
		<h3 class="m-0 px-[6px] font-mono text-[10.5px] font-medium tracking-[0.04em] text-fg-4 uppercase">{title}</h3>
	{/if}
	<ul class="m-0 flex list-none flex-col gap-[2px] p-0">
		{#each subagents as row (row.id)}
			{@const status = STATUS[row.status]}
			{@const halting = stopping.includes(row.id)}
			<li class="group flex min-w-0 items-center gap-[6px] rounded-[7px] pr-[4px] transition-colors duration-100 hover:bg-white/4" data-subagent={row.id} data-subagent-status={row.status}>
				<button type="button" class="flex min-w-0 flex-1 cursor-pointer items-start gap-[8px] border-none bg-transparent px-[6px] py-[5px] text-left" title="Open {row.description}" onclick={() => onopen(row.id)}>
					<span class="flex h-[17px] w-[10px] flex-none items-center justify-center">
						{#if row.status === "running"}<Spinner size={10} />{:else}<StatusDot tone={status.tone} size={7} />{/if}
					</span>
					<span class="flex min-w-0 flex-1 flex-col gap-[1px]">
						<span class="flex min-w-0 items-baseline gap-[8px]">
							<span class="min-w-0 flex-1 truncate text-[12px] leading-[17px] text-fg-2">{row.description}</span>
							<span class="flex-none font-mono text-[10.5px] text-fg-5 tabular-nums" data-subagent-duration>{subagentDuration(row, now)}</span>
						</span>
						<span class="flex min-w-0 items-baseline gap-[6px] font-mono text-[10.5px] text-fg-5">
							<span class={cx("flex-none", row.status === "running" ? "text-accent-text" : row.status === "failed" ? "text-red" : "text-fg-4")} data-subagent-state>{halting ? "stopping…" : status.label}</span>
							{#if row.agentType}<span aria-hidden="true">·</span><span class="flex-none">{row.agentType}</span>{/if}
							{#if row.status === "running" && row.lastStep}<span aria-hidden="true">·</span><span class="min-w-0 truncate">{row.lastStep}</span>{/if}
						</span>
					</span>
					<Icon name="chevron-right" size={11} class="mt-[3px] flex-none text-fg-5" />
				</button>
				{#if onstop && row.canStop}
					<button
						type="button"
						class="flex flex-none cursor-pointer items-center gap-[4px] rounded-[5px] border border-line-soft bg-transparent px-[6px] py-[2px] font-mono text-[10.5px] text-fg-3 transition-colors duration-100 hover:border-line-2 hover:text-fg disabled:cursor-default disabled:opacity-60"
						disabled={halting}
						title="Stop this subagent only; the agent carries on"
						aria-label="Stop {row.description}"
						data-subagent-stop
						onclick={() => onstop(row.id)}><Icon name="stop" size={9} />Stop</button
					>
				{/if}
			</li>
		{/each}
	</ul>
</section>
