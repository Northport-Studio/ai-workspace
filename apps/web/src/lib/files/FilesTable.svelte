<script lang="ts">
	import type { Snippet } from "svelte";
	import { formatBytes } from "@yard/shared";
	import { BulkBar, EmptyState, Icon, Skeleton, Table, type Selection, type TableColumn } from "@yard/shared/ui";
	import { isTucked } from "./hidden.ts";
	import InlineRename from "./InlineRename.svelte";
	import { type FolderRow, rowName } from "./listing.ts";
	import { FILES_DRAG, dragPaths } from "./move-drag.ts";
	import type { TreeRow } from "./peek.ts";
	import { bundleType, iconOf, modifiedText, nameSplit } from "./row-look.ts";
	import type { SyncLook } from "./sync.ts";

	/** A repository's folder (`repos/<slug>`): drawn as a Repository with its branch. */
	export interface RepoMark {
		branch: string | null;
	}

	/**
	 * One folder of a project as Pane's table (A6): Name, Kind, Size, Modified, a box per row, and Sync when the project
	 * is on more than one machine. A click selects; a click on the name, a double-click or Enter opens: a folder in place,
	 * a file full width, a Yard object on its page. A folder's chevron opens it in place, a level deeper (`--lvl`), with a
	 * few words of what is in it at the end of its name. What the switch shows is drawn muted. Rows drag onto a folder to
	 * move there. Stateless: the rows come sorted, filtered and expanded from `FolderState` and `FolderPeek`, every change
	 * goes out. The toolbar is the page's (`FilesToolbar`).
	 */
	let {
		rows,
		selection,
		sort,
		filter,
		loading = false,
		busy = false,
		error = null,
		empty = false,
		href,
		expanded = new Set(),
		summary = () => null,
		sync = null,
		syncOf = null,
		repoOf = () => null,
		empties,
		onselectionchange,
		onopen = () => {},
		onmove,
		onsort,
		ontoggle = () => {},
		ontrash,
		onclear,
		renaming = null,
		onrenamecommit = () => {},
		onrenamecancel = () => {},
		bulkbar,
		phone = false,
		onask,
	}: {
		rows: TreeRow[];
		selection: Selection;
		sort: { key: string; dir: "asc" | "desc" };
		filter: string;
		loading?: boolean;
		busy?: boolean;
		error?: string | null;
		/** The folder has nothing in it at all (not only nothing shown). */
		empty?: boolean;
		/** Where a row opens: a folder's address, a bundle's object page, a file's own view; null when nowhere. */
		href: (row: FolderRow) => string | null;
		/** The folders opened in place. */
		expanded?: ReadonlySet<string>;
		/** A folder's few words ("logo, icons, fonts"), once read; null before. */
		summary?: (row: FolderRow) => string | null;
		/** Where the open folder is kept: the same for each of its entries (`sync.ts`). */
		sync?: SyncLook | null;
		/** One row's own state, where a Keep makes it differ from the folder's (`sync.ts` rowSync); `sync` for each when not given. */
		syncOf?: ((path: string) => SyncLook | null) | null;
		/** The repository a folder holds, if any. */
		repoOf?: (row: FolderRow) => RepoMark | null;
		/** What the folder says when it shows nothing though it holds something (the switch is off): the page's words. */
		empties?: Snippet;
		onselectionchange: (selection: Selection) => void;
		/** Double-click or Enter. */
		onopen?: (row: FolderRow) => void;
		/** Rows dropped on a folder's row; without it they are not dragged to move. */
		onmove?: (paths: string[], folder: string) => void;
		onsort: (key: string) => void;
		ontoggle?: (path: string) => void;
		ontrash: () => void;
		onclear: () => void;
		/** The entry being renamed in place (F2, A8). */
		renaming?: { path: string; error: string | null } | null;
		onrenamecommit?: (typed: string) => void;
		/** The page's own bar over a selection (A11: zip, copy, attach, trash), in place of Move to Trash alone. */
		bulkbar?: Snippet;
		/** A phone: names and when they changed, nothing else. */
		phone?: boolean;
		onrenamecancel?: () => void;
		/** "Ask about these" on the default bar: the Ask panel, looking at the selection. */
		onask?: () => void;
	} = $props();

	const columns = $derived<TableColumn[]>([
		{ key: "name", label: "Name", sortable: true },
		...(phone
			? []
			: ([
					{ key: "kind", label: "Kind", width: "110px", sortable: true },
					{ key: "size", label: "Size", width: "90px", align: "end", sortable: true },
				] satisfies TableColumn[])),
		{ key: "modified", label: "Modified", width: "140px", align: "end", sortable: true },
		...(!phone && (sync || syncOf) ? [{ key: "sync", label: "Sync", width: "112px" }] : []),
	]);

	const folderish = (row: FolderRow) => row.dir && !row.bundle;
	// ui-state: the folder row a drag is over.
	let over = $state<string | null>(null);

	/** The row an event is in, when it is not on something that acts by itself. */
	const rowOf = (event: Event): TreeRow | null => {
		const id = (event.target as Element | null)?.closest?.("tr[data-id]")?.getAttribute("data-id");
		return id ? (rows.find((row) => row.id === id) ?? null) : null;
	};
	function dblclick(event: MouseEvent) {
		if ((event.target as Element).closest("a, button, input, label")) return;
		const row = rowOf(event);
		if (row) onopen(row);
	}
	function keydown(event: KeyboardEvent) {
		if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.altKey || (event.target as Element).closest("a, button, input, th")) return;
		const row = rows.find((r) => r.id === (selection.cursor ?? selection.ids[0]));
		if (!row) return;
		event.preventDefault();
		onopen(row);
	}
	function dragstart(event: DragEvent, row: TreeRow) {
		const paths = selection.ids.includes(row.id) ? selection.ids : [row.id];
		event.dataTransfer?.setData(FILES_DRAG, JSON.stringify(paths));
		event.dataTransfer?.setData("text/plain", paths.join("\n"));
		if (event.dataTransfer) event.dataTransfer.effectAllowed = "all";
	}
	function dragover(event: DragEvent) {
		if (!onmove || !event.dataTransfer?.types.includes(FILES_DRAG)) return;
		const row = rowOf(event);
		over = row && folderish(row) ? row.id : null;
		if (over) event.preventDefault();
	}
	function drop(event: DragEvent) {
		const folder = over;
		over = null;
		const paths = dragPaths(event.dataTransfer);
		if (!folder || !paths.length || paths.includes(folder)) return;
		event.preventDefault();
		onmove?.(paths, folder);
	}
