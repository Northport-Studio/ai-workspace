<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { InsightBlock, InsightCard } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"insight">;
	}

	let { canvas, block }: Props = $props();

	const store = $derived(canvas.monitors.store);
	$effect(() => store.useBoard(block.monitorId));
	const board = $derived(store.boardDetails.get(block.monitorId));
	const card = $derived([...(board?.cards ?? [])].sort((a, b) => a.position - b.position)[0]);
	const detail = $derived(board ? [board.refreshMinutes ? (board.refreshMinutes >= 1440 ? "Refreshes daily" : board.refreshMinutes >= 60 ? "Refreshes hourly" : `Every ${board.refreshMinutes} min`) : "Refreshed by hand", `${board.cards.length} ${board.cards.length === 1 ? "card" : "cards"}`].join(", ") : undefined);
</script>

<InsightBlock name={board?.name ?? (block.title || "Insight")} {detail} loading={board === undefined} missing={board === null}>
	{#snippet children()}
		{#if card}
			<InsightCard title={card.title} viz={card.viz} mapping={card.mapping} result={card.latest?.result ?? null} error={card.latest?.error} trend={card.trend} when={card.latest ? relativeTime(card.latest.takenAt) : undefined} compact />
		{:else}
			<p class="m-0 text-small text-fg-muted">No cards yet. Open the board and ask it a question.</p>
		{/if}
	{/snippet}
</InsightBlock>
