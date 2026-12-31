<script lang="ts">
	/*
	 * One item in the list (step W6): its status, key and title, the agent's state, the priority and when it last
	 * changed. A click opens the split detail (⌘/⇧ select), the checkbox selects, and it drags as an item, so it can
	 * be dropped on a link zone or another app.
	 *
	 * A grid row with Pane's row look, not Pane's Row (an option): the checkbox and the inline Start work are controls
	 * of their own, which an option may not hold. The list is a grid (ItemsList): the checked rows are its selection,
	 * the open one is current.
	 */
	import type { Snippet } from "svelte";
	import type { ItemSummary } from "@yard/shared/contract";
	import { Badge, Icon, setItemDrag } from "@yard/shared/ui";
	import ItemStatusIcon from "./ItemStatusIcon.svelte";
	import { agentBadge, itemEntity, PRIORITY_MARKS, shortAgo } from "./format.ts";

	interface Props {
		item: ItemSummary & { containerId?: string | null; taskId?: string | null };
		selected?: boolean;
		focused?: boolean;
		checked?: boolean;
		now?: number;
		onpress: (event: MouseEvent) => void;
		oncheck: (checked: boolean) => void;
		/** Inline Start work (W7): the list's `StartWork`, shown on the row while it is not worked on. */
		start?: Snippet;
	}

	let { item, selected = false, focused = false, checked = false, now, onpress, oncheck, start }: Props = $props();

	const agent = $derived(agentBadge(item.agentState));
	const priority = $derived(PRIORITY_MARKS[item.priority]);
	const entity = $derived(itemEntity(item));

	function dragstart(event: DragEvent) {
		const label = `${item.key} ${item.title}`;
		event.dataTransfer?.setData("text/plain", label);
		if (entity) setItemDrag(event.dataTransfer, { type: entity.kind, id: entity.id, label, source: entity.kind === "project" ? { containerId: entity.id } : {} });
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events (the list handles the keys) -->
<div
	class={["p-row", { "is-selected": selected, "is-checked": checked, "is-cursor": focused && !selected }]}
	role="row"
	aria-selected={checked}
	aria-current={selected || undefined}
	aria-label={`${item.key} ${item.title}`}
	tabindex="-1"
	id={`item-${item.key}`}
	data-id={`item-${item.key}`}
	draggable="true"
	onclick={onpress}
	ondragstart={dragstart}
	data-item-row={item.key}
>
	<span class="cell" role="gridcell">
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
		<label class="p-check" onclick={(e) => e.stopPropagation()}>
			<input type="checkbox" {checked} aria-label={`Select ${item.key}`} onchange={(e) => oncheck(e.currentTarget.checked)} /><span class="p-box"></span>
		</label>
	</span>
	<span class="main" role="gridcell">
		<ItemStatusIcon status={item.status} />
		<span class="key p-mono p-c3">{item.key}</span>
		<span class="title" class:gone={!!item.deletedAt}>{item.title}</span>
	</span>
	<span class="end" role="gridcell">
		{#if start && !agent && item.status !== "done" && !item.deletedAt}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<span class="start" onclick={(e) => e.stopPropagation()} data-item-row-start>{@render start()}</span>
		{/if}
		{#if agent}<Badge tone={agent.tone === "neutral" ? "neutral" : agent.tone} icon={agent.pulse ? "loader-circle" : "bot"}>{agent.label}</Badge>{/if}
		{#if priority.icon}<span class={["prio", priority.tone]} title={priority.label}><Icon name={priority.icon} size={14} label={priority.label} /></span>{/if}
		<span class="when p-c3 p-num" title={item.updatedAt}>{shortAgo(item.updatedAt, now)}</span>
	</span>
</div>

<style>
	.cell {
		display: inline-flex;
		flex: none;
	}
	.main {
		display: flex;
		flex: 1;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
	}
	.end {
		display: flex;
		flex: none;
		align-items: center;
		gap: var(--s2);
	}
	.key {
		flex: none;
		min-width: 5.5em;
		font-size: var(--text-sm);
	}
	@media (max-width: 640px) {
		.key {
			min-width: 4em;
		}
	}
	.title {
		flex: 1;
		overflow: hidden;
		min-width: 0;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.title.gone {
		color: var(--text-3);
		text-decoration: line-through;
	}
	/* Hidden, it takes no press: a tap on the row opens the item, not Start. */
	.start {
		display: inline-flex;
		opacity: 0;
		pointer-events: none;
	}
	[data-item-row]:hover .start,
	[data-item-row]:focus-within .start,
	[data-item-row].is-selected .start {
		opacity: 1;
		pointer-events: auto;
	}
	/* A phone has no hover and too little width: Start is on the item's page. */
	@media (max-width: 640px) {
		.start {
			display: none;
		}
	}
	.prio {
		display: inline-flex;
		color: var(--text-3);
	}
	.prio.warning {
		color: var(--warning);
	}
	.prio.danger {
		color: var(--danger);
	}
	.when {
		min-width: 3em;
		font-size: var(--text-sm);
		text-align: right;
	}
</style>
