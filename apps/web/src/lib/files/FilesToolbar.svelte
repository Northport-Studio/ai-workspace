<script lang="ts">
	import { Icon, Menu, MenuDivider, MenuItem, SearchField } from "@yard/shared/ui";
	import type { RowKind, SyncFilter } from "./filters.ts";
	import type { FilesSort, FilesSortKey } from "./listing.ts";
	import { SYNC_CHOICES, type SyncLook } from "./sync.ts";
	import { chipsOf, KIND_CHOICES, MODIFIED_CHOICES, searchText, SORT_CHOICES, selectedText, withKind, withModified, withSearch, withStarred, withSync } from "./toolbar.ts";

	/**
	 * The open folder's toolbar (A6, A14), over the list and the grid alike: the filter field, the Kind and Sync chips and
	 * "+ Filter" (Modified, Starred), the sort menu, Hidden files, how many are selected, a rename's hint while one is
	 * typed, and where the folder is kept ("Synced · 2 machines"). The chips write the words the field reads, so one
	 * filter holds both. Stateless but for which menu is open.
	 */
	let {
		filter,
		sort,
		showHidden,
		hidden,
		hiddenLabel = "Hidden files",
		selected,
		total,
		truncated = false,
		renameHint = null,
		sync = null,
		syncText = null,
		here = false,
		onfilter,
		onsort,
		ontogglehidden,
	}: {
		filter: string;
		sort: FilesSort;
		showHidden: boolean;
		/** How many entries the switch would add here. */
		hidden: number;
		/** The switch's name: System folders at the top of a project or an item, Hidden files below it. */
		hiddenLabel?: string;
		selected: number;
		total: number;
		truncated?: boolean;
		/** The inline rename's hint, mirrored while a name is typed ("Enter to rename · the .mp4 extension stays"). */
		renameHint?: string | null;
		sync?: SyncLook | null;
		syncText?: string | null;
		/** The page runs on a machine of its own (the desktop app): the Sync menu's Kept means kept here. */
		here?: boolean;
		onfilter: (value: string) => void;
		/** A column to sort by (the same column again flips it). */
		onsort: (key: FilesSortKey) => void;
		ontogglehidden: () => void;
	} = $props();

	// ui-state: which of the toolbar's menus is open, and the button it hangs off.
	let menu = $state<{ name: "kind" | "sync" | "add" | "sort"; anchor: HTMLElement } | null>(null);
	const chips = $derived(chipsOf(filter));
	const count = $derived(selectedText(selected, total));

	function openMenu(name: "kind" | "sync" | "add" | "sort", event: MouseEvent) {
		menu = menu?.name === name ? null : { name, anchor: event.currentTarget as HTMLElement };
	}
	function pickKind(kind: RowKind | null) {
		menu = null;
		onfilter(withKind(filter, kind));
	}
	function pickSync(value: SyncFilter | null) {
		menu = null;
		onfilter(withSync(filter, value));
	}
</script>

