<script lang="ts">
	import Status, { type StatusTone } from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import ChangedFilesNotice from "../monitors/ChangedFilesNotice.svelte";
	import DraftFooter from "../monitors/DraftFooter.svelte";
	import HistoryBars, { type HistoryBar } from "../monitors/HistoryBars.svelte";

	interface Props {
		name: string;
		status?: { label: string; tone: StatusTone } | null;
		/** "Every day Europe/Berlin, grace 15 min". */
		schedule?: string;
		/** When its job last reported and how long it took: "Last ran Monday 08:00, 2 min". Absent: "Has not run yet". */
		lastRun?: string;
		/** A draft (not turned on): a dashed border, the word Draft, where it came from, and Ready or what it needs. It shows no last run. */
		draft?: { summary: string; missing: number; busy?: boolean } | null;
		/** Linked files that changed since it was written. */
		changed?: number;
		canEdit?: boolean;
		onturnon?: () => void;
		ondraft?: () => void;
		onreview?: () => void;
		history?: HistoryBar[];
		/** "14 runs: 13 on time, 1 late". */
		summary?: string;
		loading?: boolean;
		missing?: boolean;
	}

	let { name, status, schedule, lastRun, draft = null, changed = 0, canEdit = false, onturnon, ondraft, onreview, history = [], summary, loading = false, missing = false }: Props = $props();
</script>

<div class={["flex h-full min-w-0 flex-col gap-2 overflow-hidden rounded-(--r-3) border bg-(--panel) p-3", draft && !missing ? "border-dashed border-line-strong" : "border-line"]} data-cron-block data-missing={missing ? "" : undefined} data-draft={draft && !missing ? "" : undefined}>
	<div class="flex min-w-0 items-center gap-2">
		<Tag>Cron monitor</Tag>
		{#if draft && !missing}<span class="inline-flex h-6 flex-none items-center rounded-(--r-2) bg-(--hover) px-2 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)" data-draft-word>Draft</span>{/if}
		<span class="flex-1"></span>
		{#if missing}<Status label="Missing" tone="warn" />{:else if status && !draft}<Status label={status.label} tone={status.tone} />{/if}
	</div>
	<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold text-fg" title={name}>{name}</span>
	{#if missing}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">This cron monitor was deleted or is not in this workspace.</p>
	{:else if loading}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Loading…</p>
	{:else if draft}
		<p class="m-0 min-w-0 break-words text-(length:--text-sm)/(--lh) text-(--text-2)" data-draft-summary>{draft.summary}</p>
		<DraftFooter class="mt-auto" missing={draft.missing} {canEdit} busy={draft.busy} {onturnon} onopen={ondraft} />
	{:else}
		{#if schedule}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{schedule}</span>{/if}
		<span class="text-(length:--text-sm)/(--lh) text-fg" data-cron-last-run>{lastRun || "Has not run yet"}</span>
		<ChangedFilesNotice count={changed} variant="block" {onreview} />
		{#if history.length}<HistoryBars bars={history} label="Recent executions" height={18} />{/if}
		{#if summary}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{summary}</span>{/if}
	{/if}
</div>
