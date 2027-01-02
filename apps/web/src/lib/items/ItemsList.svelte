<script lang="ts">
	/*
	 * The Items list (step W6): rows grouped by status in the board's order, each group folding (kept per scope), J/K
	 * to walk, X to select with ⇧ for a range, ↵ for the split detail and ⇧↵ for the item's page. The selection's bar
	 * moves or deletes many at once. C opens the quick add in a group. The page makes the list's system and hands it in.
	 */
	import { tick, type Snippet } from "svelte";
	import type { ItemStatus, ItemSummary } from "@yard/shared/contract";
	import { plural } from "@yard/shared";
	import { Button, EmptyState, IconButton, Icon, SelectionBar, Skeleton } from "@yard/shared/ui";
	import { contextMenuAt, type MenuPoint } from "@yard/shared/ui/controls/context-menu.ts";
	import { itemMenu, type ItemMenuAct } from "./item-menu.ts";
	import ItemMenu from "./ItemMenu.svelte";
	import ItemRow from "./ItemRow.svelte";
	import type { ItemGroupRows, ItemsListState } from "./items.svelte.ts";
	import type { RowWork } from "./row-work.ts";
	import type { ItemTab } from "./tabs.ts";

	interface Props {
		list: ItemsListState;
		/** A project to make items in; none in the cross-project scope. */
		canCreate: boolean;
		/** Shown in the empty state: what to do when there are none yet. */
		scopeName: string;
		now?: number;
		onpage: (key: string) => void;
		onclearfilter?: () => void;
		/** The filter's field gets the focus (/). */
		onfilter?: () => void;
		/** Over the rows (W7): the "Plan it" composer. */
		head?: Snippet;
		/** Inline Start work on a row (W7). */
		rowStart?: Snippet<[ItemSummary]>;
		/** A phone's Start on a row: opens the Start work sheet for it. */
		onrowstart?: (item: ItemSummary) => void;
		/** What a row's work says (its agent, step, progress, diff, action); the page's, from the scope's boxes. */
		workOf?: (item: ItemSummary) => RowWork | null;
		/** The person an item is assigned to, by name. */
		assigneeOf?: (item: ItemSummary) => string | null;
		/** A row's action (Review, Answer, Approve): the item on that tab. */
		onaction?: (item: ItemSummary, tab: ItemTab) => void;
		/** Chosen in a row's right-click menu; what the list itself can do (select) it does. */
		onmenu?: (item: ItemSummary, act: ItemMenuAct) => void;
	}

	let { list, canCreate, scopeName, now, onpage, onclearfilter, onfilter, head, rowStart, onrowstart, workOf, assigneeOf, onaction, onmenu }: Props = $props();

	let menu = $state<{ item: ItemSummary; anchor: HTMLElement; point?: MenuPoint } | null>(null); // ui-state: the row whose right-click menu is open

	function openMenu(event: MouseEvent, item: ItemSummary) {
		const anchor = event.currentTarget as HTMLElement;
		const at = contextMenuAt(event);
		if (at) menu = { item, anchor, point: at.point };
	}

	let draft = $state(""); // ui-state: the quick add's text, until it is made
	let addInput = $state<HTMLInputElement | null>(null); // ui-state: the quick add's field, focused when it opens
	/** The groups shown whole past their first few rows ("13 more planned"). */
	let opened = $state<ReadonlySet<string>>(new Set()); // ui-state: which long groups show all their rows
	const rows = $derived(list.loaded && !list.empty && !(list.error && !list.items.length));

	/** Planned is the long tail: it shows its first few and "N more planned". */
	const PEEK = 8;
	const WEEK = 7 * 24 * 3600 * 1000;
	const NOTES: Partial<Record<ItemStatus, string>> = {
		needs_you: "waiting for a person",
		planned: "not started",
	};

	function shown(group: ItemGroupRows): ItemSummary[] {
		if (group.status !== "planned" || opened.has(group.id) || group.items.length <= PEEK) return group.items;
		return group.items.slice(0, PEEK);
	}

	/** "41 · 9 this week, 7 by agents": of the done rows read so far. */
	function doneSummary(group: ItemGroupRows): string {
		const at = now ?? Date.now();
		const week = group.items.filter((item) => at - Date.parse(item.updatedAt) < WEEK);
		const byAgents = week.filter((item) => !!item.containerId).length;
		return week.length ? `${week.length} this week${byAgents ? `, ${byAgents} by agents` : ""}` : "";
	}

	/** The group head's note: what the group asks, or what it did this week. */
	function noteOf(group: ItemGroupRows): string | undefined {
		return group.status === "done" ? doneSummary(group) : group.status ? NOTES[group.status] : undefined;
	}

	function showMore(group: ItemGroupRows) {
		opened = new Set([...opened, group.id]);
		if (group.count > group.items.length && list.nextCursor) void list.more();
	}

	function startAdd(group: ItemStatus = "planned") {
		if (!canCreate) return;
		list.adding = group;
		draft = "";
		queueMicrotask(() => addInput?.focus());
	}

	// The quick add opened from outside (⌘K New in this app): its field takes the focus.
	$effect(() => {
		if (list.adding) queueMicrotask(() => addInput?.focus());
	});

	async function add(event: SubmitEvent) {
		event.preventDefault();
		const made = await list.create(draft);
		if (made) draft = "";
	}

	function keydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		if (target?.closest("input, textarea, [contenteditable='true']")) return;
		if (list.keydown(event, { page: onpage, create: canCreate ? () => startAdd() : undefined, filter: onfilter })) {
			event.preventDefault();
			// J/K onto a planned row past the first few opens its group, so the focus never lands on a hidden row.
			const hidden = list.groups.find((group) => group.items.some((item) => item.key === list.focused) && !shown(group).some((item) => item.key === list.focused));
			if (hidden) opened = new Set([...opened, hidden.id]);
			if (list.focused) void tick().then(() => document.getElementById(`item-${list.focused}`)?.scrollIntoView({ block: "nearest" }));
		}
	}
