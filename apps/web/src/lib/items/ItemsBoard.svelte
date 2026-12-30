<script lang="ts">
	/*
	 * The Items board (step W8): a column per status, a card per item. A drop moves the item by hand (the toast says no
	 * agent starts, with Undo); ⇧←/⇧→ move the focused card. Each column's ⋯ folds it or sets a work-in-progress
	 * limit; Planned has + Add item. A phone shows one column at a time, picked above it.
	 */
	import type { ItemStatus } from "@yard/shared/contract";
	import { Badge, Button, EmptyState, Icon, IconButton, Kanban, Menu, MenuDivider, MenuItem, Segmented, Skeleton, type KanbanColumn } from "@yard/shared/ui";
	import ItemStatusIcon from "./ItemStatusIcon.svelte";
	import type { BoardCard, BoardState } from "./board.svelte.ts";
	import { agentBadge, PRIORITY_MARKS, STATUS_MARKS, STATUS_ORDER } from "./format.ts";

	interface Props {
		board: BoardState;
		phone?: boolean;
		canCreate: boolean;
		onopen: (key: string) => void;
	}

	let { board, phone = false, canCreate, onopen }: Props = $props();

	const list = $derived(board.list);
	let menu = $state<{ column: ItemStatus; anchor: HTMLElement } | null>(null); // ui-state: the column whose ⋯ menu is open
	let draft = $state(""); // ui-state: the + Add item text, until it is made

	const columns = $derived(phone ? board.columns.filter((c) => c.id === board.phoneColumn).map((c) => ({ ...c, collapsed: false })) : board.columns);
	const cards = $derived(phone ? board.cards.filter((c) => c.column === board.phoneColumn) : board.cards);

	function keyOf(cardId: string) {
		return board.cards.find((c) => c.id === cardId)?.key ?? null;
	}

	const LIMITS = [3, 5, 8] as const;

	async function add(event: SubmitEvent) {
		event.preventDefault();
		if (await list.create(draft, "planned")) draft = "";
	}

	function keydown(event: KeyboardEvent) {
		const card = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-card-id]");
		if (card) board.focused = card.dataset.cardId ?? null;
		if (board.keydown(event)) event.preventDefault();
	}
</script>

