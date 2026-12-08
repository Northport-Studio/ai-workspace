<script lang="ts">
	/*
	 * A canvas placed in a doc: one row until it is expanded, then its quick view in place, or full screen over the page
	 * (Esc closes it). Mounted by `page-views.svelte.ts`; the quick view is made only while it is on screen.
	 */
	import { untrack } from "svelte";
	import { DocEmbed, ExpandShell, type DocEmbedData } from "@yard/shared/ui";
	import CanvasPreview from "#lib/canvas/CanvasPreview.svelte";
	import type { CanvasPreviewState } from "#lib/canvas/canvas-preview.svelte.ts";

	interface Props {
		data: DocEmbedData;
		onopen?: () => void;
		collapsed: boolean;
		ontoggle?: (collapsed: boolean) => void;
		/** A quick view of the canvas; absent where the canvas cannot be shown (a missing one). */
		preview?: () => CanvasPreviewState;
		oncount?: (count: number) => void;
	}

	let { data, onopen, collapsed, ontoggle, preview, oncount }: Props = $props();

	let full = $state(false); // ui-state: the canvas is shown full screen
	/** Folded but shown full screen: the quick view is still needed for the overlay. */
	const shown = $derived(!!preview && data.kind === "canvas" && (!collapsed || full));
	let view = $state.raw<CanvasPreviewState | null>(null);
	// One quick view per canvas while it is shown: the node redraws often, the view is not made again for that.
	const canvasId = $derived(data.id);
	$effect(() => {
		void canvasId;
		if (!shown) return;
		const made = untrack(() => preview?.());
		if (!made) return;
		view = made;
		return () => {
			made.destroy();
			if (view === made) view = null;
		};
	});
</script>

{#snippet quick()}
	{#if view && !full}<CanvasPreview preview={view} {oncount} />{/if}
{/snippet}

<DocEmbed {data} size="full" {onopen} {collapsed} {ontoggle} preview={view && !full ? quick : undefined} onfullscreen={preview && data.kind === "canvas" ? () => (full = true) : undefined} />

{#if full && view}
	<ExpandShell kind={data.label} title={data.title} oncollapse={() => (full = false)} data-canvas-fullscreen={data.id}>
		<div class="min-h-0 flex-1"><CanvasPreview preview={view} {oncount} /></div>
	</ExpandShell>
{/if}
