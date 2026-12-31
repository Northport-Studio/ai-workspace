<!--
	An item's "Canvas" tab (A51): the canvas of the item's container, the same board the Canvas app draws.
	Stateless: the item page makes `canvasPage(() => ({ …, target: { container: item.containerId } }))` and passes it.
	w7-items mounts this as the item's tab.
-->
<script lang="ts">
	import { EmptyState, Skeleton } from "@yard/shared/ui";
	import StartWorkDialog from "#lib/project/StartWorkDialog.svelte";
	import WorkspaceCanvas from "./WorkspaceCanvas.svelte";
	import type { CanvasPage } from "./canvas-page.svelte.ts";

	interface Props {
		page: CanvasPage;
		phone: boolean;
		narrow: boolean;
	}

	let { page, phone, narrow }: Props = $props();
</script>

<div class="item-canvas" data-item-canvas>
	{#if page.error}
		<EmptyState title="The canvas could not be opened" icon="triangle-alert">{page.error}</EmptyState>
	{:else if page.missing}
		<EmptyState title="No canvas yet" icon="layout-dashboard">This item has no canvas of its own. Notes, pictures and blocks put on it show here.</EmptyState>
	{:else if page.waiting}
		<EmptyState title="The project's computer is not on" icon="cloud-off">The canvas opens once the runner that keeps this project is back.</EmptyState>
	{:else if page.canvas}
		<WorkspaceCanvas canvas={page.canvas} {phone} {narrow} />
		{#if page.session}
			<!-- "Create spec →" on this canvas starts work as the project canvas does. -->
			<StartWorkDialog dialog={page.session.startWork} />
		{/if}
	{:else}
		<div class="wait" aria-busy="true"><Skeleton width="100%" height="100%" /></div>
	{/if}
</div>

<style>
	.item-canvas {
		position: relative;
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 320px;
	}
	.wait {
		flex: 1;
		padding: 16px;
	}
</style>
