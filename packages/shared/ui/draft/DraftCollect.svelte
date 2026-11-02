<script lang="ts" module>
	import type { EntityRef } from "../../src/entity/index.ts";

	/** One thing the draft holds or brings along. */
	export interface DraftItemRow {
		key: string;
		ref: EntityRef;
		label: string;
		/** Why it came: "You dropped this", "It links this file". */
		why: string;
		/** Steps from what was dropped. */
		depth: number;
		ticked: boolean;
		/** What brought it is unticked, so it cannot come. */
		disabled?: boolean;
	}

	/** What could not come, with why. */
	export interface DraftLeftOutRow {
		key: string;
		label: string;
		why: string;
	}
</script>

<script lang="ts">
	/* The draft's Collect list: everything it holds, nested under what brought it, each with why and a tick; and what was left out. */
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import Icon from "../Icon.svelte";
	import EmptyState from "../controls/EmptyState.svelte";
	import Spinner from "../Spinner.svelte";
	import { resourceItem, resourceView, startResourceDrag } from "../resource/view.ts";

	interface Props {
		rows: DraftItemRow[];
		leftOut?: DraftLeftOutRow[];
		loading?: boolean;
		error?: string | null;
		ontick: (key: string, ticked: boolean) => void;
		onretry?: () => void;
		onkeep: () => void;
		oncontinue: () => void;
	}

	let { rows, leftOut = [], loading = false, error = null, ontick, onretry, onkeep, oncontinue }: Props = $props();
	const ticked = $derived(rows.filter((row) => row.ticked && !row.disabled).length);
</script>

<div class="flex max-h-full min-h-0 flex-col rounded-panel border border-line bg-surface shadow-overlay" data-draft-collect role="region" aria-label="What the draft attaches">
	<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pb-3 pt-4">
		<h2 class="m-0 text-body font-bold">Attached</h2>
		<p class="m-0 text-small text-fg-muted">Anything a doc refers to comes along. Untick what you do not need.</p>
	</div>
	<div class="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
		{#if error}
			<EmptyState title="What it refers to could not be read" data={{ "data-draft-state": "error" }}>
				{error}
				{#snippet action()}{#if onretry}<Button variant="secondary" size="sm" onclick={onretry}>Try again</Button>{/if}{/snippet}
			</EmptyState>
		{:else if loading && rows.length === 0}
			<p class="m-0 flex items-center gap-2 text-small text-fg-muted" role="status" data-draft-state="loading"><Spinner size={14} />Reading what it refers to.</p>
		{:else if rows.length === 0}
			<EmptyState title="Nothing yet" data={{ "data-draft-state": "empty" }}>Drag anything onto the bar: a doc, a file, a project, a selection.</EmptyState>
		{:else}
			<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-panel border border-line p-0">
				{#each rows as row (row.key)}
					{@const view = resourceView(row.ref, row.label)}
					<li class="flex min-h-[35px] min-w-0 items-center gap-2 py-1 pr-3 max-sm:min-h-11" style="padding-left:{12 + row.depth * 28}px" draggable={view.draggable} ondragstart={(event) => view.draggable && startResourceDrag(event, row.ref, view.label)} data-resource={view.key} data-resource-item={view.draggable ? JSON.stringify(resourceItem(row.ref, view.label)) : undefined} data-draft-item={row.key} data-draft-depth={row.depth} data-draft-ticked={row.ticked && !row.disabled}>
						<Checkbox checked={row.ticked && !row.disabled} disabled={row.disabled} size={18} label="Attach {row.label}" onchange={(on) => ontick(row.key, on)} />
						<Icon name={view.icon} size={16} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate text-small font-medium">{row.label}</span>
						<span class="flex-none text-small text-fg-muted max-sm:hidden" data-draft-why>{row.why}</span>
					</li>
				{/each}
			</ul>
		{/if}
		{#if leftOut.length}
			<h3 class="m-0 mb-1 mt-3 text-small font-semibold text-fg-muted">Left out</h3>
			<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-panel border border-dashed border-line-strong p-0" data-draft-left-out={leftOut.length}>
				{#each leftOut as row (row.key)}
					<li class="flex min-h-[35px] min-w-0 items-center gap-2 px-3 py-1 text-small text-fg-muted" data-draft-left={row.key}>
						<span class="min-w-0 flex-1 truncate">{row.label}</span>
						<span class="flex-none">{row.why}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
	<div class="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3">
		<span class="text-small text-fg-muted" role="status" data-draft-count={ticked}>{ticked} of {rows.length} attached</span>
		<span class="flex items-center gap-2">
			<span data-draft-keep><Button variant="secondary" onclick={onkeep}>Keep collecting</Button></span>
			<span data-draft-collect-continue><Button variant="primary" onclick={oncontinue}>Continue</Button></span>
		</span>
	</div>
</div>