{#snippet itemCard(c: BoardCard)}
	{@const agent = agentBadge(c.item.agentState)}
	{@const priority = PRIORITY_MARKS[c.item.priority]}
	<div class="p-kcard-top" data-card-id={c.id}>
		<ItemStatusIcon status={c.item.status} size={14} />
		<span class="p-mono">{c.key}</span>
		{#if priority.icon}<span class="prio" title={priority.label}><Icon name={priority.icon} size={14} label={priority.label} /></span>{/if}
	</div>
	<div class="p-kcard-title">{c.title}</div>
	{#if agent}
		<div class="p-kcard-meta"><Badge tone={agent.tone} icon={agent.pulse ? "loader-circle" : "bot"}>{agent.label}</Badge></div>
	{/if}
{/snippet}

{#snippet actions(col: KanbanColumn)}
	{@const id = col.id as ItemStatus}
	<span class="grow"></span>
	{#if board.full.has(id)}<Badge tone="warning">Over limit</Badge>{/if}
	<IconButton label={`${col.title} column`} variant="bare" size={22} haspopup="menu" expanded={menu?.column === id} onclick={(e) => (menu = { column: id, anchor: e.currentTarget as HTMLElement })} data-board-column-menu={id}>
		<Icon name="ellipsis" class="p-i" />
	</IconButton>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="board" class:phone onkeydown={keydown} onfocusin={(e) => {
	const card = (e.target as HTMLElement | null)?.querySelector<HTMLElement>("[data-card-id]");
	if (card) board.focused = card.dataset.cardId ?? null;
}} data-items-board>
	{#if phone}
		<Segmented
			items={STATUS_ORDER.map((id) => ({ value: id, label: `${STATUS_MARKS[id].label} ${list.counts[id] ?? 0}` }))}
			value={board.phoneColumn}
			onchange={(v) => board.pickPhoneColumn(v as ItemStatus)}
			size="sm"
			label="Column"
		/>
	{/if}
	{#if list.error && !list.items.length}
		<EmptyState title="The items could not be read" icon="triangle-alert" size="page">
			{list.error}
			{#snippet action()}<Button onclick={() => void list.load()}>Try again</Button>{/snippet}
		</EmptyState>
	{:else if !list.loaded}
		<div class="skeleton" aria-busy="true">{#each { length: 5 } as _, i (i)}<Skeleton height={160} />{/each}</div>
	{:else}
		<Kanban
			{columns}
			{cards}
			label="Items board"
			card={itemCard}
			columnActions={actions}
			selected={list.open ? (board.cards.find((c) => c.key === list.open)?.id ?? undefined) : undefined}
			onMove={(cardId, column) => void board.drop(cardId, column)}
			onCollapse={(column, collapsed) => board.collapse(column, collapsed)}
			onOpen={(cardId) => {
				const key = keyOf(cardId);
				if (key) onopen(key);
			}}
		/>
		{#if canCreate && (!phone || board.phoneColumn === "planned")}
			<form class="add" onsubmit={add}>
				<Icon name="plus" class="p-i" />
				<input bind:value={draft} class="p-input" placeholder="Add item to Planned" aria-label="Add item to Planned" data-board-add />
			</form>
		{/if}
	{/if}
</div>

{#if menu}
	{@const column = menu.column}
	{@const collapsed = board.prefs.collapsed.includes(column)}
	<Menu anchor={menu.anchor} label={`${STATUS_MARKS[column].label} column`} onclose={() => (menu = null)}>
		<MenuItem icon={collapsed ? "chevron-right" : "chevron-left"} onselect={() => { board.collapse(column, !collapsed); menu = null; }}>{collapsed ? "Show column" : "Fold column"}</MenuItem>
		<MenuDivider />
		{#each LIMITS as n (n)}
			<MenuItem checked={board.prefs.limits[column] === n} onselect={() => { board.setLimit(column, n); menu = null; }}>Limit to {n} items</MenuItem>
		{/each}
		<MenuItem checked={!board.prefs.limits[column]} onselect={() => { board.setLimit(column, null); menu = null; }}>No limit</MenuItem>
	</Menu>
{/if}

<style>
	/* With Fold first in the head, Pane's "first button goes right" would push the title right: the actions do. */
	.board :global(.p-col-head .p-ib:first-of-type) {
		margin-left: 0;
	}
	.grow {
		flex: 1;
	}
	.board {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--s2);
		min-height: 0;
		padding: var(--s2);
		overflow: auto;
	}
	.skeleton {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: var(--s2);
	}
	.add {
		display: flex;
		align-items: center;
		gap: var(--s1);
		max-width: 320px;
		color: var(--text-3);
	}
	.add input {
		flex: 1;
	}
	.prio {
		display: inline-flex;
		margin-left: auto;
		color: var(--text-3);
	}
	/* W20: one column at a time, the width of the phone, a thumb's targets (44px). */
	.board.phone :global(.p-board) {
		grid-template-columns: minmax(0, 1fr);
	}
	.board.phone :global(.p-col) {
		width: 100%;
		max-width: none;
	}
	.board.phone :global(.p-kcard) {
		min-height: 44px;
	}
	.board.phone :global(.p-seg button),
	.board.phone :global(.p-col-head .p-ib) {
		min-height: 44px;
	}
	.board.phone :global(.p-col-head .p-ib) {
		min-width: 44px;
	}
	.board.phone :global(.p-seg) {
		overflow-x: auto;
		scrollbar-width: none;
	}
	.board.phone .skeleton {
		grid-template-columns: minmax(0, 1fr);
	}
	.board.phone .add {
		max-width: none;
	}
	.board.phone .add input {
		min-height: 44px;
	}
</style>
