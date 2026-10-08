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

	/** What a row says about itself: `Running 12 min`, `Ended after 3 min`, `Stopped by Alex after 3 min`. */
	export function backgroundStateText(row: BackgroundRow, now: number): string {
		const took = backgroundDuration(row, now);
		if (row.state === "running") return `Running ${took}`;
		if (row.state === "stopped") return `Stopped${row.stoppedBy ? ` by ${row.stoppedBy}` : ""} after ${took}`;
		return `Ended after ${took}`;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";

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

<section class="flex flex-col gap-1" aria-label={title ?? "Background work"} data-background-list>
	{#if title}
		<h3 class="m-0 px-1.5 text-small font-medium text-fg-muted">{title}</h3>
	{/if}
	<ul class="m-0 flex list-none flex-col gap-0.5 p-0">
		{#each processes as row (row.id)}
			{@const halting = stopping.includes(row.id)}
			<li class="flex min-w-0 items-center gap-1.5 rounded-control pr-1 transition-colors duration-150 hover:bg-surface-hover" data-background-process={row.id} data-background-state={row.state}>
				<span class="flex min-w-0 flex-1 items-start gap-2 px-1.5 py-1.5">
					<span class="flex h-6 flex-none items-center">
						<Status variant="icon" tone={row.state === "running" ? "info" : row.state === "stopped" ? "neutral" : "ok"} label={row.state === "running" ? "Running" : row.state === "stopped" ? "Stopped" : "Ended"} />
					</span>
					<span class="flex min-w-0 flex-1 flex-col gap-0.5">
						<span class="min-w-0 truncate font-mono text-small text-fg" title={row.command} data-background-command>{row.command}</span>
						<span class="text-small tabular-nums text-fg-muted" data-background-duration>{halting ? "Stopping…" : backgroundStateText(row, now)}</span>
					</span>
				</span>
				{#if onstop && row.state === "running"}
					<button
						type="button"
						class="flex h-7 flex-none cursor-pointer items-center gap-1 rounded-control border border-line-strong bg-transparent px-2 text-small text-fg transition-colors duration-150 hover:bg-surface-hover disabled:cursor-default disabled:opacity-60"
						disabled={halting}
						title="Stop this process only; the others go on"
						aria-label="Stop {row.command}"
						data-background-stop
						onclick={() => onstop(row.id)}><Icon name="stop" size={14} />Stop</button
					>
				{/if}
			</li>
		{/each}
	</ul>
	{#if note}
		<p class="m-0 px-1.5 text-small text-fg-muted" data-background-note>{note}</p>
	{/if}
</section>