</script>

{#if head}<div class="head" data-items-head>{@render head()}</div>{/if}
<!--
	A grid while it has rows (each row holds its own checkbox and Start work, which a listbox's options may not), the
	group heads and the quick add as rows of their own; a plain region while it is empty or loading.
-->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="items p-list" role={rows ? "grid" : "region"} aria-multiselectable={rows || undefined} aria-label="Items" tabindex="0" onkeydown={keydown} data-items-list>
	{#if list.error && !list.items.length}
		<EmptyState title="The items could not be read" icon="triangle-alert" size="page">
			{list.error}
			{#snippet action()}<Button onclick={() => void list.load()}>Try again</Button>{/snippet}
		</EmptyState>
	{:else if !list.loaded}
		<div class="skeleton" aria-busy="true">
			{#each { length: 8 } as _, i (i)}<Skeleton height={28} />{/each}
		</div>
	{:else if list.empty && !list.adding}
		<!-- With nothing yet, New item (here or in the header) swaps this for the add row below. -->
		{#if list.filtered}
			<EmptyState title="No items match" icon="search" size="page">
				Nothing in {scopeName} matches this filter.
				{#snippet action()}{#if onclearfilter}<Button onclick={onclearfilter}>Clear the filter</Button>{/if}{/snippet}
			</EmptyState>
		{:else}
			<EmptyState title="No items yet" icon="square-check" size="page">
				Items are the work in {scopeName}: what a person or an agent does next.
				{#snippet action()}{#if canCreate}<Button variant="primary" icon="plus" onclick={() => startAdd()}>New item</Button>{/if}{/snippet}
			</EmptyState>
		{/if}
	{:else}
		{#each list.groups as group (group.id)}
			<section class="group" role="rowgroup" aria-label={group.label} data-items-group={group.id}>
				<div role="row"><div role="gridcell"><div class="p-group-head" role="presentation" data-items-group-head={group.id}>
					<span class="gh-label">{group.label}</span><span class="p-c3">{group.count}</span>
					{#if noteOf(group)}<span class="gh-note p-c3" data-items-group-note>{group.status === "done" ? "· " : ""}{noteOf(group)}</span>{/if}
					<span class="gh-end">
						{#if canCreate && group.status && group.status !== "done"}
							{@const status = group.status}
							<IconButton label={`New item in ${group.label}`} variant="bare" size={22} onclick={() => startAdd(status)}><Icon name="plus" class="p-i" /></IconButton>
						{/if}
						<IconButton label={group.collapsed ? `Show ${group.label}` : `Fold ${group.label}`} variant="bare" size={22} expanded={!group.collapsed} onclick={() => list.toggleGroup(group.id)} data-items-fold={group.id}>
							<Icon name={group.collapsed ? "chevron-right" : "chevron-down"} class="p-i" />
						</IconButton>
					</span>
				</div></div></div>
				{#if list.adding && list.adding === group.status}
					<div role="row"><div role="gridcell"><form class="add" onsubmit={add}>
						<Icon name="plus" class="p-i" />
						<input bind:this={addInput} bind:value={draft} class="p-input" placeholder="What needs doing? ↵ to add, Esc to stop" aria-label={`New item in ${group.label}`} onkeydown={(e) => e.key === "Escape" && (list.adding = null)} data-items-add />
					</form></div></div>
				{/if}
				{#if !group.collapsed}
					{@const visible = shown(group)}
					{#each visible as item (item.id)}
						{#snippet start()}{@render rowStart?.(item)}{/snippet}
						<ItemRow
							start={rowStart ? start : undefined}
							onstart={onrowstart ? () => onrowstart(item) : undefined}
							work={workOf?.(item) ?? null}
							assignee={assigneeOf?.(item) ?? null}
							onaction={onaction ? (tab) => onaction(item, tab) : undefined}
							{item}
							{now}
							selected={list.open === item.key}
							focused={list.focused === item.key}
							checked={list.selection.has(item.key)}
							left={list.left.has(item.id)}
							onmenu={onmenu ? (event) => openMenu(event, item) : undefined}
							onpress={(event) => list.press(item.key, event)}
							oncheck={() => list.selection.toggle(item.key)}
						/>
					{/each}
					{#if visible.length < group.count && (visible.length < group.items.length || list.nextCursor)}
						<div role="row"><div class="group-more" role="gridcell">
							<Button variant="link" size="sm" loading={list.loading && opened.has(group.id)} onclick={() => showMore(group)} data-items-group-more={group.id}>{group.count - visible.length} more {group.label.toLowerCase()}</Button>
						</div></div>
					{/if}
				{/if}
			</section>
		{/each}
		{#if list.adding && !list.groups.some((g) => g.id === list.adding)}
			<div role="row"><div role="gridcell"><form class="add" onsubmit={add}>
				<Icon name="plus" class="p-i" />
				<input bind:this={addInput} bind:value={draft} class="p-input" placeholder="What needs doing? ↵ to add, Esc to stop" aria-label="New item" onkeydown={(e) => e.key === "Escape" && (list.adding = null)} data-items-add />
			</form></div></div>
		{/if}
		{#if list.nextCursor}
			<div role="row"><div class="more" role="gridcell"><Button variant="ghost" loading={list.loading} onclick={() => void list.more()}>Show more ({list.total - list.items.length} more)</Button></div></div>
		{/if}
	{/if}
</div>

{#if menu && onmenu}
	{@const at = menu}
	<ItemMenu
		label={`${at.item.key} actions`}
		items={itemMenu(at.item, { split: true, start: !!rowStart, select: true })}
		anchor={at.anchor}
		point={at.point}
		onpick={(act) => (act === "select" ? list.selection.toggle(at.item.key) : onmenu(at.item, act))}
		onclose={() => (menu = null)}
	/>
{/if}

<!-- Rows never move under the pointer: what changed meanwhile waits here (over the list, so it takes no room). -->
{#if list.held && !list.selection.any}
	<div class="held"><Button size="sm" variant="secondary" icon="refresh-cw" onclick={() => list.arrange()} data-items-held={list.held}>{plural(list.held, "item")} moved · Update order</Button></div>
{/if}

{#if list.selection.any}
	<SelectionBar
		count={list.selection.count}
		actions={list.bulk}
		running={list.running}
		variant="float"
		label="Selected items"
		shortcuts="X select · ⇧X range · Esc clear"
		onaction={(id) => void list.runBulk(id)}
		onclear={() => list.selection.clear()}
	/>
{/if}

<style>
	.head {
		padding: var(--s2) var(--s3);
		border-bottom: 1px solid var(--line);
	}
	.items {
		/* Its rows fold their actions by its width, not the window's (ItemRow). */
		container: items-list / inline-size;
		display: flex;
		flex-direction: column;
		min-height: 0;
		padding-bottom: var(--s6);
		overflow: auto;
		outline: none;
	}
	.held {
		position: sticky;
		bottom: var(--s3);
		z-index: 2;
		display: flex;
		justify-content: center;
		height: 0;
		pointer-events: none;
	}
	.held :global(.p-btn) {
		box-shadow: var(--shadow-2);
		transform: translateY(-100%);
		pointer-events: auto;
	}
	.skeleton {
		display: flex;
		flex-direction: column;
		gap: var(--s-1);
		padding: var(--s2);
	}
	.add {
		display: flex;
		align-items: center;
		gap: var(--s1);
		padding: var(--s-1) var(--s2);
		color: var(--text-3);
	}
	.add input {
		flex: 1;
	}
	/* The group's name shrinks last: on a narrow list the note is cut first ("Planned", never "Plann…"). */
	.gh-label {
		flex-shrink: 0;
		overflow: hidden;
		min-width: 0;
		max-width: 60%;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.gh-note {
		overflow: hidden;
		min-width: 0;
		font-size: var(--text-sm);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.gh-end {
		display: flex;
		align-items: center;
		gap: var(--s-1);
		margin-left: auto;
	}
	.group-more {
		padding: var(--s-1) var(--s3) var(--s2);
	}
	.more {
		display: flex;
		justify-content: center;
		padding: var(--s2);
	}
	/* W20: on a phone every row and fold is a thumb's target (44px). */
	@media (max-width: 640px) {
		.items :global(.p-row) {
			min-height: 44px;
		}
		.items :global(.p-ib) {
			min-width: 44px;
			min-height: 44px;
		}
		.add input {
			min-height: 44px;
		}
		.head {
			padding: var(--s2);
		}
	}
</style>