<div class="p-toolbar sm files-toolbar" data-files-toolbar>
	<SearchField value={searchText(filter)} onchange={(text) => onfilter(withSearch(filter, text))} placeholder="Filter this folder" />
	<button type="button" class="p-filter" aria-haspopup="menu" aria-expanded={menu?.name === "kind"} onclick={(e) => openMenu("kind", e)} data-files-kind={chips.kindOn ?? "any"}>
		<span class="p-c2">Kind:</span>{chips.kind}<Icon name="chevron-down" size="sm" />
	</button>
	{#if sync || chips.syncOn}
		<button type="button" class="p-filter" aria-haspopup="menu" aria-expanded={menu?.name === "sync"} onclick={(e) => openMenu("sync", e)} data-files-sync-chip={chips.syncOn ?? "any"}>
			<span class="p-c2">Sync:</span>{chips.sync}<Icon name="chevron-down" size="sm" />
		</button>
	{/if}
	{#if chips.modified}
		<button type="button" class="p-filter" onclick={() => onfilter(withModified(filter, null))} title="Clear" data-files-modified={chips.modifiedOn}>
			<span class="p-c2">Modified:</span>{chips.modified}<Icon name="x" size="sm" />
		</button>
	{/if}
	{#if chips.starred}
		<button type="button" class="p-filter" onclick={() => onfilter(withStarred(filter, false))} title="Clear" data-files-starred-chip>
			<Icon name="star" size="sm" />Starred<Icon name="x" size="sm" />
		</button>
	{/if}
	<button type="button" class="p-filter add" aria-haspopup="menu" aria-expanded={menu?.name === "add"} onclick={(e) => openMenu("add", e)} data-files-add-filter>
		<Icon name="plus" size="sm" />Filter
	</button>
	<span class="p-vsep"></span>
	<button type="button" class="p-tbtn" aria-haspopup="menu" aria-expanded={menu?.name === "sort"} onclick={(e) => openMenu("sort", e)} title="Sort by" data-files-sort={sort.key}>
		<Icon name="arrow-down-wide-narrow" size="sm" />{SORT_CHOICES.find((c) => c.key === sort.key)?.label ?? "Name"}
	</button>
	<button type="button" class="p-tbtn" aria-pressed={showHidden} title="{hiddenLabel === "Hidden files" ? "Files and folders whose name starts with a dot" : "The folders Yard keeps for itself, and hidden files"} (⇧⌘.)" onclick={ontogglehidden} data-files-hidden>
		<Icon name={showHidden ? "eye" : "eye-off"} size="sm" /><span class="wide">{hiddenLabel}</span>{#if hidden > 0}<span class="p-c3 p-num">{hidden}</span>{/if}
	</button>
	{#if renameHint}
		<span class="p-inline-hint" data-files-rename-hint>{renameHint}</span>
	{:else if count}
		<span class="p-c3 p-num" data-files-count>{count}</span>
	{/if}
	{#if truncated}<span class="p-c3 wide">Showing the first entries of a large folder</span>{/if}
	{#if sync}
		<span class="end p-where {sync.where}" title={syncText ?? sync.label} data-files-sync={sync.where}><Icon name={sync.icon} size="sm" /><span class="wide">{syncText ?? sync.label}</span></span>
	{/if}
</div>

{#if menu?.name === "kind"}
	<Menu anchor={menu.anchor} label="Kind" width={200} onclose={() => (menu = null)} data={{ "data-files-kind-menu": "" }}>
		<MenuItem checked={chips.kindOn === null} onselect={() => pickKind(null)}>Any kind</MenuItem>
		<MenuDivider />
		{#each KIND_CHOICES as c (c.kind)}
			<MenuItem checked={chips.kindOn === c.kind} onselect={() => pickKind(c.kind)}>{c.label}</MenuItem>
		{/each}
	</Menu>
{:else if menu?.name === "sync"}
	<Menu anchor={menu.anchor} label="Sync" width={220} onclose={() => (menu = null)} data={{ "data-files-sync-menu": "" }}>
		<MenuItem checked={chips.syncOn === null} onselect={() => pickSync(null)}>Any state</MenuItem>
		<MenuDivider />
		{#each SYNC_CHOICES as c (c.key)}
			<MenuItem checked={chips.syncOn === c.key} onselect={() => pickSync(c.key)}>{c.key === "kept" && !here ? "Kept on a machine" : c.label}</MenuItem>
		{/each}
	</Menu>
{:else if menu?.name === "add"}
	<Menu anchor={menu.anchor} label="Add a filter" width={220} onclose={() => (menu = null)} data={{ "data-files-filter-menu": "" }}>
		<div class="p-mhead" role="presentation">Modified</div>
		{#each MODIFIED_CHOICES as c (c.value)}
			<MenuItem checked={chips.modifiedOn === c.value} onselect={() => ((menu = null), onfilter(withModified(filter, c.value)))}>{c.label}</MenuItem>
		{/each}
		<MenuDivider />
		<MenuItem icon="star" checked={chips.starred} toggle onselect={() => ((menu = null), onfilter(withStarred(filter, !chips.starred)))}>Starred</MenuItem>
	</Menu>
{:else if menu?.name === "sort"}
	<Menu anchor={menu.anchor} label="Sort by" width={200} onclose={() => (menu = null)} data={{ "data-files-sort-menu": "" }}>
		<div class="p-mhead" role="presentation">Sort by</div>
		{#each SORT_CHOICES as c (c.key)}
			<MenuItem checked={sort.key === c.key} hint={sort.key === c.key ? (sort.dir === "asc" ? "↑" : "↓") : undefined} onselect={() => ((menu = null), onsort(c.key))}>{c.label}</MenuItem>
		{/each}
		<MenuDivider />
		<MenuItem checked disabled toggle onselect={() => {}}>Folders first</MenuItem>
	</Menu>
{/if}

<style>
	.files-toolbar {
		gap: 6px;
		height: auto;
		min-height: 34px;
		padding: 3px 12px;
		border-bottom: 1px solid var(--line);
		flex-wrap: wrap;
		flex: none;
	}
	.files-toolbar :global(.p-search) {
		width: 200px;
	}
	.end {
		margin-left: auto;
	}
	/* A phone: the field takes the row, the chips follow; long words go. */
	@media (max-width: 640px) {
		.files-toolbar :global(.p-search) {
			width: 100%;
		}
		.wide {
			display: none;
		}
	}
</style>
