<script lang="ts">
	import { Banner, Button, Spinner, Status, EmptyState } from "@yard/shared/ui";
	import type { RunnerQueue, RunnerQueueEntry } from "./load.svelte.ts";

	interface Props {
		queue: RunnerQueue | null;
		loading?: boolean;
		error?: string | null;
		/** Offered to whoever may queue failed turns again; left out, the list is read only. */
		onretryall?: () => void;
		retrying?: boolean;
		onrefresh: () => void;
		/** False: Refresh and Retry sit elsewhere (the runner settings put them beside the Queue heading). */
		actions?: boolean;
		/** The caller does not manage the runner: the counts cover all of it, the list only their own turns. */
		own?: boolean;
	}

	let { queue, loading = false, error = null, onretryall, retrying = false, onrefresh, actions = true, own = false }: Props = $props();

	const STATE = { running: "Running", queued: "Queued", held: "Out of AI usage", failed: "Failed" } as const;
	const TONE = { running: "info", queued: "neutral", held: "warn", failed: "danger" } as const;
	/** Every turn on the runner (or the workspace) in that state, also the ones the list leaves out. */
	const count = (state: RunnerQueueEntry["state"]) => queue?.counts[state] ?? 0;
	const failed = $derived(count("failed"));
	const countsText = $derived(`${count("running")} running, ${count("queued")} queued, ${count("held")} waiting for usage, ${count("failed")} failed`);

	function detail(e: RunnerQueueEntry): string {
		if (e.state === "queued") return `Position ${e.position ?? "?"}, ${e.reason === "load" ? "waits for load" : "waits for a slot"}`;
		if (e.state === "held") return "Waits for the account's usage";
		if (e.state === "failed") return e.error ?? "Ended with an error";
		return e.mode === "implement" ? "Working on the spec" : e.mode === "spec-draft" ? "Writing the spec" : "Chatting";
	}
</script>

<div class="flex flex-col gap-[8px]" data-runner-queue>
	<div class="flex flex-wrap items-center gap-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)">
		{#if queue?.host}
			<Status tone={queue.host.state === "ok" ? "ok" : queue.host.state === "pressured" ? "warn" : "danger"} label={queue.host.state === "ok" ? "Load normal" : queue.host.state === "pressured" ? "Computer busy" : "Load critical"} />
			<span class="text-(length:--text-sm)/(--lh)" data-runner-queue-counts>CPU {queue.host.cpuPercent === null ? "?" : Math.round(queue.host.cpuPercent)}%, memory {queue.host.memPercent ?? "?"}%, {countsText}</span>
		{:else if queue}
			<span>The computer does not report its load (offline, or older than 0.12.0). <span data-runner-queue-counts>{countsText}</span>.</span>
		{/if}
		{#if actions}
			<span class="flex-1"></span>
			<Button variant="ghost" size="sm" disabled={loading} onclick={onrefresh}>{loading ? "Loading…" : "Refresh"}</Button>
			{#if onretryall}
				<span data-runner-retry-all><Button variant="secondary" size="sm" loading={retrying} disabled={!failed} onclick={onretryall}>Retry all failed{failed ? ` (${failed})` : ""}</Button></span>
			{/if}
		{/if}
	</div>
	{#if error}<Banner tone="red">{error}</Banner>{/if}
	{#if !queue && loading}
		<div class="flex items-center gap-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner size={10} />Loading the queue…</div>
	{:else if queue && queue.entries.length === 0}
		<EmptyState data={{ "data-runner-queue-empty": "" }}>{own ? "Nothing of yours runs or waits here." : "Nothing runs, waits or failed."}</EmptyState>
	{:else if queue}
		<ul class="m-0 flex max-h-[280px] list-none flex-col gap-[4px] overflow-auto p-0">
			{#each queue.entries as e, i (`${e.chatId ?? e.container?.id}:${i}`)}
				<li class="flex items-center gap-[8px] rounded-(--r-2) bg-(--hover) px-[8px] py-[5px] text-(length:--text-sm)/(--lh)" data-queue-entry={e.state}>
					<Status tone={TONE[e.state]} label={STATE[e.state]} />
					<span class="min-w-0 flex-1 truncate text-fg" title={`${e.container?.title ?? "Workspace chat"}, ${e.workspace.name}`}>{e.container?.title ?? "Workspace chat"}<span class="text-(--text-2)">, {e.workspace.name}{e.owner ? `, ${e.owner.name}` : ""}</span></span>
					<span class="max-w-[45%] flex-none truncate text-(length:--text-sm)/(--lh) text-(--text-2)" title={detail(e)}>{detail(e)}</span>
				</li>
			{/each}
		</ul>
	{/if}
	{#if own && queue}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-runner-queue-own>Only your own turns are listed.</p>{/if}
</div>
