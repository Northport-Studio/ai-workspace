<script lang="ts" module>
	export type BackgroundState = "running" | "exited" | "stopped";

	export interface BackgroundRow {
		id: string;
		/** The command as it was started: `bun run e2e`. */
		command: string;
		state: BackgroundState;
		/** ISO times: how long it ran is counted from these. */
		startedAt: string;
		endedAt?: string;
		/** Who stopped it, when it was stopped. */
		stoppedBy?: string;
	}

	/** "45 s", "12 min", "1 h 05 min": how long a process ran, or has run so far (`now`). */
	export function backgroundDuration(row: Pick<BackgroundRow, "startedAt" | "endedAt">, now: number): string {
		const end = row.endedAt ? Date.parse(row.endedAt) : now;
		const seconds = Math.max(0, Math.floor((end - Date.parse(row.startedAt)) / 1000));
		if (seconds < 60) return `${seconds} s`;
		const minutes = Math.floor(seconds / 60);
		if (minutes < 60) return `${minutes} min`;
		return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
	}

	/** What a row says about itself: `running 12 min`, `ended after 3 min`, `stopped by Alex · 3 min`. */
	export function backgroundStateText(row: BackgroundRow, now: number): string {
		const took = backgroundDuration(row, now);
		if (row.state === "running") return `running ${took}`;
		if (row.state === "stopped") return `stopped${row.stoppedBy ? ` by ${row.stoppedBy}` : ""} · ${took}`;
		return `ended after ${took}`;
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import StatusDot from "../StatusDot.svelte";

	interface Props {
		processes: BackgroundRow[];
		/** The current time, ticking while any runs: durations count up from it. */
		now: number;
		/** Ids asked to stop whose state has not changed yet. */
		stopping?: string[];
		/** Header text: `In background (2)`. */
		title?: string;
		/** A line under the rows: what happens once they end. */
		note?: string;
		/** Absent: no Stop buttons (someone who can only read). */
		onstop?: (id: string) => void;
	}

	let { processes, now, stopping = [], title, note, onstop }: Props = $props();
</script>

<section class="flex flex-col gap-[3px]" aria-label={title ?? "Background work"} data-background-list>
	{#if title}
		<h3 class="m-0 px-[6px] font-mono text-[10.5px] font-medium tracking-[0.04em] text-fg-4 uppercase">{title}</h3>
	{/if}
	<ul class="m-0 flex list-none flex-col gap-[2px] p-0">
		{#each processes as row (row.id)}
			{@const halting = stopping.includes(row.id)}
			<li class="flex min-w-0 items-center gap-[6px] rounded-[7px] pr-[4px] transition-colors duration-100 hover:bg-white/4" data-background-process={row.id} data-background-state={row.state}>
				<span class="flex min-w-0 flex-1 items-start gap-[8px] px-[6px] py-[5px]">
					<span class="flex h-[17px] w-[10px] flex-none items-center justify-center">
						{#if row.state === "running"}<Spinner size={10} />{:else}<StatusDot tone={row.state === "stopped" ? "muted" : "green"} size={7} />{/if}
					</span>
					<span class="flex min-w-0 flex-1 flex-col gap-[1px]">
						<span class="min-w-0 truncate font-mono text-[11.5px] leading-[17px] text-fg-2" title={row.command} data-background-command>{row.command}</span>
						<span class={cx("font-mono text-[10.5px] tabular-nums", row.state === "running" ? "text-accent-text" : "text-fg-5")} data-background-duration>{halting ? "stopping…" : backgroundStateText(row, now)}</span>
					</span>
				</span>
				{#if onstop && row.state === "running"}
					<button
						type="button"
						class="flex flex-none cursor-pointer items-center gap-[4px] rounded-[5px] border border-line-soft bg-transparent px-[6px] py-[2px] font-mono text-[10.5px] text-fg-3 transition-colors duration-100 hover:border-line-2 hover:text-fg disabled:cursor-default disabled:opacity-60"
						disabled={halting}
						title="Stop this process only; the others go on"
						aria-label="Stop {row.command}"
						data-background-stop
						onclick={() => onstop(row.id)}><Icon name="stop" size={9} />Stop</button
					>
				{/if}
			</li>
		{/each}
	</ul>
	{#if note}
		<p class="m-0 px-[6px] text-[11px] leading-[1.45] text-fg-5" data-background-note>{note}</p>
	{/if}
</section>
