<script lang="ts">
	import { Badge, Banner, Button, Spinner } from "@yard/shared/ui";
	import type { RunnerQueue, RunnerQueueEntry } from "./load.svelte.ts";

	interface Props {
		queue: RunnerQueue | null;
		loading?: boolean;
		error?: string | null;
		/** Offered to whoever may queue failed turns again; left out, the list is read only. */
		onretryall?: () => void;
		retrying?: boolean;
		onrefresh: () => void;
	}

	let { queue, loading = false, error = null, onretryall, retrying = false, onrefresh }: Props = $props();

	const STATE = { running: "Running", queued: "Queued", held: "Out of AI usage", failed: "Failed" } as const;
	const TONE = { running: "accent", queued: "muted", held: "amber", failed: "amber" } as const;
	const count = (state: RunnerQueueEntry["state"]) => queue?.entries.filter((e) => e.state === state).length ?? 0;
	const failed = $derived(count("failed"));

	function detail(e: RunnerQueueEntry): string {
		if (e.state === "queued") return `position ${e.position ?? "?"} · ${e.reason === "load" ? "waits for load" : "waits for a slot"}`;
		if (e.state === "held") return "waits for the account's usage";
		if (e.state === "failed") return e.error ?? "ended with an error";
		return e.mode === "implement" ? "working on the spec" : e.mode === "spec-draft" ? "writing the spec" : "chatting";
	}
</script>

<div class="flex flex-col gap-[8px]" data-runner-queue>
	<div class="flex flex-wrap items-center gap-[8px] text-small text-fg-muted">
		{#if queue?.host}
			<Badge size="xs" tone={queue.host.state === "ok" ? "muted" : "amber"}>{queue.host.state === "ok" ? "Load normal" : queue.host.state === "pressured" ? "Runner busy" : "Load critical"}</Badge>
			<span class="font-mono text-small">CPU {queue.host.cpuPercent === null ? "?" : Math.round(queue.host.cpuPercent)}% · memory {queue.host.memPercent ?? "?"}% · {count("running")} running · {count("queued")} queued</span>
		{:else if queue}
			<span>The runner does not report its load (offline, or older than 0.12.0).</span>
		{/if}
		<span class="flex-1"></span>
		<Button variant="ghost" size="sm" disabled={loading} onclick={onrefresh}>{loading ? "Loading…" : "Refresh"}</Button>
		{#if onretryall}
			<span data-runner-retry-all><Button variant="secondary" size="sm" loading={retrying} disabled={!failed} onclick={onretryall}>Retry all failed{failed ? ` (${failed})` : ""}</Button></span>
		{/if}
	</div>
	{#if error}<Banner tone="red">{error}</Banner>{/if}
	{#if !queue && loading}
		<div class="flex items-center gap-[8px] text-small text-fg-muted"><Spinner size={10} />Loading the queue…</div>
	{:else if queue && queue.entries.length === 0}
		<p class="m-0 text-small text-fg-muted">Nothing runs, waits or failed.</p>
	{:else if queue}
		<ul class="m-0 flex max-h-[280px] list-none flex-col gap-[4px] overflow-auto p-0">
			{#each queue.entries as e, i (`${e.chatId ?? e.container?.id}:${i}`)}
				<li class="flex items-baseline gap-[8px] rounded-control bg-surface-hover px-[8px] py-[5px] text-small" data-queue-entry={e.state}>
					<Badge size="xs" tone={TONE[e.state]}>{STATE[e.state]}</Badge>
					<span class="min-w-0 flex-1 truncate text-fg" title={`${e.workspace.name} · ${e.container?.title ?? "Workspace chat"}`}>{e.container?.title ?? "Workspace chat"} <span class="text-fg-muted">· {e.workspace.name}{e.owner ? ` · ${e.owner.name}` : ""}</span></span>
					<span class="max-w-[45%] flex-none truncate font-mono text-small text-fg-muted" title={detail(e)}>{detail(e)}</span>
				</li>
			{/each}
		</ul>
	{/if}
</div>
