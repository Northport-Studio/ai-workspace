<script lang="ts" module>
	export { BOARD_CARD_TYPE } from "./board-card-type.ts";
</script>

<script lang="ts">
	/*
	 * A column of a board: its name, a note or a count, and its cards. A card dragged here says where it lands; what that
	 * means is the caller's (the same as the card's buttons). The only state is whether a drag is over it.
	 */
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import { BOARD_CARD_TYPE } from "./board-card-type.ts";

	interface Props {
		id: string;
		title: string;
		/** At the right of the name: "4 of 8, then work pauses". */
		note?: string;
		count?: number;
		/** The column that asks something of you. */
		accent?: boolean;
		/** Said when it has no cards. */
		empty?: string;
		/** Cards can be dropped here. */
		droppable?: boolean;
		ondropcard?: (cardId: string, index: number) => void;
		class?: string;
		children?: Snippet;
	}

	let { id, title, note, count, accent = false, empty, droppable = true, ondropcard, class: klass = "", children }: Props = $props();

	let depth = $state(0);
	let list = $state<HTMLElement | null>(null);
	const carries = (event: DragEvent) => droppable && !!event.dataTransfer?.types.includes(BOARD_CARD_TYPE);

	/** How many cards are above the pointer. */
	function indexAt(event: DragEvent): number {
		const cards = [...(list?.querySelectorAll<HTMLElement>("[data-board-card]") ?? [])];
		const below = cards.findIndex((card) => {
			const box = card.getBoundingClientRect();
			return event.clientY < box.top + box.height / 2;
		});
		return below === -1 ? cards.length : below;
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<section
	class={cx("flex min-h-0 min-w-0 flex-col gap-2 rounded-panel border p-2.5 max-md:flex-none", accent ? "border-accent bg-accent-subtle" : "border-transparent bg-bg-subtle", depth > 0 && "outline-2 outline-focus", klass)}
	aria-label={title}
	data-board-column={id}
	data-board-drop-over={depth > 0 ? "" : undefined}
	ondragenter={(event) => {
		if (!carries(event)) return;
		event.preventDefault();
		depth += 1;
	}}
	ondragover={(event) => {
		if (!carries(event)) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
	}}
	ondragleave={(event) => {
		if (carries(event)) depth = Math.max(0, depth - 1);
	}}
	ondrop={(event) => {
		if (!carries(event)) return;
		event.preventDefault();
		depth = 0;
		const card = event.dataTransfer?.getData(BOARD_CARD_TYPE);
		if (card) ondropcard?.(card, indexAt(event));
	}}
>
	<header class="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 px-1">
		<h3 class="m-0 text-body font-semibold text-fg">{title}</h3>
		{#if note}<span class="text-small text-fg-muted" data-board-column-note>{note}</span>{:else if count !== undefined}<span class="text-small text-fg-muted" data-board-column-count>{count}</span>{/if}
	</header>
	<div bind:this={list} class="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto" data-scroll>
		{@render children?.()}
		{#if empty}<p class="m-0 px-1 py-2 text-small text-fg-muted" data-board-column-empty>{empty}</p>{/if}
	</div>
</section>
