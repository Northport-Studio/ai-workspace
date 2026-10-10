<script lang="ts">
	import type { CronMonitor } from "@yard/shared/contract";
	import { EmptyState, HistoryBars, Status } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { barTone, cronLine, cronStatus, durationText } from "./format.ts";
	import type { WorkspaceMonitors } from "./store.svelte.ts";

	interface Props {
		store: WorkspaceMonitors;
		base: string;
	}

	let { store, base }: Props = $props();

	const bars = (m: CronMonitor) => [...m.recent].reverse().map((e) => ({ tone: e.slow && e.status === "succeeded" ? ("warn" as const) : barTone(e.status), label: `${e.status === "succeeded" ? "Completed" : e.status[0]!.toUpperCase() + e.status.slice(1)}${e.slow ? ", slow" : ""}, ${durationText(e.durationMs)}` }));
	const until = (iso: string | null) => {
		if (!iso) return "None";
		const ms = Date.parse(iso) - Date.now();
		if (ms <= 0) return relativeTime(iso) || "now";
		return ms < 3_600_000 ? `in ${Math.max(1, Math.round(ms / 60_000))} min` : ms < 86_400_000 ? `in ${Math.round(ms / 3_600_000)} h` : new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
	};
</script>

<div class="flex flex-col gap-4" data-monitors-cron>
	{#if !store.loaded.has("cron")}
		<p class="m-0 text-body text-fg-muted">Loading cron monitors…</p>
	{:else if store.errors.cron}
		<p class="m-0 text-body text-danger-text" role="alert">The cron monitors could not be read: {store.errors.cron}</p>
	{:else if store.cron.length === 0}
		<EmptyState title="No cron monitors yet" size="page">
			A cron monitor waits for a job to call its ping URL on schedule. When a ping is late, the job reports a failure or it runs far longer than usual, you get an alert.
		</EmptyState>
	{:else}
		<ul class="m-0 flex list-none flex-col p-0">
			{#each store.cron as monitor (monitor.id)}
				{@const status = cronStatus(monitor.active ? monitor.status : "paused")}
				<li class="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-line py-3" data-cron-row={monitor.id}>
					<a href="{base}/monitors/cron/{monitor.id}" class="flex min-w-[220px] flex-1 flex-col gap-0.5 no-underline">
						<span class="truncate text-body font-medium text-fg">{monitor.name}</span>
						<span class="truncate text-small text-fg-muted">{cronLine(monitor)}</span>
					</a>
					<Status label={status.label} tone={status.tone} />
					<span class="w-40 text-small text-fg max-sm:w-auto">{monitor.lastPingAt ? `Last ping ${relativeTime(monitor.lastPingAt)}` : "No ping yet"}</span>
					<span class="w-40 text-small text-fg-muted max-sm:hidden">Next {until(monitor.nextExpectedAt)}</span>
					<span class="max-sm:hidden"><HistoryBars bars={bars(monitor)} label="Recent executions of {monitor.name}" slots={14} height={18} /></span>
				</li>
			{/each}
		</ul>
	{/if}
</div>
