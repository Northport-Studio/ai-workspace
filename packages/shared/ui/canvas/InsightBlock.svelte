<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		name: string;
		/** "Refreshes hourly", "3 cards". */
		detail?: string;
		loading?: boolean;
		missing?: boolean;
		/** The insight board became stats on a canvas of its own: that canvas's name. The block then only says so and leads there. */
		moved?: string;
		/** "Open tab", when it moved and the person may open that tab. */
		onopen?: () => void;
		/** The board's first card (an `InsightCard`), or nothing when it has none. */
		children?: Snippet;
	}

	let { name, detail, loading = false, missing = false, moved, onopen, children }: Props = $props();
</script>

<div class="flex h-full min-w-0 flex-col gap-2 overflow-hidden rounded-(--r-3) border border-line bg-(--panel) p-3" data-insight-block data-missing={missing ? "" : undefined} data-moved={moved !== undefined && !missing ? "" : undefined}>
	<div class="flex min-w-0 items-center gap-2">
		<Tag>Insight</Tag>
		<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{missing || moved !== undefined ? "" : (detail ?? "")}</span>
		{#if missing}<Status label="Missing" tone="warn" />{/if}
	</div>
	<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold text-fg" title={name}>{name}</span>
	{#if missing}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">This insight board was deleted or is not in this workspace.</p>
	{:else if loading}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Loading…</p>
	{:else if moved !== undefined}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">This insight board moved to a canvas. Its cards are stats on the canvas {moved || "of the same name"} now, with their queries and results.</p>
		{#if onopen}<div><Button variant="secondary" size="sm" onclick={() => onopen()}>Open tab</Button></div>{/if}
	{:else if children}
		<div class="min-h-0 min-w-0 flex-1">{@render children()}</div>
	{:else}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No cards yet. Open the canvas and ask it a question.</p>
	{/if}
</div>
