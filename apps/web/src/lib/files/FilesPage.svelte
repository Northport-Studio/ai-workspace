<script lang="ts">
	import type { Snippet } from "svelte";
	import { BottomSheet, Breadcrumbs, Icon, IconButton, PageShell } from "@yard/shared/ui";
	import FilesSidebar, { type FilesAt, type SidebarFolder, type SidebarMore, type SidebarProject, type SidebarRepo } from "./FilesSidebar.svelte";
	import type { FilesCrumb } from "./listing.ts";

	/**
	 * The Files app's page (A6, A12): its column (folders, History, Trash) beside Pane's main area, with the crumbs of
	 * where it is and the page's buttons. What fills the area (the table, History, Trash) comes in as `children`.
	 * Stateless: the route's page makes the systems and hands their fields down. On a phone (A15) the column is a sheet
	 * behind the crumbs' Folders button and the area takes the width.
	 */
	let {
		title,
		crumbs,
		at,
		rootHref,
		folders = [],
		projects = [],
		repos = [],
		historyHref = null,
		trashHref = null,
		trashCount = null,
		conflictsHref = null,
		conflictsCount = null,
		recentHref = null,
		starredHref = null,
		trayHref = null,
		trayCount = null,
		phone = false,
		more = {},
		actions,
		children,
	}: {
		/** The project's name, or "All projects". */
		title: string;
		crumbs: FilesCrumb[];
		at: FilesAt;
		rootHref: string | null;
		folders?: SidebarFolder[];
		projects?: SidebarProject[];
		repos?: SidebarRepo[];
		historyHref?: string | null;
		trashHref?: string | null;
		trashCount?: number | null;
		conflictsHref?: string | null;
		conflictsCount?: number | null;
		recentHref?: string | null;
		starredHref?: string | null;
		trayHref?: string | null;
		trayCount?: number | null;
		/** A phone's width: one column, the folders in a sheet. */
		phone?: boolean;
		/** The column's head, objects, machines and org groups. */
		more?: SidebarMore;
		actions?: Snippet;
		children: Snippet;
	} = $props();

	// ui-state: the phone's folders sheet is open
	let sideOpen = $state(false);
</script>

{#snippet side()}
	<FilesSidebar {title} {rootHref} {folders} {projects} {repos} {historyHref} {trashHref} {trashCount} {conflictsHref} {conflictsCount} {recentHref} {starredHref} {trayHref} {trayCount} {at} {more} />
{/snippet}

<div class={["files-page", { phone }]} data-files-page={at} data-phone={phone || undefined}>
	{#if !phone}{@render side()}{/if}
	<PageShell {actions}>
		{#snippet lead()}
			{#if phone}<IconButton label="Folders" haspopup="dialog" expanded={sideOpen} onclick={() => (sideOpen = true)} data-files-folders><Icon name="folder-tree" class="p-i" /></IconButton>{/if}
			<Breadcrumbs items={phone ? crumbs.slice(-2) : crumbs} label="Path" />
		{/snippet}
		{@render children()}
	</PageShell>
</div>

{#if phone && sideOpen}
	<!-- Following a link closes the sheet. -->
	<BottomSheet label="Folders" title={title} onclose={() => (sideOpen = false)}>
		<div class="sheet" role="presentation" onclick={(e) => (e.target as HTMLElement).closest("a") && (sideOpen = false)}>{@render side()}</div>
	</BottomSheet>
{/if}

<style>
	.files-page {
		display: grid;
		grid-template-columns: 220px minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	.files-page.phone {
		grid-template-columns: minmax(0, 1fr);
	}
	.sheet :global(.files-side) {
		border-right: 0;
		background: none;
		padding: 0;
	}
	/* A phone's tap targets: the sheet's rows at 44px. */
	.sheet :global(a) {
		min-height: 44px;
	}
	/* Pane's `.p-main` names its shell grid area; here it is the second column. */
	.files-page > :global(.p-main) {
		grid-area: auto;
		min-height: 0;
	}
	.files-page :global(.p-main-body) {
		padding: 0;
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
</style>
