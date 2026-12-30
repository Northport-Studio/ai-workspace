<script lang="ts">
	/*
	 * One item in the list (step W6): its status, key and title, the agent's state, the priority and when it last
	 * changed. A click opens the split detail (⌘/⇧ select), the checkbox selects, and it drags as an item, so it can
	 * be dropped on a link zone or another app.
	 */
	import type { Snippet } from "svelte";
	import type { ItemSummary } from "@yard/shared/contract";
	import { Badge, Icon, Row, setItemDrag } from "@yard/shared/ui";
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

<Row id={`item-${item.key}`} {selected} {focused} {checked} draggable {onpress} {oncheck} ondragstart={dragstart} data-item-row={item.key} aria-label={`${item.key} ${item.title}`}>
	{#snippet lead()}<ItemStatusIcon status={item.status} />{/snippet}
	<span class="key p-mono p-c3">{item.key}</span>
	<span class="title" class:gone={!!item.deletedAt}>{item.title}</span>
	{#snippet trailing()}
		{#if start && !agent && item.status !== "done" && !item.deletedAt}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<span class="start" onclick={(e) => e.stopPropagation()} data-item-row-start>{@render start()}</span>
		{/if}
		{#if agent}<Badge tone={agent.tone === "neutral" ? "neutral" : agent.tone} icon={agent.pulse ? "loader-circle" : "bot"}>{agent.label}</Badge>{/if}
		{#if priority.icon}<span class={["prio", priority.tone]} title={priority.label}><Icon name={priority.icon} size={14} label={priority.label} /></span>{/if}
		<span class="when p-c3 p-num" title={item.updatedAt}>{shortAgo(item.updatedAt, now)}</span>
	{/snippet}
</Row>

<style>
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
	.start {
		display: inline-flex;
		opacity: 0;
	}
	:global([data-item-row]:hover) .start,
	:global([data-item-row]:focus-within) .start,
	:global([data-item-row][aria-selected="true"]) .start {
		opacity: 1;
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
