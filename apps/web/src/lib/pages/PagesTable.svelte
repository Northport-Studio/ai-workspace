<script lang="ts">
	/*
	 * The Pages tab's list: every page of the project with its latest version, its comments and who can open its link.
	 * A row opens the page; its ⋯ menu opens it, shares it, shows its versions or shows the file in Files. On a phone
	 * the columns stack under the title.
	 */
	import { Icon, IconButton, Menu, MenuItem } from "@yard/shared/ui";
	import { commentsLabel, versionLine, visibilityLabel, type PageDto } from "./pages.svelte.ts";

	interface Props {
		pages: PageDto[];
		canEdit: boolean;
		onopen: (path: string) => void;
		onshare: (path: string) => void;
		onversions: (path: string) => void;
		onfiles: (path: string) => void;
	}

	let { pages, canEdit, onopen, onshare, onversions, onfiles }: Props = $props();
	let menu = $state<{ path: string; anchor: HTMLElement } | null>(null);
</script>

<div class="min-w-0 overflow-hidden rounded-panel border border-line" data-pages-table>
	<div class="grid grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_100px_110px_40px] items-center gap-3 border-b border-line bg-surface px-4 py-2 text-small font-medium text-fg-muted max-sm:hidden" aria-hidden="true">
		<span>Page</span><span>Version</span><span>Comments</span><span>Shared</span><span></span>
	</div>
	<ul class="m-0 list-none p-0" aria-label="Pages">
		{#each pages as page (page.path)}
			{@const comments = commentsLabel(page.comments)}
			<li class="grid grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_100px_110px_40px] items-center gap-3 border-b border-line px-4 py-3 last:border-b-0 max-sm:grid-cols-[minmax(0,1fr)_40px] max-sm:gap-y-1" data-page-row={page.path}>
				<button type="button" class="flex min-w-0 items-start gap-3 rounded-control text-left focus-visible:outline-2 focus-visible:outline-focus" onclick={() => onopen(page.path)}>
					<Icon name={page.format === "markdown" ? "file-text" : "code"} size={18} class="mt-[2px] flex-none text-accent-text" />
					<span class="flex min-w-0 flex-col">
						<span class="truncate text-body font-semibold text-fg">{page.title}</span>
						<span class="truncate font-mono text-small text-fg-muted">{page.path}</span>
					</span>
				</button>
				<span class="min-w-0 truncate text-small text-fg-muted max-sm:col-start-1 max-sm:pl-[30px]" data-page-version>
					{#if page.latest}<b class="font-semibold text-fg">v{page.latest.n}</b> {versionLine(page).replace(/^v\d+ · /, "")}{:else}{versionLine(page)}{/if}
				</span>
				<span class="text-small max-sm:col-start-1 max-sm:pl-[30px]" data-page-comments>
					{#if comments.open}<span class="inline-flex h-[22px] items-center rounded-full border border-warn bg-warn-bg px-2 font-medium text-warn-text">{comments.text}</span>{:else}<span class="text-fg-muted">{comments.text}</span>{/if}
				</span>
				<span class="flex items-center gap-1 text-small max-sm:col-start-1 max-sm:pl-[30px] {page.visibility === 'project' ? 'text-fg-muted' : 'text-fg'}" data-page-shared>
					<Icon name={page.visibility === "project" ? "lock" : "link"} size={13} />{visibilityLabel(page.visibility)}
				</span>
				<span class="max-sm:col-start-2 max-sm:row-start-1 max-sm:justify-self-end">
					<IconButton label="More for {page.title}" variant="bare" size={28} haspopup="menu" expanded={menu?.path === page.path} onclick={(e) => (menu = { path: page.path, anchor: e.currentTarget as HTMLElement })}><Icon name="dots" size={16} /></IconButton>
				</span>
			</li>
		{/each}
	</ul>
</div>

{#if menu}
	{@const path = menu.path}
	<Menu anchor={menu.anchor} label="Page" onclose={() => (menu = null)}>
		<MenuItem icon="eye" onselect={() => onopen(path)}>Open</MenuItem>
		<MenuItem icon="link" onselect={() => onshare(path)}>{canEdit ? "Share…" : "Who can open it"}</MenuItem>
		<MenuItem icon="history" onselect={() => onversions(path)}>Versions</MenuItem>
		<MenuItem icon="folder" onselect={() => onfiles(path)}>Show in Files</MenuItem>
	</Menu>
{/if}