</script>

<div class="files-table" role="presentation" ondblclick={dblclick} onkeydown={keydown} ondragover={dragover} ondragleave={() => (over = null)} ondrop={drop}>
	{#if bulkbar}{@render bulkbar()}{:else}<BulkBar count={selection.ids.length} actions={[...(onask ? [{ id: "ask", label: "Ask about these", icon: "bot" as const }] : []), { id: "trash", label: "Move to Trash", icon: "trash-2", danger: true, disabled: busy }]} onaction={(id) => (id === "trash" ? ontrash() : id === "ask" && onask?.())} {onclear} />{/if}

	{#if error}
		<div class="p-alert danger" role="alert"><div class="p-alert-title">This folder could not be read</div><div>{error}</div></div>
	{:else if loading && !rows.length}
		<div class="pad">{#each [92, 80, 86, 70, 76] as width (width)}<Skeleton width="{width}%" />{/each}</div>
	{:else if !rows.length && !filter && empties}
		{@render empties()}
	{:else if empty}
		<EmptyState size="page" title="This folder is empty" icon="folder-open">Files you upload or an agent writes here show in this list.</EmptyState>
	{:else if !rows.length}
		<EmptyState size="page" title={filter ? "Nothing matches" : "Only hidden files here"} icon={filter ? "search" : "eye-off"}>
			{filter ? `No name in this folder holds “${filter}”.` : "Turn them on in the toolbar to see them."}
		</EmptyState>
	{:else}
		<Table {columns} {rows} {sort} {selection} {onselectionchange} {onsort} checkable multi label="Files" data-files-table>
			{#snippet cell(row, column)}
				{#if column.key === "name" && renaming?.path === row.path}
					<span class="p-tname" style:--lvl={row.depth}><span class="p-tw"></span><Icon name={iconOf(row)} size="sm" /><InlineRename name={row.name} dir={row.dir} error={renaming.error} {busy} onsubmit={onrenamecommit} oncancel={onrenamecancel} /></span>
				{:else if column.key === "name"}
					{@const to = href(row)}
					{@const [name, ext] = nameSplit(row)}
					{@const open = expanded.has(row.path)}
					{@const aux = folderish(row) && !open && !phone ? summary(row) : null}
					{@const repo = folderish(row) ? repoOf(row) : null}
					<span class="p-tname" class:meta={isTucked(row)} class:over={over === row.id} style:--lvl={row.depth} role="presentation" draggable={!!onmove && !renaming} ondragstart={(e) => dragstart(e, row)} data-files-depth={row.depth}>
						{#if folderish(row)}
							<button
								type="button"
								class="p-tw tw"
								class:open
								aria-expanded={open}
								aria-label={open ? `Close ${row.name}` : `Open ${row.name} here`}
								onclick={(e) => {
									e.stopPropagation();
									ontoggle(row.path);
								}}
								ondblclick={(e) => e.stopPropagation()}
								data-files-expand={row.path}><Icon name="chevron-right" size="sm" /></button
							>
						{:else}
							<span class="p-tw"></span>
						{/if}
						{#if row.bundle}
							<span class="p-bundle" data-type={bundleType(row)}>
								<Icon name={iconOf(row)} size="sm" />
								{#if to}<a class="p-bundle-name" href={to} draggable="false">{name}</a>{:else}<span class="p-bundle-name">{name}</span>{/if}<span class="p-ext">{ext}</span>
							</span>
						{:else if repo}
							<span class="p-bundle" data-type="repo">
								<Icon name="git-branch" size="sm" />
								{#if to}<a class="p-bundle-name" href={to} draggable="false">{row.name}</a>{:else}<span class="p-bundle-name">{row.name}</span>{/if}
							</span>
							{#if repo.branch}<span class="p-chip" data-files-branch><Icon name="git-branch" size="sm" />{repo.branch}</span>{/if}
						{:else}
							<Icon name={iconOf(row)} size="sm" class={row.dir ? "folder" : ""} />
							{#if to}<a class="p-ell" href={to} draggable="false" title={rowName(row) === row.name ? undefined : row.name}>{rowName(row)}</a>{:else}<span class="p-ell">{rowName(row)}</span>{/if}
						{/if}
						{#if aux && !repo}<span class="p-tname-aux" data-files-summary>{aux}</span>{/if}
					</span>
				{:else if column.key === "kind"}
					{folderish(row) && repoOf(row) ? "Repository" : row.kind}
				{:else if column.key === "size"}
					{row.dir ? "—" : formatBytes(row.size, "0 B")}
				{:else if column.key === "modified"}
					{modifiedText(row.mtimeMs)}
				{:else if (syncOf ?? (() => sync))(row.path)}
					{@const look = (syncOf ?? (() => sync))(row.path)!}
					<span class="p-where {look.where}" title={look.label} data-files-row-sync={look.key}><Icon name={look.icon} size="sm" />{look.label}</span>
				{:else}
					<span class="p-c3">—</span>
				{/if}
			{/snippet}
		</Table>

	{/if}
</div>

<style>
	.files-table {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
		overflow: auto;
	}
	/* Nothing to list: the middle of the area, a little above its centre. */
	.files-table :global(.p-empty) {
		flex: 1;
		padding-bottom: 12vh;
	}
	.pad {
		padding: 12px 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	/* Rows are picked, not read: the arrow over them, the hand only on what opens. */
	.files-table :global(tbody tr) {
		cursor: default;
		user-select: none;
	}
	.p-tname a {
		color: inherit;
		text-decoration: none;
		cursor: pointer;
	}
	.p-tname.over {
		border-radius: var(--r-1);
		box-shadow: 0 0 0 1px var(--accent);
	}
	.p-tname a:hover {
		text-decoration: underline;
	}
	.p-tname.meta {
		color: var(--text-3);
	}
	/* The shared table puts no aria-expanded on its rows: a folder's chevron is a button of its own. */
	.files-table :global(.p-tname > .p-tw.tw) {
		visibility: visible;
		border: 0;
		padding: 0;
		background: none;
		cursor: pointer;
		border-radius: var(--r-1);
	}
	.files-table :global(.p-tname > .p-tw.tw:hover) {
		background: var(--hover);
	}
	.files-table :global(.p-tname > .p-tw.tw.open) {
		transform: rotate(90deg);
	}

	/* In a selected row the tag sits on the accent itself: a lighter wash under white text is under 4.5:1. */
	.files-table :global(tbody tr.is-selected .p-where) {
		background: none;
	}

</style>
