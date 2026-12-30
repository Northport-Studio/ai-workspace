<script lang="ts">
	import type { Snippet } from "svelte";
	import { Breadcrumbs, PageShell } from "@yard/shared/ui";
	import FilesSidebar, { type FilesAt, type SidebarFolder, type SidebarProject, type SidebarRepo } from "./FilesSidebar.svelte";
	import type { FilesCrumb } from "./listing.ts";

	/**
	 * The Files app's page (A6, A12): its column (folders, History, Trash) beside Pane's main area, with the crumbs of
	 * where it is and the page's buttons. What fills the area (the table, History, Trash) comes in as `children`.
	 * Stateless: the route's page makes the systems and hands their fields down.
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
		recentHref = null,
		starredHref = null,
		trayHref = null,
		trayCount = null,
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
		recentHref?: string | null;
		starredHref?: string | null;
		trayHref?: string | null;
		trayCount?: number | null;
		actions?: Snippet;
		children: Snippet;
	} = $props();
</script>

<div class="files-page" data-files-page={at}>
	<FilesSidebar {title} {rootHref} {folders} {projects} {repos} {historyHref} {trashHref} {trashCount} {recentHref} {starredHref} {trayHref} {trayCount} {at} />
	<PageShell {actions}>
		{#snippet lead()}<Breadcrumbs items={crumbs} label="Path" />{/snippet}
		{@render children()}
	</PageShell>
</div>

<style>
	.files-page {
		display: grid;
		grid-template-columns: 220px minmax(0, 1fr);
		height: 100%;
		min-height: 0;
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
