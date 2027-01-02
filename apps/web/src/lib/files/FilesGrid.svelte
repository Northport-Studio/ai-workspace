<script lang="ts">
	import { formatBytes } from "@yard/shared";
	import { Icon, keyOf, selectionClick, selectionKey, type Selection } from "@yard/shared/ui";
	import { isTucked } from "./hidden.ts";
	import InlineRename from "./InlineRename.svelte";
	import { type FolderRow, rowName } from "./listing.ts";
	import { bundleType, extLabel, iconOf, modifiedText, nameSplit } from "./row-look.ts";
	import { FILES_DRAG, dragPaths } from "./move-drag.ts";
	import type { SyncLook } from "./sync.ts";

	/**
	 * One folder as Pane's thumbnail grid (A7): a tile per entry, an image's thumbnail from the runner's cache
	 * (`.yard/.runtime/thumbs`), every other entry its icon and ending. Click selects (⌘ adds, ⇧ a range), double-click
	 * or Enter opens, and so does a click on the name, F2 renames; tiles drag onto a folder tile to move there (A8). Stateless: the rows, the selection,
	 * the thumbnails and the rename come in; every change goes out.
	 */
	let {
		rows,
		selection,
		thumb,
		renaming = null,
		busy = false,
		onselectionchange,
		onopen,
		onvisible,
		onrename,
		onrenamecommit,
		onrenamecancel,
		onmove,
		href = () => null,
		sync = null,
		syncOf = null,
	}: {
		/** Where a tile's name leads. */
		href?: (row: FolderRow) => string | null;
		rows: FolderRow[];
		/** Where the open folder is kept: on each tile's meta line (`sync.ts`). */
		sync?: SyncLook | null;
		/** One tile's own state, where a Keep makes it differ from the folder's (`sync.ts` rowSync). */
		syncOf?: ((path: string) => SyncLook | null) | null;
		selection: Selection;
		/** The image's thumbnail as a URL, once there is one. */
		thumb: (row: FolderRow) => string | null;
		renaming?: { path: string; error: string | null } | null;
		busy?: boolean;
		onselectionchange: (selection: Selection) => void;
		/** Double-click or Enter: a folder opens in place, a bundle on its object's page, a file full width. */
		onopen: (row: FolderRow) => void;
		/** A tile came on screen: its thumbnail can be asked for. */
		onvisible: (row: FolderRow) => void;
		onrename: (path: string) => void;
		onrenamecommit: (typed: string) => void;
		onrenamecancel: () => void;
		onmove: (paths: string[], folder: string) => void;
	} = $props();

	const order = $derived(rows.map((r) => r.id));
	// ui-state: the folder tile a drag is over.
	let over = $state<string | null>(null);

	function visible(node: HTMLElement, row: FolderRow) {
		const seen = new IntersectionObserver((entries) => {
			if (entries.some((e) => e.isIntersecting)) {
				onvisible(row);
				seen.disconnect();
			}
		});
		seen.observe(node);
		return { destroy: () => seen.disconnect() };
	}

	function click(event: MouseEvent, row: FolderRow) {
		onselectionchange(selectionClick(selection, row.id, { shift: event.shiftKey, mod: event.metaKey || event.ctrlKey }, order, true));
	}

	/** The tile's box: adds or takes it from the selection, as ⌘-click does. */
	function check(row: FolderRow, on: boolean) {
		const ids = on ? order.filter((id) => id === row.id || selection.ids.includes(id)) : selection.ids.filter((id) => id !== row.id);
		onselectionchange({ ids, anchor: row.id, cursor: row.id });
	}

	function open(row: FolderRow) {
		onopen(row);
	}

	function keydown(event: KeyboardEvent) {
		if (renaming) return;
		const cursor = selection.cursor ? rows.find((r) => r.id === selection.cursor) : undefined;
		if (event.key === "Enter" && (event.target as Element).closest("a")) return;
		if (event.key === "Enter" && cursor) {
			event.preventDefault();
			open(cursor);
			return;
		}
		if (event.key === "F2" && cursor) {
			event.preventDefault();
			onrename(cursor.path);
			return;
		}
		// Left and right step through tiles; up and down a row at a time is the table's job.
		const key = event.key === "ArrowRight" ? "ArrowDown" : event.key === "ArrowLeft" ? "ArrowUp" : event.key;
		const next = selectionKey(selection, { ...keyOf(event), key }, order, true);
		if (next) {
			event.preventDefault();
			onselectionchange(next);
		}
	}

	function dragstart(event: DragEvent, row: FolderRow) {
		const paths = selection.ids.includes(row.id) ? selection.ids : [row.id];
		event.dataTransfer?.setData(FILES_DRAG, JSON.stringify(paths));
		event.dataTransfer?.setData("text/plain", paths.join("\n"));
		if (event.dataTransfer) event.dataTransfer.effectAllowed = "all";
	}

	function drop(event: DragEvent, row: FolderRow) {
		over = null;
		const paths = dragPaths(event.dataTransfer);
		if (!paths.length || !row.dir || row.bundle || paths.includes(row.path)) return;
		event.preventDefault();
		onmove(paths, row.path);
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="p-tiles" role="listbox" aria-multiselectable="true" aria-label="Files" tabindex="0" onkeydown={keydown} data-files-grid>
	{#each rows as row (row.id)}
		{@const src = thumb(row)}
		{@const [name, ext] = nameSplit({ bundle: row.bundle, name: rowName(row) })}
		{@const to = href(row)}
		{@const picked = selection.ids.includes(row.id)}
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<div
			class="p-tile"
			class:is-selected={picked}
			class:is-hover={over === row.id}
			class:meta={isTucked(row)}
			role="option"
			aria-selected={picked}
			tabindex="-1"
			draggable={!renaming}
			title={row.name}
			use:visible={row}
			onclick={(e) => click(e, row)}
			ondblclick={() => open(row)}
			ondragstart={(e) => dragstart(e, row)}
			ondragover={(e) => {
				if (row.dir && !row.bundle && e.dataTransfer?.types.includes(FILES_DRAG)) {
					e.preventDefault();
					over = row.id;
				}
			}}
			ondragleave={() => over === row.id && (over = null)}
			ondrop={(e) => drop(e, row)}
			data-files-tile={row.path}
		>
			<!-- The tile is the option (aria-selected says it): its tick is a picture that toggles it, not a second control inside it. -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<span
				class="p-check"
				aria-hidden="true"
				onclick={(e) => {
					e.stopPropagation();
					check(row, !picked);
				}}
				ondblclick={(e) => e.stopPropagation()}
				data-files-tile-check
			>
				<span class="p-box" class:on={picked}></span>
			</span>
			{#if row.bundle}<span class="p-badge" data-files-tile-kind>{row.kind}</span>{/if}
			<div class="p-tile-thumb">
				{#if src}
					<img src={src} alt="" loading="lazy" draggable="false" />
				{:else if row.bundle && bundleType(row) === "doc"}
					<span class="p-page"><b></b><i></i><i></i><i></i><i></i></span>
					<span class="p-bicon" data-type="doc"><Icon name={iconOf(row)} size="sm" /></span>
				{:else if row.bundle}
					<Icon name={iconOf(row)} class="p-i" />
					<span class="p-bicon" data-type={bundleType(row)}><Icon name={iconOf(row)} size="sm" /></span>
				{:else}
					<Icon name={iconOf(row)} class={row.dir ? "p-i folder" : "p-i"} />
				{/if}
				{#if extLabel(row)}<span class="p-tile-ext">{extLabel(row)}</span>{/if}
			</div>
			{#if renaming?.path === row.path}
				<InlineRename name={row.name} dir={row.dir} error={renaming.error} {busy} onsubmit={onrenamecommit} oncancel={onrenamecancel} />
			{:else}
				<svelte:element this={to ? "a" : "span"} class="p-tile-name" href={to ?? undefined} tabindex={to ? -1 : undefined} draggable={to ? "false" : undefined}>{name}{#if ext}<span class="p-ext">{ext}</span>{/if}</svelte:element>
				<span class="p-tile-meta">{#if (syncOf ?? (() => sync))(row.path)}{@const look = (syncOf ?? (() => sync))(row.path)!}<span class="p-where {look.where}" title={look.label} data-files-tile-sync={look.key}><Icon name={look.icon} size="sm" />{look.key === "synced" ? "" : look.label}</span>{/if}{row.kind}{#if !row.dir}<span>·</span>{formatBytes(row.size, "0 B")}{:else if row.mtimeMs > 0}<span>·</span>{modifiedText(row.mtimeMs)}{/if}</span>
			{/if}
		</div>
	{/each}
</div>

<style>
	.p-tiles {
		overflow: auto;
		flex: 1;
		min-height: 0;
	}
	.p-tile-thumb img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.p-tile {
		cursor: default;
		user-select: none;
	}
	a.p-tile-name {
		color: inherit;
		text-decoration: none;
		cursor: pointer;
	}
	a.p-tile-name:hover {
		text-decoration: underline;
	}
	.p-tile.meta .p-tile-name {
		color: var(--text-3);
	}
</style>
