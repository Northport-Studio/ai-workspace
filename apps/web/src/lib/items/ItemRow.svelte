<script lang="ts">
	/*
	 * One item in the list: a line of fixed columns, the same on every row whatever its title: select, status, key,
	 * title (cut when long), its state in plain words, the agent or person on it, the diff, the one thing to do (Review,
	 * Answer, Approve, or Start while nobody works on it), priority and when it changed. What its agent does right now is
	 * the state's tooltip, so a row never grows or reflows while it is looked at. A narrow list folds columns from the
	 * least needed; a phone gives the title the row and puts the key, state and time under it. A click opens the split
	 * detail (⌘/⇧ select), the checkbox selects, a right-click has the item's actions, and it drags as an item.
	 *
	 * A grid row with Pane's row look, not Pane's Row (an option): the checkbox, the action and the inline Start work
	 * are controls of their own, which an option may not hold. The list is a grid (ItemsList): the checked rows are its
	 * selection, the open one is current.
	 */
	import type { Snippet } from "svelte";
	import type { ItemSummary } from "@yard/shared/contract";
	import { AgentMark, agentMarkFor, agentName, Avatar, Button, Icon, IconButton, setItemDrag } from "@yard/shared/ui";
	import ItemMarks from "./ItemMarks.svelte";
	import ItemStatusIcon from "./ItemStatusIcon.svelte";
	import { itemEntity, PRIORITY_MARKS, runLabel, shortAgo, stateWords, STATUS_MARKS } from "./format.ts";
	import type { RowWork } from "./row-work.ts";
	import type { ItemTab } from "./tabs.ts";

	interface Props {
		item: ItemSummary & { containerId?: string | null; taskId?: string | null };
		selected?: boolean;
		focused?: boolean;
		checked?: boolean;
		/** It left this view since the list was read: shown dimmed until the list is arranged again. */
		left?: boolean;
		now?: number;
		/** What its work says (`row-work.ts`). */
		work?: RowWork | null;
		/** The person it is assigned to, by name. */
		assignee?: string | null;
		onpress: (event: MouseEvent) => void;
		oncheck: (checked: boolean) => void;
		onmenu?: (event: MouseEvent) => void;
		/** The row's action (Review, Answer, Approve): opens the item on that tab. */
		onaction?: (tab: ItemTab) => void;
		/** Inline Start work (W7): the list's `StartWork`, shown on the row while it is not worked on. */
		start?: Snippet;
		/** A phone's Start: a button that opens the Start work sheet, as a phone has no hover. */
		onstart?: () => void;
	}

	let { item, selected = false, focused = false, checked = false, left = false, now, work = null, assignee = null, onpress, oncheck, onmenu, onaction, start, onstart }: Props = $props();

	const priority = $derived(PRIORITY_MARKS[item.priority]);
	const entity = $derived(itemEntity(item));
	const mark = $derived(work?.provider ? agentMarkFor(work.provider) : null);
	const state = $derived(left ? "Left this view" : (work?.state ?? stateWords(item)));
	/** What it does now and its latest run ("run #1201 · gpu-box"): the state's tooltip. */
	const more = $derived([work?.step ?? work?.note, runLabel(item.run)].filter(Boolean).join(" · "));
	const startable = $derived((item.status === "planned" || item.status === "needs_you") && !work?.action && !item.agentState && !item.deletedAt && !left);

	function dragstart(event: DragEvent) {
		const label = `${item.key} ${item.title}`;
		event.dataTransfer?.setData("text/plain", label);
		if (entity) setItemDrag(event.dataTransfer, { type: entity.kind, id: entity.id, label, source: entity.kind === "project" ? { containerId: entity.id } : {} });
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events (the list handles the keys) -->
<div
	class={["p-row", { "is-selected": selected, "is-checked": checked, "is-cursor": focused && !selected, left }]}
	role="row"
	aria-selected={checked}
	aria-current={selected || undefined}
	aria-label={`${item.key} ${item.title}`}
	tabindex="-1"
	id={`item-${item.key}`}
	data-id={`item-${item.key}`}
	draggable="true"
	onclick={onpress}
	oncontextmenu={onmenu}
	ondragstart={dragstart}
	data-item-row={item.key}
>
	<span class="check" role="gridcell">
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
		<label class="p-check" onclick={(e) => e.stopPropagation()}>
			<input type="checkbox" {checked} aria-label={`Select ${item.key}`} onchange={(e) => oncheck(e.currentTarget.checked)} /><span class="p-box"></span>
		</label>
	</span>
	<span class="status" role="gridcell"><ItemStatusIcon status={item.status} /></span>
	<span class="key p-mono p-c3" role="gridcell">{item.key}</span>
	<span class="title" role="gridcell">
		<span class="text" class:gone={!!item.deletedAt} title={item.title}>{item.title}</span>
		<ItemMarks {item} />
	</span>
	<span class={["state", STATUS_MARKS[item.status].tone]} role="gridcell" title={more || undefined} data-item-row-state>{state}</span>
	<span class="who" role="gridcell">
		{#if mark}<AgentMark {...mark} size="sm" title={agentName(work!.provider!)} />
		{:else if assignee}<Avatar name={assignee} size={20} />{/if}
	</span>
	<span class="diff" role="gridcell">
		{#if work?.diff}<span class="p-diffstat" title={`${work.diff.additions} added, ${work.diff.deletions} removed`}><b class="add">+{work.diff.additions}</b><b class="del">−{work.diff.deletions}</b></span>{/if}
	</span>
	<span class="act" role="gridcell">
		{#if work?.action && onaction && !left}
			<Button size="sm" variant={work.action.primary ? "primary" : "secondary"} onclick={(e: MouseEvent) => { e.stopPropagation(); onaction(work!.action!.tab); }} data-item-row-action={work.action.label}>{work.action.label}</Button>
		{:else if startable}
			{#if start}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<span class="start" onclick={(e) => e.stopPropagation()} data-item-row-start>{@render start()}</span>
			{/if}
			{#if onstart}
				<!-- An icon on a phone (its name is its label): the title keeps the row's width. -->
				<span class="start-phone"><IconButton label={`Start ${item.key}`} variant="outline" size={44} onclick={(e: MouseEvent) => { e.stopPropagation(); onstart(); }} data-item-row-start-phone><Icon name="play" class="p-i" /></IconButton></span>
			{/if}
		{/if}
	</span>
	<span class={["prio", priority.tone]} role="gridcell" title={priority.label}>{#if priority.icon}<Icon name={priority.icon} size={14} label={priority.label} />{/if}</span>
	<span class="when p-c3 p-num" role="gridcell" title={item.updatedAt}>{shortAgo(item.updatedAt, now)}</span>
</div>

<style>
	.p-row {
		display: grid;
		grid-template-columns: 18px 18px 72px minmax(0, 1fr) 176px 22px 92px 84px 16px 52px;
		grid-template-areas: "check status key title state who diff act prio when";
		align-items: center;
		column-gap: var(--s2);
		height: 34px;
	}
	.p-row > span {
		display: flex;
		align-items: center;
		min-width: 0;
	}
	.check {
		grid-area: check;
	}
	.status {
		grid-area: status;
	}
	.key {
		grid-area: key;
		overflow: hidden;
		font-size: var(--text-sm);
		white-space: nowrap;
	}
	.title {
		grid-area: title;
		gap: var(--s2);
		overflow: hidden;
	}
	.title :global(.label),
	.title :global(.wk-blocked) {
		flex: none;
	}
	.text {
		overflow: hidden;
		min-width: 4em;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.text.gone {
		color: var(--text-3);
		text-decoration: line-through;
	}
	.p-row > .state {
		display: block;
		grid-area: state;
		overflow: hidden;
		color: var(--text-2);
		font-size: var(--text-sm);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.p-row.is-selected > .state {
		color: inherit;
	}
	.p-row:not(.is-selected) > .state.warning {
		color: var(--warning-text);
	}
	.p-row:not(.is-selected) > .state.accent {
		color: var(--accent-text);
	}
	.p-row > .who {
		grid-area: who;
		justify-content: center;
	}
	.p-row > .diff {
		grid-area: diff;
		justify-content: flex-end;
		overflow: hidden;
	}
	.p-row > .act {
		grid-area: act;
		justify-content: flex-end;
	}
	.prio {
		grid-area: prio;
		color: var(--text-3);
	}
	.prio.warning {
		color: var(--warning);
	}
	.prio.danger {
		color: var(--danger);
	}
	.p-row > .when {
		grid-area: when;
		justify-content: flex-end;
		font-size: var(--text-sm);
		white-space: nowrap;
	}
	.left > :not(.check) {
		opacity: 0.5;
	}
	/* Its name is its label and tooltip; hidden, it takes no press: a tap on the row opens the item, not Start. */
	.start {
		display: inline-flex;
		opacity: 0;
		pointer-events: none;
	}
	.start :global(.p-startwork .p-sw-text),
	.start :global(.p-startwork .p-acct) {
		display: none;
	}
	[data-item-row]:hover .start,
	[data-item-row]:focus-within .start,
	[data-item-row].is-selected .start {
		opacity: 1;
		pointer-events: auto;
	}
	/* The selected row's text turns to the selection's; its buttons keep their own, or their icons vanish on the fill. */
	:global(.p-list .p-row.is-selected) .start :global(.p-btn .p-i) {
		color: var(--text-2);
	}
	.start-phone {
		display: none;
	}
	/* A narrow list (beside the detail, a small laptop): the diff and the time go, then the agent, then the state's words. */
	@container items-list (max-width: 860px) {
		.p-row {
			grid-template-columns: 18px 18px 72px minmax(0, 1fr) 148px 22px 84px 16px;
			grid-template-areas: "check status key title state who act prio";
		}
		.p-row > .diff,
		.p-row > .when {
			display: none;
		}
	}
	@container items-list (max-width: 620px) {
		.p-row {
			grid-template-columns: 18px 18px 64px minmax(0, 1fr) 120px 84px;
			grid-template-areas: "check status key title state act";
		}
		.p-row > .who,
		.p-row > .prio,
		.title :global(.label),
		.title :global(.wk-blocked) {
			display: none;
		}
	}
	@container items-list (max-width: 480px) {
		.p-row {
			grid-template-columns: 18px 18px 64px minmax(0, 1fr) 84px;
			grid-template-areas: "check status key title act";
		}
		.p-row > .state {
			display: none;
		}
	}
	/* A phone: the title over the key, the state and the time; Start is a button that opens the Start work sheet. */
	@media (max-width: 640px) {
		.p-row {
			grid-template-columns: 24px 18px max-content minmax(0, 1fr) auto;
			grid-template-areas: "check status title title act" "check status key state act";
			row-gap: 2px;
			height: auto;
			padding-block: var(--s1);
		}
		.p-row > .state {
			display: block;
		}
		.text {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 2;
			line-clamp: 2;
			white-space: normal;
			overflow-wrap: anywhere;
		}
		.start {
			display: none;
		}
		.start-phone {
			display: inline-flex;
		}
	}
</style>
