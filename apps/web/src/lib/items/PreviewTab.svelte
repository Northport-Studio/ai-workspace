<script lang="ts">
	/*
	 * The Preview tab (step W17): the item's apps (start, stop, logs; `AppsPanel`) over its open ports, each opening a
	 * preview (`PortsPanel`). Both read and follow the item's box themselves through the systems the page made.
	 */
	import { EmptyState } from "@yard/shared/ui";
	import AppsPanel from "#lib/apps/AppsPanel.svelte";
	import type { AppsView } from "#lib/apps/apps.svelte.ts";
	import PortsPanel from "#lib/container/PortsPanel.svelte";
	import type { ProjectPreviews } from "#lib/container/previews.svelte.ts";

	interface Props {
		apps: AppsView | null;
		previews: ProjectPreviews | null;
		repos: string[];
		readOnly?: boolean;
		runnerOnline?: boolean;
		publishHrefs?: { runners: string; apps?: string } | null;
	}

	let { apps, previews, repos, readOnly = false, runnerOnline = true, publishHrefs = null }: Props = $props();
</script>

<div class="preview" data-item-preview>
	{#if !apps && !previews}
		<EmptyState size="page" class="flex-1" title="No box" icon="app-window">This item has no box of its own, so there is nothing to preview.</EmptyState>
	{:else}
		{#if apps}
			<section class="apps"><AppsPanel view={apps} {repos} {readOnly} /></section>
		{/if}
		{#if previews}
			<section class="ports"><PortsPanel {previews} {runnerOnline} {publishHrefs} /></section>
		{/if}
	{/if}
</div>

<style>
	.preview {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		overflow: auto;
	}
	.apps {
		flex: none;
		border-bottom: 1px solid var(--line);
	}
	.ports {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 360px;
	}
</style>
