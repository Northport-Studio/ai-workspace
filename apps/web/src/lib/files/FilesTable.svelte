<script lang="ts">
	import type { Snippet } from "svelte";
	import { formatBytes } from "@yard/shared";
	import { BulkBar, EmptyState, Icon, Skeleton, Table, type Selection, type TableColumn } from "@yard/shared/ui";
	import { isHidden } from "./hidden.ts";
	import InlineRename from "./InlineRename.svelte";
	import type { FolderRow } from "./listing.ts";
	import type { TreeRow } from "./peek.ts";
	import { bundleType, iconOf, modifiedText, nameSplit } from "./row-look.ts";
	import type { SyncLook } from "./sync.ts";

	/** A repository's folder (`repos/<slug>`): drawn as a Repository with its branch. */
	export interface RepoMark {
		branch: string | null;
	}

	/**
	 * One folder of a project as Pane's table (A6): Name, Kind, Size, Modified, Sync, a box per row. A folder's name
	 * links into it, a Yard object's bundle to its page; its chevron opens it in place, a level deeper (`--lvl`), with a
	 * few words of what is in it at the end of its name. Dot entries show only with Hidden files on and are drawn muted;
	 * with them off, the foot tells where Yard keeps its objects. Stateless: the rows come sorted, filtered and expanded
	 * from `FolderState` and `FolderPeek`, every change goes out. The toolbar is the page's (`FilesToolbar`).
	 */
	let {
		rows,
		selection,
		sort,
		filter,
		showHidden,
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
		hint = null,
		onselectionchange,
		onsort,
		ontoggle = () => {},
		ontogglehidden,
		ontrash,
		onclear,
		renaming = null,
		onrenamecommit = () => {},
		onrenamecancel = () => {},
		bulkbar,
		onask,
	}: {
		rows: TreeRow[];
		selection: Selection;
		sort: { key: string; dir: "asc" | "desc" };
		filter: string;
		showHidden: boolean;
		loading?: boolean;
		busy?: boolean;
		error?: string | null;
		/** The folder has nothing in it at all (not only nothing shown). */
		empty?: boolean;
		/** Where a row opens: a folder's address, a bundle's object page; null for a file (the inspector's, A9). */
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
		/** The foot under the rows while `.yard` is hidden: its apps' links. */
		hint?: { links: { label: string; href: string }[] } | null;
		onselectionchange: (selection: Selection) => void;
		onsort: (key: string) => void;
		ontoggle?: (path: string) => void;
		ontogglehidden: () => void;
		ontrash: () => void;
		onclear: () => void;
		/** The entry being renamed in place (F2, A8). */
		renaming?: { path: string; error: string | null } | null;
		onrenamecommit?: (typed: string) => void;
		/** The page's own bar over a selection (A11: zip, copy, attach, trash), in place of Move to Trash alone. */
		bulkbar?: Snippet;
		onrenamecancel?: () => void;
		/** "Ask about these" on the default bar: the Ask panel, looking at the selection. */
		onask?: () => void;
	} = $props();

	const columns: TableColumn[] = [
		{ key: "name", label: "Name", sortable: true },
		{ key: "kind", label: "Kind", width: "110px", sortable: true },
		{ key: "size", label: "Size", width: "80px", align: "end", sortable: true },
		{ key: "modified", label: "Modified", width: "130px", align: "end", sortable: true },
		{ key: "sync", label: "Sync", width: "112px" },
	];

	const folderish = (row: FolderRow) => row.dir && !row.bundle;
</script>

<div class="files-table">
	{#if bulkbar}{@render bulkbar()}{:else}<BulkBar count={selection.ids.length} actions={[...(onask ? [{ id: "ask", label: "Ask about these", icon: "bot" as const }] : []), { id: "trash", label: "Move to Trash", icon: "trash-2", danger: true, disabled: busy }]} onaction={(id) => (id === "trash" ? ontrash() : id === "ask" && onask?.())} {onclear} />{/if}

	{#if error}
		<div class="p-alert danger" role="alert"><div class="p-alert-title">This folder could not be read</div><div>{error}</div></div>
	{:else if loading && !rows.length}
		<div class="pad">{#each [92, 80, 86, 70, 76] as width (width)}<Skeleton width="{width}%" />{/each}</div>
	{:else if empty}
		<EmptyState title="Nothing here yet" icon="folder-open">Files an agent writes here, and files you upload, show in this folder.</EmptyState>
	{:else if !rows.length}
		<EmptyState title={filter ? "Nothing matches" : "Only hidden files here"} icon="eye-off" size="sm">
			{filter ? `No name in this folder holds “${filter}”.` : "Turn on Hidden files to see them."}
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
					{@const aux = folderish(row) && !open ? summary(row) : null}
					{@const repo = folderish(row) ? repoOf(row) : null}
					<span class="p-tname" class:meta={isHidden(row.path)} style:--lvl={row.depth} data-files-depth={row.depth}>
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
								{#if to}<a class="p-bundle-name" href={to}>{name}</a>{:else}<span class="p-bundle-name">{name}</span>{/if}<span class="p-ext">{ext}</span>
							</span>
						{:else if repo}
							<span class="p-bundle" data-type="repo">
								<Icon name="git-branch" size="sm" />
								{#if to}<a class="p-bundle-name" href={to}>{row.name}</a>{:else}<span class="p-bundle-name">{row.name}</span>{/if}
							</span>
							{#if repo.branch}<span class="p-chip" data-files-branch><Icon name="git-branch" size="sm" />{repo.branch}</span>{/if}
						{:else}
							<Icon name={iconOf(row)} size="sm" class={row.dir ? "folder" : ""} />
							{#if to}<a class="p-ell" href={to}>{row.name}</a>{:else}<span class="p-ell">{row.name}</span>{/if}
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
		{#if hint && !showHidden && !filter}
			<div class="p-tree-hint-row hint" data-files-tree-hint>
				<Icon name="eye-off" size="sm" />
				<span>Docs, prototypes, items and automations live in <span class="p-mono">.yard</span>, hidden here. Open them in their apps.</span>
				<span class="p-tree-hint-links">
					{#each hint.links as link (link.href)}<a href={link.href}>{link.label}</a>{/each}
				</span>
				<button type="button" class="p-tree-hint-show bare" onclick={ontogglehidden} data-files-show-yard>Show .yard <span class="p-kbd">⇧⌘.</span></button>
			</div>
		{/if}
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
	.pad {
		padding: 12px 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.p-tname a {
		color: inherit;
		text-decoration: none;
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
	.hint {
		margin: 6px 12px;
		/* Pane's --text-3 on --sunken is under 4.5:1 in the dark theme. */
		color: var(--text-2);
	}
	/* In a selected row the tag sits on the accent itself: a lighter wash under white text is under 4.5:1. */
	.files-table :global(tbody tr.is-selected .p-where) {
		background: none;
	}
	.bare {
		border: 0;
		background: none;
		padding: 0;
		font: inherit;
		cursor: pointer;
	}
</style>
