<script lang="ts">
	import type { ItemFolder } from "@yard/shared/contract";
	import { Button, EmptyState, Icon, SearchField, Skeleton } from "@yard/shared/ui";
	import { itemGroups } from "./item-folders.svelte.ts";
	import { itemFolderTitle } from "./organize.ts";
	import { modifiedText } from "./row-look.ts";

	/** A clone of the project (`repos/<slug>`) and the branch it is on. */
	export interface RepoPlace {
		name: string;
		href: string;
		branch: string | null;
		/** Cloned, or still coming. */
		ready: boolean;
	}

	/**
	 * Files' two categories. Items: the folder each item works in, by its key and title, open ones first and the closed
	 * folded away. Repositories: the project's clones. A row opens the folder; nothing here renames or moves one.
	 * Stateless but for what is typed and whether the closed ones show.
	 */
	let {
		kind,
		items = [],
		repos = [],
		loading = false,
		error = null,
		href,
		itemHref,
		settingsHref,
	}: {
		kind: "items" | "repos";
		items?: ItemFolder[];
		repos?: RepoPlace[];
		loading?: boolean;
		error?: string | null;
		/** A folder's address in Files. */
		href: (path: string) => string;
		/** An item's own page. */
		itemHref: (key: string) => string;
		/** Where repositories are added. */
		settingsHref: string;
	} = $props();

	let typed = $state(""); // ui-state: the words that narrow the items
	let closedOpen = $state(false); // ui-state: the closed items are unfolded
	const groups = $derived(itemGroups(items, typed));
	const showClosed = $derived(closedOpen || (!!typed && !groups.open.length));
</script>

{#snippet item(folder: ItemFolder)}
	<li class="p-row place" data-files-item={folder.item?.key ?? folder.path}>
		<Icon name="folder" class="p-i folder" />
		<a class="go" href={href(folder.path)} title={itemFolderTitle(folder)}>
			{#if folder.item}<span class="p-c3 p-num key">{folder.item.key}</span>{/if}
			<span class="p-ell">{folder.title}</span>
		</a>
		{#each folder.checkouts as checkout (checkout.path)}
			<a class="p-chip over" href={href(checkout.path)} title="{checkout.repo}, as {folder.item?.key ?? 'this item'} has it"><Icon name="git-branch" size="sm" />{checkout.repo}</a>
		{/each}
		<span class="p-c3 p-num when">{modifiedText(folder.mtimeMs)}</span>
		{#if folder.item}<a class="p-ib over" href={itemHref(folder.item.key)} aria-label="Open {folder.item.key}" title="Open {folder.item.key}"><Icon name="arrow-up-right" size="sm" /></a>{:else}<span class="gap"></span>{/if}
	</li>
{/snippet}

<section class="places" data-files-places={kind}>
	{#if error && !items.length && !repos.length}
		<div class="p-alert danger" role="alert"><div class="p-alert-title">This list could not be read</div><div>{error}</div></div>
	{:else if loading}
		<div class="pad">{#each [92, 80, 86, 70] as width (width)}<Skeleton width="{width}%" />{/each}</div>
	{:else if kind === "items"}
		{#if !items.length}
			<EmptyState size="page" title="No item has files yet" icon="circle-dot">When work starts on an item it gets a folder here, with its spec and its checkouts.</EmptyState>
		{:else}
			<div class="p-toolbar sm bar"><SearchField value={typed} onchange={(text) => (typed = text)} placeholder="Find an item" /></div>
			<ul data-files-items="open">{#each groups.open as folder (folder.path)}{@render item(folder)}{/each}</ul>
			{#if !groups.open.length && !groups.closed.length}<p class="p-c3 none">No item matches.</p>{/if}
			{#if groups.closed.length}
				<button type="button" class="fold" aria-expanded={showClosed} onclick={() => (closedOpen = !showClosed)} data-files-closed>
					<Icon name="chevron-right" size="sm" class={showClosed ? "turned" : ""} />Closed<span class="p-c3 p-num">{groups.closed.length}</span>
				</button>
				{#if showClosed}<ul data-files-items="closed">{#each groups.closed as folder (folder.path)}{@render item(folder)}{/each}</ul>{/if}
			{/if}
		{/if}
	{:else if !repos.length}
		<EmptyState size="page" title="No repositories yet" icon="git-branch">
			A repository added to the project is cloned here.
			{#snippet action()}<Button size="sm" href={settingsHref}>Add a repository</Button>{/snippet}
		</EmptyState>
	{:else}
		<ul>
			{#each repos as repo (repo.href)}
				<li class="p-row place" data-files-repo={repo.name}>
					<Icon name="git-branch" class="p-i" />
					<a class="go" href={repo.href}><span class="p-ell">{repo.name}</span></a>
					<span class="p-c3 when">{repo.ready ? (repo.branch ?? "") : "Cloning"}</span>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.places {
		overflow: auto;
		flex: 1;
		min-height: 0;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.bar {
		padding: 6px 12px;
		border-bottom: 1px solid var(--line);
	}
	.bar :global(.p-search) {
		width: 240px;
	}
	.pad {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px 16px;
	}
	/* The whole row is the link; what else can be pressed sits over it. */
	.place {
		position: relative;
		gap: 8px;
		padding: 0 12px;
		min-height: 34px;
		border-bottom: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
	}
	.place:hover {
		background: var(--hover);
	}
	.place :global(.folder) {
		color: var(--folder);
		fill: var(--folder-fill);
	}
	.go {
		display: flex;
		gap: 8px;
		min-width: 0;
		flex: 1;
		color: inherit;
		text-decoration: none;
	}
	.go::after {
		content: "";
		position: absolute;
		inset: 0;
	}
	.key {
		flex: none;
	}
	.over {
		position: relative;
		z-index: 1;
		text-decoration: none;
	}
	.when {
		flex: none;
	}
	.gap {
		width: 28px;
		flex: none;
	}
	.none {
		padding: 12px;
		margin: 0;
	}
	.fold {
		display: flex;
		align-items: center;
		gap: 6px;
		width: 100%;
		padding: 10px 12px 6px;
		color: var(--text-2);
		font-weight: 500;
		cursor: pointer;
	}
	.fold :global(.turned) {
		transform: rotate(90deg);
	}
</style>
