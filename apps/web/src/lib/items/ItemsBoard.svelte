<script lang="ts">
	/*
	 * The Items board (step W8, round 3 issues-board): the agents strip (who is busy; a status line, not a drop target),
	 * then Planned, Agents working (queued work under "Queued"), Needs you and Done. A card shows its agent or
	 * person, a run line with its time and progress, and the action it waits on (Answer, Approve, Review…, which open
	 * the item); a Planned card offers Start work (`cardStart`). A drop moves the item by hand: the column's pill says so
	 * while dragging, the toast offers Undo. ⇧←/⇧→ move the focused card. Each column's ⋯ folds it or sets a limit;
	 * Planned has + Add item. A phone shows one column at a time, picked above it.
	 */
	import type { ItemSummary } from "@yard/shared/contract";
	import { AgentMark, Avatar, Badge, Button, EmptyState, Icon, IconButton, Kanban, Menu, MenuDivider, MenuItem, Segmented, Skeleton, type KanbanColumn } from "@yard/shared/ui";
	import type { Snippet } from "svelte";
	import { BOARD_COLUMNS, type BoardCard, type BoardColumnId, type BoardState } from "./board.svelte.ts";
	import { PRIORITY_MARKS, runLabel } from "./format.ts";
	import { contextMenuAt, type MenuPoint } from "@yard/shared/ui/controls/context-menu.ts";
	import { itemMenu, type ItemMenuAct } from "./item-menu.ts";
	import ItemMarks from "./ItemMarks.svelte";
	import ItemMenu from "./ItemMenu.svelte";

	interface Props {
		board: BoardState;
		phone?: boolean;
		canCreate: boolean;
		onopen: (key: string) => void;
		/** Start work on a Planned card (the route's StartWork split). */
		cardStart?: Snippet<[ItemSummary]>;
		/** Chosen in a card's right-click menu. */
		onmenu?: (item: ItemSummary, act: ItemMenuAct) => void;
	}

	let { board, phone = false, canCreate, onopen, cardStart, onmenu }: Props = $props();

	let cardMenu = $state<{ item: ItemSummary; anchor: HTMLElement; point?: MenuPoint } | null>(null); // ui-state: the card whose right-click menu is open

	function openCardMenu(event: MouseEvent) {
		const anchor = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-card]");
		const item = anchor && onmenu ? board.all.find((c) => c.id === anchor.dataset.card)?.item : null;
		const at = anchor && item ? contextMenuAt(event) : null;
		if (anchor && item && at) cardMenu = { item, anchor, point: at.point };
	}

	const list = $derived(board.list);
	let menu = $state<{ column: BoardColumnId; anchor: HTMLElement } | null>(null); // ui-state: the column whose ⋯ menu is open
	let draft = $state(""); // ui-state: the + Add item text, until it is made
	let addInput = $state<HTMLInputElement>(); // ui-state: the add field, focused by Planned's +

	const columns = $derived(phone ? board.columns.filter((c) => c.id === board.phoneColumn).map((c) => ({ ...c, collapsed: false })) : board.columns);
	const cards = $derived(phone ? board.cards.filter((c) => c.column === board.phoneColumn) : board.cards);
	const titleOf = (id: string) => BOARD_COLUMNS.find((c) => c.id === id)?.title ?? id;

	function keyOf(cardId: string) {
		return board.all.find((c) => c.id === cardId)?.key ?? null;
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

	/** A button inside a card: its own click, not the card's open or drag. */
	const own = (event: Event) => event.stopPropagation();
</script>

{#snippet itemCard(c: BoardCard)}
	{@const priority = PRIORITY_MARKS[c.item.priority]}
	{@const run = runLabel(c.item.run)}
	<div class="p-kcard-top" data-card-id={c.id} data-board-card={c.column} data-queued={c.queued || undefined}>
		{#if c.agent}<AgentMark {...c.agent} size="sm" title={c.agentLabel ?? c.agent.title} />{/if}
		<span class="p-mono">{c.key}</span>
		{#if priority.icon}<span class="prio" title={priority.label}><Icon name={priority.icon} size={14} label={priority.label} /></span>{/if}
		{#if c.step?.time && (c.queued || c.column === "review" || c.column === "shipped")}<span class="wk-time p-ml-auto">{c.step.time}</span>{/if}
		{#if c.person && !c.agent}<span class="p-ml-auto person" title={c.person}><Avatar name={c.person} size={20} /></span>{/if}
	</div>
	<div class="p-kcard-title" class:p-c2={c.column === "shipped"}>{c.title}</div>
	<!-- The list row's marks: what its merge waits on, its labels, and its latest run. -->
	{#if c.item.blockedBy?.length || c.item.labels?.length || run}
		<div class="marks" data-board-card-marks>
			<ItemMarks item={c.item} />
			{#if run}<span class="p-c3 p-sm p-ell" data-board-card-run>{run}</span>{/if}
		</div>
	{/if}
	{#if c.column === "planned"}
		{#if cardStart || c.step}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div class="wk-cstep p-c3" onclick={own} onkeydown={own} ondragstart={own} draggable="false">
				{#if cardStart}{@render cardStart(c.item)}{/if}
				{#if c.step?.time}<span class="wk-time">{c.step.time}</span>{/if}
			</div>
		{/if}
	{:else if c.step && !c.queued}
		<div class="wk-cstep" class:p-c3={c.step.quiet}>
			{#if c.step.icon}<Icon name={c.step.icon} size={13} class="p-i" />{/if}
			<span class="p-ell">{c.step.text}</span>
			{#if c.column === "working" && c.step.time}<span class="wk-time">{c.step.time}</span>{/if}
			{#if c.step.action}
				<button type="button" class="p-btn sm wk-cbtn" class:primary={c.step.action.primary} onclick={(e) => (own(e), onopen(c.key))} onkeydown={own} data-board-action={c.step.action.label}>{c.step.action.label}</button>
			{/if}
		</div>
		{#if c.progress != null}
			<div class="p-progress wk-cbar" class:indeterminate={c.progress < 0} role="progressbar" aria-label="{c.key} progress" aria-valuenow={c.progress < 0 ? undefined : c.progress}>
				<span style:--v="{Math.max(c.progress, 0)}%"></span>
			</div>
		{/if}
	{/if}
{/snippet}

{#snippet queuedHead(c: BoardCard)}
	{#if c.firstQueued}<div class="wk-colsep">Queued</div>{/if}
{/snippet}

{#snippet more(col: KanbanColumn)}
	{@const n = board.hidden(col.id)}
	{#if n > 0 && (col.id === "planned" || col.id === "shipped")}
		<Button variant="ghost" size="sm" icon="chevron-down" class="more" onclick={() => void board.showMore(col.id)} data-board-more={col.id}>Show {n} more</Button>
	{/if}
{/snippet}

{#snippet actions(col: KanbanColumn)}
	{@const id = col.id as BoardColumnId}
	{#if board.full.has(id)}<Badge tone="warning">Over limit</Badge>{/if}
	{#if id === "planned" && canCreate}
		<IconButton label="Add item" variant="bare" size={22} onclick={() => addInput?.focus()} data-board-add-button>
			<Icon name="plus" class="p-i" />
		</IconButton>
	{/if}
	<IconButton label={`${col.title} column`} variant="bare" size={22} haspopup="menu" expanded={menu?.column === id} onclick={(e) => (menu = { column: id, anchor: e.currentTarget as HTMLElement })} data-board-column-menu={id}>
		<Icon name="ellipsis" class="p-i" />
	</IconButton>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="board" class:phone onkeydown={keydown} oncontextmenu={openCardMenu} onfocusin={(e) => {
	const card = (e.target as HTMLElement | null)?.querySelector<HTMLElement>("[data-card-id]");
	if (card) board.focused = card.dataset.cardId ?? null;
}} data-items-board>
	<div class="wk-agentstrip strip" data-board-agents>
		{#if board.agents.length}
			<span class="p-label">Agents</span>
			{#each board.agents as a (a.provider)}
				<div class="wk-agent" data-board-agent={a.provider}>
					<AgentMark {...a.mark} size="sm" title={a.name} />
					<span class="wk-agent-text"><b>{a.name}</b><small>{a.text}</small></span>
				</div>
			{/each}
		{/if}
	</div>
	{#if phone}
		<Segmented
			items={board.columns.map((c) => ({ value: c.id, label: `${c.title} ${c.count ?? 0}` }))}
			value={board.phoneColumn}
			onchange={(v) => board.pickPhoneColumn(v as BoardColumnId)}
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
		<div class="skeleton" aria-busy="true">{#each { length: 4 } as _, i (i)}<Skeleton height={160} />{/each}</div>
	{:else}
		<Kanban
			{columns}
			{cards}
			label="Items board"
			card={itemCard}
			before={queuedHead}
			columnFoot={more}
			columnActions={actions}
			selected={list.open ? (board.all.find((c) => c.key === list.open)?.id ?? undefined) : undefined}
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
				<input bind:this={addInput} bind:value={draft} class="p-input" placeholder="Add item to Planned" aria-label="Add item to Planned" data-board-add />
			</form>
		{/if}
	{/if}
</div>

{#if cardMenu && onmenu}
	{@const at = cardMenu}
	<ItemMenu label={`${at.item.key} actions`} items={itemMenu(at.item, { split: !phone, start: !!cardStart })} anchor={at.anchor} point={at.point} onpick={(act) => onmenu(at.item, act)} onclose={() => (cardMenu = null)} />
{/if}

{#if menu}
	{@const column = menu.column}
	{@const collapsed = board.prefs.collapsed.includes(column)}
	<Menu anchor={menu.anchor} label={`${titleOf(column)} column`} onclose={() => (menu = null)}>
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
	.board {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--s2);
		min-height: 0;
		padding: var(--s2);
		overflow: auto;
	}
	/* The strip scrolls sideways when the agents outgrow the width (tablet, phone). */
	.strip {
		padding: 0;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.strip :global(.wk-agent) {
		flex: none;
	}
	.board :global(.p-col-body) {
		overflow-y: auto;
	}
	.marks {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s1);
		min-width: 0;
	}
	.marks :global(.wk-blocked) {
		margin-left: 0;
	}
	.board :global(.wk-colsep) {
		flex: none;
	}
	/* Start work fits its card: the label truncates and the account is left to the picker. */
	.board :global(.wk-cstep) {
		min-width: 0;
	}
	.board :global(.wk-cstep .p-startwork) {
		min-width: 0;
		max-width: 100%;
	}
	.board :global(.wk-cstep .p-startwork > .p-btn:first-child) {
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.board :global(.wk-cstep .p-startwork .p-acct) {
		display: none;
	}
	/* A queued card sits lighter, under its sub-header (Pane's .wk-queued, on the Kanban's card). */
	.board :global(.p-kcard:has(> [data-queued])) {
		background: transparent;
	}
	.board :global(.more) {
		align-self: flex-start;
	}
	.skeleton {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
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
		color: var(--text-3);
	}
	.person {
		display: inline-flex;
	}
	/* Tablet: four columns scroll sideways at a readable width. */
	@media (max-width: 1024px) {
		.board :global(.p-col) {
			min-width: 232px;
		}
	}
	/* W20: one column at a time, the width of the phone, a thumb's targets (44px). */
	.board.phone :global(.p-board) {
		grid-template-columns: minmax(0, 1fr);
		padding: 0;
	}
	.board.phone :global(.p-col) {
		width: 100%;
		min-width: 0;
		max-width: none;
	}
	.board.phone :global(.p-kcard) {
		min-height: 44px;
	}
	.board.phone :global(.p-seg button),
	.board.phone :global(.p-col-head .p-ib),
	.board.phone :global(.wk-cbtn) {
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
