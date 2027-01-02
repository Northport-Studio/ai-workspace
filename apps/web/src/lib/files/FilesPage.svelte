<script lang="ts">
	import type { Snippet } from "svelte";
	import { BottomSheet, Breadcrumbs, Icon, IconButton, PageShell } from "@yard/shared/ui";
	import type { FilesAt } from "./FilesSidebar.svelte";
	import type { PlaceCrumb } from "./organize.ts";

	/**
	 * The Files app's page (A6, A12): Pane's main area with the crumbs of where it is and the page's buttons. What fills
	 * it (the folder, a file, History, Trash) comes in as `children`. Its places and folders are the shell's sidebar; on
	 * a phone (A15) they are a sheet behind the crumbs' Folders button, given here as `side`. Stateless.
	 */
	let {
		title,
		crumbs,
		at,
		phone = false,
		side,
		actions,
		children,
	}: {
		/** The project's name, or "All projects". */
		title: string;
		crumbs: PlaceCrumb[];
		at: FilesAt;
		/** A phone's width: the folders in a sheet. */
		phone?: boolean;
		/** The places and folders (`FilesSidebar`), for the phone's sheet. */
		side?: Snippet;
		actions?: Snippet;
		children: Snippet;
	} = $props();

	// ui-state: the phone's folders sheet is open
	let sideOpen = $state(false);
</script>

<div class="files-page" data-files-page={at} data-phone={phone || undefined}>
	<PageShell {actions}>
		{#snippet lead()}
			{#if phone && side}<IconButton label="Folders" haspopup="dialog" expanded={sideOpen} onclick={() => (sideOpen = true)} data-files-folders><Icon name="folder-tree" class="p-i" /></IconButton>{/if}
			<Breadcrumbs items={phone ? crumbs.slice(-2) : crumbs} label="Path" />
		{/snippet}
		{@render children()}
	</PageShell>
</div>

{#if phone && side && sideOpen}
	<!-- Following a link closes the sheet. -->
	<BottomSheet label="Folders" {title} onclose={() => (sideOpen = false)}>
		<div class="sheet" role="presentation" onclick={(e) => (e.target as HTMLElement).closest("a") && (sideOpen = false)}>{@render side()}</div>
	</BottomSheet>
{/if}

<style>
	.files-page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	/* A phone's tap targets: the sheet's rows at 44px. */
	.sheet :global(a) {
		min-height: 44px;
	}
	/* Pane's `.p-main` names its shell grid area; here it is the only one. */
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
