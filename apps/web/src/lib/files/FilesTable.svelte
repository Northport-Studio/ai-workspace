<script lang="ts">
	import type { Snippet } from "svelte";
	import { formatBytes } from "@yard/shared";
	import { BulkBar, EmptyState, Icon, SearchField, Skeleton, Table, type Selection, type TableColumn } from "@yard/shared/ui";
	import type { IconName } from "@yard/shared/ui/icons.ts";
	import { isHidden } from "./hidden.ts";
	import InlineRename from "./InlineRename.svelte";
	import type { FilesSort, FolderRow } from "./listing.ts";

	/**
	 * One folder of a project as Pane's table (A6): Name, Kind, Size, Modified, a box per row. A folder's name links
	 * into it, a Yard object's bundle to its page; dot entries show only with Hidden files on and are drawn muted
	 * (`.is-meta`). Stateless: the rows come sorted and filtered from `FolderState`, every change goes out.
	 */
	let {
		rows,
		selection,
		sort,
		filter,
		showHidden,
		hidden,
		loading = false,
		busy = false,
		error = null,
		truncated = false,
		empty = false,
		href,
		onselectionchange,
		onsort,
		onfilter,
		ontogglehidden,
		ontrash,
		onclear,
		renaming = null,
		onrenamecommit = () => {},
		onrenamecancel = () => {},
		bulkbar,
	}: {
		rows: FolderRow[];
		selection: Selection;
		sort: FilesSort;
		filter: string;
		showHidden: boolean;
		/** How many entries Hidden files would add here. */
		hidden: number;
		loading?: boolean;
		busy?: boolean;
		error?: string | null;
		truncated?: boolean;
		/** The folder has nothing in it at all (not only nothing shown). */
		empty?: boolean;
		/** Where a row opens: a folder's address, a bundle's object page; null for a file (the inspector's, A9). */
		href: (row: FolderRow) => string | null;
		onselectionchange: (selection: Selection) => void;
		onsort: (key: string) => void;
		onfilter: (value: string) => void;
		ontogglehidden: () => void;
		ontrash: () => void;
		onclear: () => void;
		/** The entry being renamed in place (F2, A8). */
		renaming?: { path: string; error: string | null } | null;
		onrenamecommit?: (typed: string) => void;
		/** The page's own bar over a selection (A11: zip, copy, attach, trash), in place of Move to Trash alone. */
		bulkbar?: Snippet;
		onrenamecancel?: () => void;
	} = $props();

	const columns: TableColumn[] = [
		{ key: "name", label: "Name", sortable: true },
		{ key: "kind", label: "Kind", width: "110px", sortable: true },
		{ key: "size", label: "Size", width: "80px", align: "end", sortable: true },
		{ key: "modified", label: "Modified", width: "130px", align: "end", sortable: true },
	];

	const BUNDLE_ICON: Record<string, IconName> = { Item: "circle-dot", Doc: "file-text", Prototype: "frame", Canvas: "layout-template", Automation: "workflow", App: "app-window", Album: "images" };
	const BUNDLE_TYPE: Record<string, string> = { Item: "item", Doc: "doc", Prototype: "proto", Automation: "flow" };

	function iconOf(row: FolderRow): IconName {
		if (row.bundle) return BUNDLE_ICON[row.kind] ?? "box";
		if (row.dir) return row.name.startsWith(".") ? "folder-cog" : "folder";
		if (row.kind === "Image" || row.kind === "SVG") return "file-image";
		if (row.kind === "JSON") return "file-json";
		if (row.kind === "Markdown" || row.kind === "Text") return "file-text";
		if (["TypeScript", "JavaScript", "Python", "HTML", "CSS"].includes(row.kind)) return "file-code";
		if (row.kind === "Archive") return "file-archive";
		return "file";
	}

	const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
	const modified = (ms: number) => (ms > 0 ? dateFormat.format(ms) : "—");
	const stem = (row: FolderRow) => {
		const dot = row.name.lastIndexOf(".");
		return row.bundle && dot > 0 ? [row.name.slice(0, dot), row.name.slice(dot)] : [row.name, ""];
	};
</script>

<div class="files-table">
	<div class="p-toolbar sm bar">
		<SearchField value={filter} onchange={onfilter} placeholder="Filter this folder" />
		<span class="p-vsep"></span>
		<button type="button" class="p-tbtn" aria-pressed={showHidden} title="Show dotfiles and .yard (⇧⌘.)" onclick={ontogglehidden} data-files-hidden>
			<Icon name={showHidden ? "eye" : "eye-off"} size="sm" />Hidden files{#if hidden > 0}<span class="p-c3 p-num">{hidden}</span>{/if}
		</button>
		{#if truncated}<span class="p-c3">Showing the first entries of a large folder</span>{/if}
	</div>

	{#if bulkbar}{@render bulkbar()}{:else}<BulkBar count={selection.ids.length} actions={[{ id: "trash", label: "Move to Trash", icon: "trash-2", danger: true, disabled: busy }]} onaction={(id) => id === "trash" && ontrash()} {onclear} />{/if}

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
					<span class="p-tname"><Icon name={iconOf(row)} size="sm" /><InlineRename name={row.name} dir={row.dir} error={renaming.error} {busy} onsubmit={onrenamecommit} oncancel={onrenamecancel} /></span>
				{:else if column.key === "name"}
					{@const to = href(row)}
					{@const [name, ext] = stem(row)}
					<span class="p-tname" class:meta={isHidden(row.path)}>
						{#if row.bundle}
							<span class="p-bundle" data-type={BUNDLE_TYPE[row.kind] ?? "repo"}>
								<Icon name={iconOf(row)} size="sm" />
								{#if to}<a class="p-bundle-name" href={to}>{name}</a>{:else}<span class="p-bundle-name">{name}</span>{/if}<span class="p-ext">{ext}</span>
							</span>
						{:else}
							<Icon name={iconOf(row)} size="sm" class={row.dir ? "folder" : ""} />
							{#if to}<a class="p-ell" href={to}>{row.name}</a>{:else}<span class="p-ell">{row.name}</span>{/if}
						{/if}
					</span>
				{:else if column.key === "kind"}
					{row.kind}
				{:else if column.key === "size"}
					{row.dir ? "—" : formatBytes(row.size, "0 B")}
				{:else}
					{modified(row.mtimeMs)}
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
	.bar {
		gap: 8px;
		padding: 6px 12px;
		border-bottom: 1px solid var(--line);
	}
	.bar :global(.p-search) {
		width: 200px;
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
</style>
