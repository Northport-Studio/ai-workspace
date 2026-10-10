<script lang="ts">
	import Status, { type StatusTone } from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import HistoryBars, { type HistoryBar } from "../monitors/HistoryBars.svelte";

	interface Props {
		name: string;
		status?: { label: string; tone: StatusTone } | null;
		/** "Every day Europe/Berlin, grace 15 min". */
		schedule?: string;
		/** "Last ping 2 h ago, took 4 min 12 s". */
		lastPing?: string;
		history?: HistoryBar[];
		/** "14 runs: 13 on time, 1 late". */
		summary?: string;
		loading?: boolean;
		missing?: boolean;
	}

	let { name, status, schedule, lastPing, history = [], summary, loading = false, missing = false }: Props = $props();
</script>

<div class="flex h-full min-w-0 flex-col gap-2 overflow-hidden rounded-panel border border-line bg-surface p-3" data-cron-block data-missing={missing ? "" : undefined}>
	<div class="flex min-w-0 items-center gap-2">
		<Tag>Cron monitor</Tag>
		<span class="flex-1"></span>
		{#if missing}<Status label="Missing" tone="warn" />{:else if status}<Status label={status.label} tone={status.tone} />{/if}
	</div>
	<span class="min-w-0 truncate text-body font-semibold text-fg" title={name}>{name}</span>
	{#if missing}
		<p class="m-0 text-small text-fg-muted">This cron monitor was deleted or is not in this workspace.</p>
	{:else if loading}
		<p class="m-0 text-small text-fg-muted">Loading…</p>
	{:else}
		{#if schedule}<span class="text-small text-fg-muted">{schedule}</span>{/if}
		<span class="text-small text-fg">{lastPing || "No ping yet"}</span>
		{#if history.length}<HistoryBars bars={history} label="Recent executions" height={18} />{/if}
		{#if summary}<span class="text-small text-fg-muted">{summary}</span>{/if}
	{/if}
</div>
