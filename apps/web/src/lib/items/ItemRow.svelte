<script lang="ts">
	/*
	 * One item in the list (step W6, round 3): the agent's mark (or the person's), the key and title, and under them
	 * what the agent does now with its progress, or why it waits; at the end its diff or the one action it waits on
	 * (Review, Answer, Approve). Queued and planned rows are one line, with their place in the queue or "no agent yet"
	 * and an inline Start work. A click opens the split detail (⌘/⇧ select), the checkbox selects, and it drags as an
	 * item, so it can be dropped on a link zone or another app.
	 *
	 * A grid row with Pane's row look, not Pane's Row (an option): the checkbox, the action and the inline Start work
	 * are controls of their own, which an option may not hold. The list is a grid (ItemsList): the checked rows are its
	 * selection, the open one is current.
	 */
	import type { Snippet } from "svelte";
	import type { ItemSummary } from "@yard/shared/contract";
	import { AgentMark, agentMarkFor, agentName, Avatar, Badge, Button, Icon, IconButton, Progress, setItemDrag } from "@yard/shared/ui";
	import ItemMarks from "./ItemMarks.svelte";
	import ItemStatusIcon from "./ItemStatusIcon.svelte";
	import { agentBadge, itemEntity, PRIORITY_MARKS, runLabel, shortAgo } from "./format.ts";
	import type { RowWork } from "./row-work.ts";
	import type { ItemTab } from "./tabs.ts";

	interface Props {
		item: ItemSummary & { containerId?: string | null; taskId?: string | null };
		selected?: boolean;
		focused?: boolean;
		checked?: boolean;
		now?: number;
		/** What its work says (`row-work.ts`); without it the row is one line. */
		work?: RowWork | null;
		/** The person it is assigned to, by name. */
		assignee?: string | null;
		onpress: (event: MouseEvent) => void;
		oncheck: (checked: boolean) => void;
		/** The row's action (Review, Answer, Approve): opens the item on that tab. */
		onaction?: (tab: ItemTab) => void;
		/** Inline Start work (W7): the list's `StartWork`, shown on the row while it is not worked on. */
		start?: Snippet;
		/** A phone's Start: a button that opens the Start work sheet, as a phone has no hover. */
		onstart?: () => void;
	}

	let { item, selected = false, focused = false, checked = false, now, work = null, assignee = null, onpress, oncheck, onaction, start, onstart }: Props = $props();

	const agent = $derived(agentBadge(item.agentState));
	const priority = $derived(PRIORITY_MARKS[item.priority]);
	const entity = $derived(itemEntity(item));
	const mark = $derived(work?.provider ? agentMarkFor(work.provider) : null);
	/** Two lines while there is something to say under the title; queued and planned rows are one. */
	const multi = $derived(!!work?.step || work?.progress != null);
	/** "run #1201 · gpu-box": its latest run and where it ran. */
	const run = $derived(runLabel(item.run));
	const startable = $derived(!agent && item.status !== "done" && item.status !== "agents_working" && !item.deletedAt);

	function dragstart(event: DragEvent) {
		const label = `${item.key} ${item.title}`;
		event.dataTransfer?.setData("text/plain", label);
		if (entity) setItemDrag(event.dataTransfer, { type: entity.kind, id: entity.id, label, source: entity.kind === "project" ? { containerId: entity.id } : {} });
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events (the list handles the keys) -->
<div
	class={["p-row", { multi, "is-selected": selected, "is-checked": checked, "is-cursor": focused && !selected }]}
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
	<span class="lead" role="gridcell">
		{#if mark}<AgentMark {...mark} size={multi ? "md" : "sm"} title={agentName(work!.provider!)} />
		{:else if assignee}<Avatar name={assignee} size={multi ? 28 : 20} />
		{:else}<ItemStatusIcon status={item.status} />{/if}
	</span>
	<span class="main p-row-main" role="gridcell">
		<span class="p-row-line">
			{#if mark || assignee}<ItemStatusIcon status={item.status} />{/if}
			<span class="key p-mono p-c3">{item.key}</span>
			<span class="title p-ell" class:gone={!!item.deletedAt}>{item.title}</span>
			<ItemMarks {item} />
			{#if !multi && work?.note}<span class="note p-c3" data-item-row-note>{work.note}</span>
			{:else if !multi && run}<span class="note p-c3" data-item-row-run>{run}</span>{/if}
		</span>
		{#if multi}
			<span class="p-row-line step p-c3" data-item-row-step>
				{#if work?.step}<span class="p-ell">{work.step}</span>{/if}
				{#if run}<span class="run p-num" data-item-row-run>{run}</span>{/if}
				{#if work?.progress != null}<Progress value={work.progress} label={`${item.key} progress`} class="bar" />{/if}
				<span class="when p-num" title={item.updatedAt}>{shortAgo(item.updatedAt, now)}</span>
			</span>
		{/if}
	</span>
	<span class="end" role="gridcell">
		{#if work?.action && onaction}
			<Button size="sm" variant={work.action.primary ? "primary" : "secondary"} onclick={(e: MouseEvent) => { e.stopPropagation(); onaction(work!.action!.tab); }} data-item-row-action={work.action.label}>{work.action.label}</Button>
		{/if}
		{#if start && startable}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<span class="start" onclick={(e) => e.stopPropagation()} data-item-row-start>{@render start()}</span>
		{/if}
		{#if onstart && startable}
			<!-- An icon on a phone (its name is its label): the title keeps the row's width. -->
			<span class="start-phone"><IconButton label={`Start ${item.key}`} variant="outline" size={44} onclick={(e: MouseEvent) => { e.stopPropagation(); onstart(); }} data-item-row-start-phone><Icon name="play" class="p-i" /></IconButton></span>
		{/if}
		{#if work?.diff}<span class="p-diffstat" title={`${work.diff.additions} added, ${work.diff.deletions} removed`}><b class="add">+{work.diff.additions}</b><b class="del">−{work.diff.deletions}</b></span>{/if}
		{#if agent && !work?.action && !multi}<Badge tone={agent.tone === "neutral" ? "neutral" : agent.tone} icon={agent.pulse ? "loader-circle" : "bot"}>{agent.label}</Badge>{/if}
		{#if priority.icon}<span class={["prio", priority.tone]} title={priority.label}><Icon name={priority.icon} size={14} label={priority.label} /></span>{/if}
		{#if !multi}<span class="when p-c3 p-num" title={item.updatedAt}>{shortAgo(item.updatedAt, now)}</span>{/if}
	</span>
</div>

<style>
	.cell,
	.lead {
		display: inline-flex;
		flex: none;
		align-items: center;
	}
	.main {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.main > .p-row-line:first-child {
		gap: var(--s2);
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
	/* It keeps a few letters however narrow the list: the end folds first (below). */
	.title {
		flex: 1;
		min-width: 4em;
	}
	.title.gone {
		color: var(--text-3);
		text-decoration: line-through;
	}
	.note {
		flex: none;
		font-size: var(--text-sm);
	}
	.step {
		font-size: var(--text-sm);
	}
	.run {
		flex: none;
	}
	.main :global(.label) {
		flex: none;
	}
	@container items-list (max-width: 460px) {
		.main :global(.label),
		.main :global(.wk-blocked) {
			display: none;
		}
	}
	.step :global(.bar) {
		flex: none;
		width: 72px;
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
	/* The selected row's text turns to the selection's; its buttons keep their own, or their icons vanish on the fill. */
	:global(.p-list .p-row.is-selected) .start :global(.p-btn .p-i) {
		color: var(--text-2);
	}
	.start-phone {
		display: none;
	}
	/*
	 * A narrow list (beside the detail on a tablet or a small laptop): the title always shows. Start work folds to its
	 * icon and caret (its name stays its label and tooltip), then the "no agent yet" note and the time go.
	 */
	@container items-list (max-width: 620px) {
		.start :global(.p-startwork .p-sw-text),
		.start :global(.p-startwork .p-acct) {
			display: none;
		}
	}
	@container items-list (max-width: 460px) {
		.note {
			display: none;
		}
	}
	@container items-list (max-width: 360px) {
		.end > .when {
			display: none;
		}
	}
	/* A phone has no hover and too little width: its Start is a button that opens the Start work sheet. */
	@media (max-width: 640px) {
		.start {
			display: none;
		}
		.start-phone {
			display: inline-flex;
		}
		.step :global(.bar) {
			display: none;
		}
		/* A phone's title gets the row: it wraps to two lines before it cuts, and the "no agent yet" note goes. */
		.title {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 2;
			line-clamp: 2;
			white-space: normal;
			overflow-wrap: anywhere;
		}
		.note {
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
		flex: none;
		min-width: 3em;
		font-size: var(--text-sm);
		text-align: right;
	}
</style>
