<script lang="ts">
	/*
	 * The Items list (step W6): rows grouped by status in the board's order, each group folding (kept per scope), J/K
	 * to walk, X to select with ⇧ for a range, ↵ for the split detail and ⇧↵ for the item's page. The selection's bar
	 * moves or deletes many at once. C opens the quick add in a group. The page makes the list's system and hands it in.
	 */
	import type { Snippet } from "svelte";
	import type { ItemStatus, ItemSummary } from "@yard/shared/contract";
	import { Button, EmptyState, GroupHead, IconButton, Icon, SelectionBar, Skeleton } from "@yard/shared/ui";
	import ItemRow from "./ItemRow.svelte";
	import type { ItemsListState } from "./items.svelte.ts";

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
	}

	let { list, canCreate, scopeName, now, onpage, onclearfilter, onfilter, head, rowStart }: Props = $props();

	let draft = $state(""); // ui-state: the quick add's text, until it is made
	let addInput = $state<HTMLInputElement | null>(null); // ui-state: the quick add's field, focused when it opens
	const rows = $derived(list.loaded && !list.empty && !(list.error && !list.items.length));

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
			if (list.focused) document.getElementById(`item-${list.focused}`)?.scrollIntoView({ block: "nearest" });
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
	{:else if list.empty}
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
				<div role="row"><div role="gridcell"><GroupHead label={group.label} count={group.count}>
					{#snippet trailing()}
						{#if canCreate && group.id !== "done"}
							<IconButton label={`New item in ${group.label}`} variant="bare" size={22} onclick={() => startAdd(group.id)}><Icon name="plus" class="p-i" /></IconButton>
						{/if}
						<IconButton label={group.collapsed ? `Show ${group.label}` : `Fold ${group.label}`} variant="bare" size={22} expanded={!group.collapsed} onclick={() => list.toggleGroup(group.id)} data-items-fold={group.id}>
							<Icon name={group.collapsed ? "chevron-right" : "chevron-down"} class="p-i" />
						</IconButton>
					{/snippet}
				</GroupHead></div></div>
				{#if list.adding === group.id}
					<div role="row"><div role="gridcell"><form class="add" onsubmit={add}>
						<Icon name="plus" class="p-i" />
						<input bind:this={addInput} bind:value={draft} class="p-input" placeholder="What needs doing? ↵ to add, Esc to stop" aria-label={`New item in ${group.label}`} onkeydown={(e) => e.key === "Escape" && (list.adding = null)} data-items-add />
					</form></div></div>
				{/if}
				{#if !group.collapsed}
					{#each group.items as item (item.id)}
						{#snippet start()}{@render rowStart?.(item)}{/snippet}
						<ItemRow
							start={rowStart ? start : undefined}
							{item}
							{now}
							selected={list.open === item.key}
							focused={list.focused === item.key}
							checked={list.selection.has(item.key)}
							onpress={(event) => list.press(item.key, event)}
							oncheck={() => list.selection.toggle(item.key)}
						/>
					{/each}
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
		display: flex;
		flex-direction: column;
		min-height: 0;
		padding-bottom: var(--s6);
		overflow: auto;
		outline: none;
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
