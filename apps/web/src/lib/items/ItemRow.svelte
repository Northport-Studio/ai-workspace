<script lang="ts">
	/*
	 * One item in the list (step W6, round 3), in the list's columns (`--items-cols`, set by ItemsList): the checkbox,
	 * the agent's mark (or the person's), the item (key and title, and under them what the agent does now or why it
	 * waits), its labels, its next step, its changed lines, its priority and when it changed. Every cell is always
	 * there, empty or not, so nothing in a row moves its neighbours and every row lines up with the others.
	 *
	 * The next step is one thing: the action it waits on (Review, Answer, Approve), else its progress, else its place
	 * in the queue or its run, else its agent's state. Start work takes the note's place on hover, focus or selection.
	 * A click opens the split detail (⌘/⇧ select), the checkbox selects, and it drags as an item, so it can be dropped
	 * on a link zone or another app.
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
	import { agentBadge, itemEntity, PRIORITY_MARKS, rowAgo, rowCount, runLabel } from "./format.ts";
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
	const action = $derived(onaction ? (work?.action ?? null) : null);
	/** A row that waits on a person offers that action alone; Start work stays in the open item. */
	const startable = $derived(!action && !agent && item.status !== "done" && item.status !== "agents_working" && !item.deletedAt);
	const when = $derived(rowAgo(item.updatedAt, now));

	function dragstart(event: DragEvent) {
		const label = `${item.key} ${item.title}`;
		event.dataTransfer?.setData("text/plain", label);
		if (entity) setItemDrag(event.dataTransfer, { type: entity.kind, id: entity.id, label, source: entity.kind === "project" ? { containerId: entity.id } : {} });
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events (the list handles the keys) -->
<div
	class={["p-row item-row", { multi, "is-selected": selected, "is-checked": checked, "is-cursor": focused && !selected }]}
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
		{:else if assignee}<Avatar name={assignee} size={multi ? 28 : 20} />{/if}
	</span>
	<span class="main p-row-main" role="gridcell">
		<span class="p-row-line">
			<ItemStatusIcon status={item.status} />
			<span class="key p-mono p-c3">{item.key}</span>
			<span class="title p-ell" class:gone={!!item.deletedAt} title={item.title} data-item-row-title>{item.title}</span>
			<ItemMarks {item} show="blocked" />
		</span>
		<!-- On a phone and in a very narrow list the key goes under the title, on a phone the time too: always here, shown by CSS. -->
		<span class="p-row-line step p-c3">
			<span class="under-key">{item.key}</span>
			<span class="under-when p-num">{when}</span>
			{#if multi}
				{#if work?.step}<span class="p-ell" title={work.step} data-item-row-step>{work.step}</span>{/if}
				{#if run}<span class="run p-ell p-num" data-item-row-run>{run}</span>{/if}
			{/if}
		</span>
	</span>
	<span class="labels" role="gridcell" title={(item.labels ?? []).map((l) => l.name).join(", ") || undefined} data-item-row-labels><ItemMarks {item} show="labels" max={2} /></span>
	<span class={["next", { "can-start": startable && !!start }]} role="gridcell" data-item-row-next>
		{#if action}
			<Button size="sm" variant={action.primary ? "primary" : "secondary"} class="act" onclick={(e: MouseEvent) => { e.stopPropagation(); onaction?.(action.tab); }} data-item-row-action={action.label}>{action.label}</Button>
		{:else if work?.progress != null}<Progress value={work.progress} label={`${item.key} progress`} class="bar" />
		{:else if work?.note}<span class="note p-c3 p-ell" title={work.note} data-item-row-note>{work.note}</span>
		{:else if run && !multi}<span class="note p-c3 p-ell" title={run} data-item-row-run>{run}</span>
		{:else if agent}<Badge tone={agent.tone} icon={agent.pulse ? "loader-circle" : "bot"}>{agent.label}</Badge>{/if}
		{#if start && startable}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<span class="start" onclick={(e) => e.stopPropagation()} data-item-row-start>{@render start()}</span>
		{/if}
		{#if onstart && startable}
			<!-- An icon on a phone (its name is its label): the title keeps the row's width. -->
			<span class="start-phone"><IconButton label={`Start ${item.key}`} variant="outline" size={44} onclick={(e: MouseEvent) => { e.stopPropagation(); onstart(); }} data-item-row-start-phone><Icon name="play" class="p-i" /></IconButton></span>
		{/if}
	</span>
	<span class="diff" role="gridcell" data-item-row-diff>
		{#if work?.diff}<span class="p-diffstat" title={`${work.diff.additions} added, ${work.diff.deletions} removed`}><b class="add">+{rowCount(work.diff.additions)}</b><b class="del">−{rowCount(work.diff.deletions)}</b></span>{/if}
	</span>
	<span class={["prio", priority.tone]} role="gridcell" title={priority.icon ? priority.label : undefined} data-item-row-priority>{#if priority.icon}<Icon name={priority.icon} size={14} label={priority.label} />{/if}</span>
	<span class="when p-c3 p-num" role="gridcell" title={item.updatedAt} data-item-row-when>{when}</span>
</div>

<style>
	/* Pane's row is a flex line; here it is the list's grid (also over `.p-row.multi`, which puts cells at the top). */
	.p-row.item-row {
		display: grid;
		grid-template-columns: var(--items-cols);
		gap: var(--s2);
		align-items: center;
	}
	.item-row > * {
		min-width: 0;
	}
	.cell,
	.lead {
		display: inline-flex;
		align-items: center;
	}
	.lead {
		justify-content: center;
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: 2px;
		overflow: hidden;
	}
	.main > .p-row-line:first-child {
		gap: var(--s2);
	}
	.key {
		flex: none;
		min-width: 5.5em;
		font-size: var(--text-sm);
	}
	.title {
		flex: 0 1 auto;
		min-width: 0;
	}
	.title.gone {
		color: var(--text-3);
		text-decoration: line-through;
	}
	.main :global(.wk-blocked) {
		margin-left: 0;
	}
	.step,
	.note,
	.when {
		font-size: var(--text-sm);
	}
	/* The agent's step keeps its room longer than the run does. */
	.run {
		flex-shrink: 4;
	}
	/* One line while there is nothing to say under the title, and no key or time to put there (below). */
	.item-row:not(.multi) .step,
	.under-key,
	.under-when {
		display: none;
	}
	.under-key,
	.under-when {
		flex: none;
	}
	.labels {
		display: flex;
		align-items: center;
		gap: var(--s0);
		overflow: hidden;
	}
	.labels :global(.label) {
		flex: 0 1 auto;
		min-width: 0;
	}
	.labels :global(.label::before) {
		flex: none;
	}
	.labels :global(.label-text) {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.labels :global(.more) {
		flex: none;
		font-size: var(--text-sm);
	}
	/* One place for the action, the progress, the note and Start work: they lie on each other at its left edge. */
	.next {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: center;
		justify-items: start;
	}
	.next > :global(*) {
		grid-area: 1 / 1;
		max-width: 100%;
	}
	.next :global(.act),
	.next :global(.bar) {
		width: 84px;
	}
	.next :global(.act) {
		justify-content: center;
		padding-inline: var(--s0);
	}
	.diff {
		justify-self: end;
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
		text-align: right;
		white-space: nowrap;
	}
	/* Hidden, it takes no room and no press: a tap on the row opens the item, not Start. Tab still reaches it. */
	.start {
		display: inline-flex;
		opacity: 0;
		pointer-events: none;
	}
	.start :global(.p-startwork) {
		flex: 0 1 auto;
		min-width: 0;
		margin-left: 0;
	}
	.start :global(.p-startwork > .p-btn:first-child) {
		min-width: 0;
	}
	.start :global(.p-sw-text) {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* The account is in the button's tooltip and its label. */
	.start :global(.p-acct) {
		display: none;
	}
	.item-row:is(:hover, :focus-within, .is-selected) .start,
	:global([data-items-list]:focus-visible) .item-row.is-cursor .start {
		opacity: 1;
		pointer-events: auto;
	}
	.item-row:is(:hover, :focus-within, .is-selected) .can-start .note,
	:global([data-items-list]:focus-visible) .item-row.is-cursor .can-start .note {
		visibility: hidden;
	}
	/* The selected row's text turns to the selection's; its buttons keep their own, or their icons vanish on the fill. */
	:global(.p-list .p-row.is-selected) .start :global(.p-btn .p-i) {
		color: var(--text-2);
	}
	.start-phone {
		display: none;
	}
	/*
	 * A narrow list (beside the detail, on a tablet): the cells its template leaves out go (ItemsList), the blocked
	 * marker folds to its icon and Start work to its icon and caret (their names stay in the tooltips), and then the
	 * key goes under the title, so the title always shows.
	 */
	@container items-list (max-width: 860px) {
		.labels {
			display: none;
		}
	}
	@container items-list (max-width: 720px) {
		.main :global(.wk-blocked > span) {
			display: none;
		}
	}
	@container items-list (max-width: 620px) {
		.start :global(.p-sw-text) {
			display: none;
		}
	}
	@container items-list (max-width: 520px) {
		.key {
			display: none;
		}
		.under-key {
			display: inline;
		}
		.p-row.item-row {
			height: auto;
			min-height: 44px;
			padding-block: var(--s-1);
		}
		.item-row:not(.multi) .step {
			display: flex;
		}
		.run {
			display: none;
		}
	}
	@container items-list (max-width: 460px) {
		.diff,
		.note {
			display: none;
		}
	}
	/* A phone has no hover and too little width: its Start is a button that opens the Start work sheet. */
	@media (max-width: 640px) {
		.p-row.item-row {
			height: auto;
			padding-block: var(--s1);
		}
		.lead,
		.labels,
		.diff,
		.when,
		.key,
		.note,
		.run,
		.start,
		.next :global(.bar),
		.main :global(.wk-blocked) {
			display: none;
		}
		.item-row:not(.multi) .step {
			display: flex;
		}
		.under-key,
		.under-when {
			display: inline;
		}
		.next {
			justify-items: end;
		}
		.next :global(.act) {
			height: 44px;
		}
		.start-phone {
			display: inline-flex;
		}
		/* The title gets the row: it wraps to two lines before it cuts. */
		.title {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 2;
			line-clamp: 2;
			white-space: normal;
			overflow-wrap: anywhere;
		}
	}
</style>
