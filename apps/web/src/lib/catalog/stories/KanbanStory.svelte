<script lang="ts">
	// F24: a board with demo cards. Moves and collapse are kept here, as the host would save them.
	import { Kanban, moveCard, type KanbanCard, type KanbanColumn } from "@yard/shared/ui";

	interface Props {
		wip?: boolean;
		collapsed?: boolean;
	}

	let { wip = true, collapsed = false }: Props = $props();

	interface Card extends KanbanCard {
		title: string;
		tag: string;
	}

	let cards = $state<Card[]>([
		{ id: "c1", column: "todo", title: "Bulk select in lists", tag: "YRD-112" },
		{ id: "c2", column: "todo", title: "Empty state for search", tag: "YRD-118" },
		{ id: "c3", column: "todo", title: "Dark sheet in the catalog", tag: "YRD-121" },
		{ id: "c4", column: "doing", title: "Resize keyboard", tag: "YRD-104" },
		{ id: "c5", column: "doing", title: "Palette scopes", tag: "YRD-109" },
		{ id: "c6", column: "review", title: "Date picker presets", tag: "YRD-097" },
		{ id: "c7", column: "done", title: "Menu bar", tag: "YRD-090" },
	]); // ui-state: catalog demo
	let folded = $state<Record<string, boolean>>({}); // ui-state: catalog demo
	let opened = $state(""); // ui-state: catalog demo

	const columns = $derived<KanbanColumn[]>([
		{ id: "todo", title: "To do" },
		{ id: "doing", title: "In progress", wip: wip ? 2 : undefined },
		{ id: "review", title: "Review", wip: wip ? 3 : undefined },
		{ id: "done", title: "Done", count: 24, collapsed: folded.done ?? collapsed },
	]);
</script>

<div class="flex w-[920px] flex-col gap-2">
	<Kanban
		{columns}
		{cards}
		selected={opened}
		label="Sprint board"
		onMove={(id, column, index) => (cards = moveCard(cards, id, column, index))}
		onCollapse={(id, c) => (folded = { ...folded, [id]: c })}
		onOpen={(id) => (opened = id)}
	>
		{#snippet card(c)}
			<span class="text-(length:--text-sm)/(--lh)">{c.title}</span>
			<span class="font-mono text-(length:--text-xs)/(--lh) text-(--text-3)">{c.tag}</span>
		{/snippet}
	</Kanban>
	<span class="text-(length:--text-sm)/(--lh) text-(--text-3)">Space lifts a card, arrows move it, Space drops it, Escape puts it back.</span>
</div>
