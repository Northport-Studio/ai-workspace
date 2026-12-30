<script lang="ts" module>
	import type { EntityRef } from "../../src/entity/index.ts";
	import type { SelectOption } from "../controls/Select.svelte";

	export interface AttachmentTableRow {
		key: string;
		ref: EntityRef;
		label: string;
		/** Steps from what was given: 0 for what was. */
		depth?: number;
		/** Under the name: who attached it, what is in it, why it came. */
		sub?: string;
		/** "Live", "At 914eb38". */
		keptAs: string;
		/** Offered instead of the word, when it can be changed. */
		keptOptions?: SelectOption[];
		keptValue?: string;
		/** "Same", "Changed", "Edited here", "Closed"; empty when nothing can be said. */
		since?: string;
		sinceTone?: "ok" | "warn" | "danger" | "muted";
		/** The origin has something newer: offers Update. */
		update?: boolean;
		/** Its address: the title is a link, so Ctrl-click or a middle click opens a tab of the browser; a plain click still calls `onopen`. */
		href?: string;
		/** A group it is listed in, under a heading with its count ("Docs"); the group's rows follow each other. */
		group?: string;
		/** Attributes of the row, for what finds it. */
		data?: Record<string, string>;
	}
</script>

<script lang="ts">
	/*
	 * What a project was given: each thing nested under what brought it, how it is kept (Live, Copy, Link, At a commit)
	 * and what happened to it since. Stateless: `actions` is what else a row can do.
	 */
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Select from "../controls/Select.svelte";
	import { resourceItem, resourceView, startResourceDrag } from "../resource/view.ts";
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		rows: AttachmentTableRow[];
		disabled?: boolean;
		onopen?: (row: AttachmentTableRow) => void;
		onupdate?: (row: AttachmentTableRow) => void;
		onkept?: (row: AttachmentTableRow, value: string) => void;
		actions?: Snippet<[AttachmentTableRow]>;
		/** What shows with no rows. */
		empty?: Snippet;
	}

	let { rows, disabled = false, onopen, onupdate, onkept, actions, empty }: Props = $props();
	const TONE = { ok: "text-ok-text", warn: "text-warn-text font-medium", danger: "text-danger-text", muted: "text-(--text-2)" };
	const groupCount = (group: string) => rows.filter((row) => row.group === group).length;
	const startsGroup = (index: number) => !!rows[index]!.group && rows[index - 1]?.group !== rows[index]!.group;
	const COLUMNS = "grid grid-cols-[minmax(0,1fr)_104px_96px_minmax(84px,auto)] items-center gap-x-3 px-4 max-sm:grid-cols-[minmax(0,1fr)_auto]";
</script>

<div class="min-w-0 overflow-hidden rounded-(--r-3) border border-line" data-attachment-table={rows.length}>
	<div class={cx(COLUMNS, "min-h-9 bg-bg-subtle text-(length:--text-sm)/(--lh) font-semibold text-(--text-2) max-sm:hidden")} role="presentation">
		<span>Attached</span><span>Kept as</span><span>Since then</span><span></span>
	</div>
	{#each rows as row, index (row.key)}
		{@const view = resourceView(row.ref, row.label)}
		{#if startsGroup(index)}
			<div class="flex min-h-9 items-center gap-2 border-t border-line bg-bg-subtle px-4 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2) first:border-t-0" role="presentation" data-attachment-group={row.group}>
				<span>{row.group}</span><span class="font-normal">{groupCount(row.group!)}</span>
			</div>
		{/if}
		<div class={cx(COLUMNS, "min-h-[41px] border-t border-line py-1 first:border-t-0 sm:[&:nth-child(2)]:border-t max-sm:py-2")} draggable={view.draggable} ondragstart={(event) => view.draggable && startResourceDrag(event, row.ref, view.label)} data-resource={view.key} data-resource-item={view.draggable ? JSON.stringify(resourceItem(row.ref, view.label)) : undefined} data-attachment-row={row.key} data-attachment-depth={row.depth ?? 0} role="group" aria-label={row.label} {...row.data}>
			<span class="flex min-w-0 items-center gap-2" style="padding-left:{(row.depth ?? 0) * 20}px">
				<Icon name={view.icon} size={16} class="flex-none text-(--text-2)" />
				<span class="flex min-w-0 flex-col">
					{#if row.href}
						<a href={row.href} class="min-w-0 truncate text-left text-(length:--text-sm)/(--lh) font-medium text-fg no-underline hover:underline" data-attachment-open data-project-row-title onclick={(event) => {
							if (!onopen || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
							event.preventDefault();
							onopen(row);
						}}>{row.label}</a>
					{:else if onopen && view.openable}
						<button type="button" class="min-w-0 truncate border-none bg-transparent p-0 text-left text-(length:--text-sm)/(--lh) font-medium text-fg hover:underline" data-attachment-open data-project-row-title onclick={() => onopen(row)}>{row.label}</button>
					{:else}
						<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) font-medium" data-project-row-title>{row.label}</span>
					{/if}
					{#if row.sub}<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-attachment-sub data-project-row-sub>{row.sub}</span>{/if}
				</span>
			</span>
			<span class="min-w-0 text-(length:--text-sm)/(--lh) text-fg" data-attachment-kept={row.keptValue ?? row.keptAs}>
				{#if row.keptOptions?.length && onkept && !disabled}
					<Select size="sm" value={row.keptValue ?? ""} options={row.keptOptions} label="How {row.label} is kept" hideLabel onchange={(value) => onkept(row, value)} />
				{:else}
					{row.keptAs}
				{/if}
			</span>
			<span class={cx("min-w-0 text-(length:--text-sm)/(--lh) max-sm:col-start-1", TONE[row.sinceTone ?? "muted"])} data-attachment-since={row.since ?? ""}>{row.since ?? ""}</span>
			<span class="flex min-w-0 flex-wrap items-center justify-end gap-1">
				{#if row.update && onupdate}<span data-attachment-update><Button variant="secondary" size="sm" {disabled} onclick={() => onupdate(row)}>Update</Button></span>{/if}
				{#if actions}{@render actions(row)}{/if}
			</span>
		</div>
	{:else}
		{#if empty}{@render empty()}{/if}
	{/each}
</div>
