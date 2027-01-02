<script lang="ts">
	import type { Snippet } from "svelte";
	import { Icon, Skeleton, keyOf, selectionClick, selectionKey, type Selection } from "@yard/shared/ui";
	import type { FilesColumn } from "./columns.svelte.ts";
	import { isTucked } from "./hidden.ts";
	import InlineRename from "./InlineRename.svelte";
	import { type FolderRow, rowName } from "./listing.ts";
	import { FILES_DRAG, dragPaths } from "./move-drag.ts";
	import { bundleType, iconOf, nameSplit } from "./row-look.ts";

	/**
	 * One folder as the Finder's columns (A7): each folder above it a column with the next one picked, then the open
	 * folder's own column with the selection, then the picked file's preview. A folder opens in place (the address
	 * changes, the columns follow); rows drag onto a folder of any column to move there (A8). Stateless.
	 */
	let {
		columns,
		name,
		rows,
		selection,
		renaming = null,
		busy = false,
		loading = false,
		preview,
		onselectionchange,
		onopen,
		onup,
		onrename,
		onrenamecommit,
		onrenamecancel,
		onmove,
	}: {
		/** The folders above the open one, top first (`ColumnsState.columns`). */
		columns: FilesColumn[];
		/** The open folder's name, for its column's label. */
		name: string;
		rows: FolderRow[];
		selection: Selection;
		renaming?: { path: string; error: string | null } | null;
		busy?: boolean;
		loading?: boolean;
		/** The picked file's preview, as the last column. */
		preview?: Snippet;
		onselectionchange: (selection: Selection) => void;
		onopen: (row: FolderRow) => void;
		/** ← in the open column: the folder above opens. */
		onup: () => void;
		onrename: (path: string) => void;
		onrenamecommit: (typed: string) => void;
		onrenamecancel: () => void;
		onmove: (paths: string[], folder: string) => void;
	} = $props();

	const order = $derived(rows.map((r) => r.id));
	// ui-state: the folder row a drag is over; the strip, to keep the last column in view.
	let over = $state<string | null>(null);
	let strip = $state<HTMLDivElement>(); // ui-state: the strip, to keep the last column in view

	$effect(() => {
		void columns.length;
		void preview;
		strip?.scrollTo({ left: strip.scrollWidth, behavior: "smooth" });
	});

	function keydown(event: KeyboardEvent) {
		if (renaming) return;
		const cursor = selection.cursor ? rows.find((r) => r.id === selection.cursor) : undefined;
		if (cursor && (event.key === "Enter" || (event.key === "ArrowRight" && cursor.dir))) {
			event.preventDefault();
			onopen(cursor);
		} else if (event.key === "ArrowLeft" && columns.length) {
			event.preventDefault();
			onup();
		} else if (event.key === "F2" && cursor) {
			event.preventDefault();
			onrename(cursor.path);
		} else {
			const next = selectionKey(selection, keyOf(event), order, true);
			if (next) {
				event.preventDefault();
				onselectionchange(next);
			}
		}
	}

	function dragstart(event: DragEvent, row: FolderRow, mine: boolean) {
		const paths = mine && selection.ids.includes(row.id) ? selection.ids : [row.path];
		event.dataTransfer?.setData(FILES_DRAG, JSON.stringify(paths));
		if (event.dataTransfer) event.dataTransfer.effectAllowed = "all";
	}

	const dropzone = (row: FolderRow) => ({
		ondragover: (e: DragEvent) => {
			if (row.dir && !row.bundle && e.dataTransfer?.types.includes(FILES_DRAG)) {
				e.preventDefault();
				over = row.path;
			}
		},
		ondragleave: () => over === row.path && (over = null),
		ondrop: (e: DragEvent) => {
			over = null;
			const paths = dragPaths(e.dataTransfer);
			if (!paths.length || !row.dir || row.bundle || paths.includes(row.path)) return;
			e.preventDefault();
			onmove(paths, row.path);
		},
	});
</script>

{#snippet entry(row: FolderRow, picked: boolean, mine: boolean)}
	{@const [stem, ext] = nameSplit({ bundle: row.bundle, name: rowName(row) })}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div
		class="p-row col-row"
		class:is-selected={picked}
		class:is-hover={over === row.path}
		class:meta={isTucked(row)}
		role="option"
		aria-selected={picked}
		tabindex="-1"
		draggable={!renaming}
		onclick={(e) => (!row.dir ? mine && onselectionchange(selectionClick(selection, row.id, { shift: e.shiftKey, mod: e.metaKey || e.ctrlKey }, order, true)) : onopen(row))}
		ondblclick={() => !row.dir && onopen(row)}
		ondragstart={(e) => dragstart(e, row, mine)}
		{...dropzone(row)}
		data-files-col-row={row.path}
	>
		{#if row.bundle}
			<span class="p-bicon" data-type={bundleType(row)}><Icon name={iconOf(row)} size="sm" /></span>
		{:else}
			<Icon name={iconOf(row)} size="sm" class={row.dir ? "folder" : ""} />
		{/if}
		{#if mine && renaming?.path === row.path}
			<InlineRename name={row.name} dir={row.dir} error={renaming.error} {busy} onsubmit={onrenamecommit} oncancel={onrenamecancel} />
		{:else}
			<span class="p-ell">{stem}{#if ext}<span class="p-ext">{ext}</span>{/if}</span>
		{/if}
		{#if row.dir && !row.bundle}<Icon name="chevron-right" size="sm" class="more" />{/if}
	</div>
{/snippet}

<div class="cols" bind:this={strip} data-files-columns>
	{#each columns as column (column.path)}
		<div class="col" role="listbox" aria-label={column.name}>
			{#if column.error}
				<div class="p-c3 note">{column.error}</div>
			{:else if column.loading}
				<div class="note">{#each [80, 64, 72] as w (w)}<Skeleton width="{w}%" />{/each}</div>
			{:else}
				{#each column.rows as row (row.id)}{@render entry(row, row.path === column.picked, false)}{/each}
			{/if}
		</div>
	{/each}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="col is-open" role="listbox" aria-multiselectable="true" aria-label={name} tabindex="0" onkeydown={keydown}>
		{#if loading && !rows.length}
			<div class="note">{#each [80, 64, 72] as w (w)}<Skeleton width="{w}%" />{/each}</div>
		{:else if !rows.length}
			<div class="p-c3 note">Nothing here</div>
		{:else}
			{#each rows as row (row.id)}{@render entry(row, selection.ids.includes(row.id), true)}{/each}
		{/if}
	</div>
	{#if preview}<div class="col is-preview">{@render preview()}</div>{/if}
</div>

<style>
	.cols {
		display: flex;
		flex: 1;
		min-height: 0;
		overflow-x: auto;
		overflow-y: hidden;
	}
	.col {
		flex: none;
		width: 240px;
		overflow-y: auto;
		border-right: 1px solid var(--line);
		padding: 4px;
		outline: none;
		display: flex;
		flex-direction: column;
	}
	.col.is-open:focus-visible {
		box-shadow: var(--focus-in);
	}
	.col.is-preview {
		width: 320px;
		padding: 0;
	}
	.col-row {
		cursor: default;
		user-select: none;
		gap: 6px;
		border-radius: var(--r-2);
		min-height: 26px;
		padding: 0 6px;
	}
	.col-row :global(.more) {
		margin-left: auto;
		color: var(--text-3);
	}
	.col-row.meta {
		color: var(--text-3);
	}
	.note {
		padding: 8px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
</style>
