<script lang="ts">
	import type { Snippet } from "svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		name: string;
		/** "Refreshes hourly", "3 cards". */
		detail?: string;
		loading?: boolean;
		missing?: boolean;
		/** The board's first card (an `InsightCard`), or nothing when it has none. */
		children?: Snippet;
	}

	let { name, detail, loading = false, missing = false, children }: Props = $props();
</script>

<div class="flex h-full min-w-0 flex-col gap-2 overflow-hidden rounded-panel border border-line bg-surface p-3" data-insight-block data-missing={missing ? "" : undefined}>
	<div class="flex min-w-0 items-center gap-2">
		<Tag>Insight</Tag>
		<span class="min-w-0 flex-1 truncate text-small text-fg-muted">{missing ? "" : (detail ?? "")}</span>
		{#if missing}<Status label="Missing" tone="warn" />{/if}
	</div>
	<span class="min-w-0 truncate text-body font-semibold text-fg" title={name}>{name}</span>
	{#if missing}
		<p class="m-0 text-small text-fg-muted">This insight board was deleted or is not in this workspace.</p>
	{:else if loading}
		<p class="m-0 text-small text-fg-muted">Loading…</p>
	{:else if children}
		<div class="min-h-0 min-w-0 flex-1">{@render children()}</div>
	{:else}
		<p class="m-0 text-small text-fg-muted">No cards yet. Open the board and ask it a question.</p>
	{/if}
</div>
