<script lang="ts">
	/*
	 * A canvas placed in a doc: one row until it is expanded, then its quick view in place, or full screen over the page
	 * (Esc closes it). Mounted by `page-views.svelte.ts`, which makes the quick view only while it is on screen.
	 */
	import { DocEmbed, ExpandShell, type DocEmbedData } from "@yard/shared/ui";
	import CanvasPreview from "#lib/canvas/CanvasPreview.svelte";
	import type { CanvasPreviewState } from "#lib/canvas/canvas-preview.svelte.ts";

	interface Props {
		data: DocEmbedData;
		onopen?: () => void;
		collapsed: boolean;
		ontoggle?: (collapsed: boolean) => void;
		/** The canvas is shown full screen. */
		full: boolean;
		/** Shows it full screen, or not; absent where the canvas cannot be shown (a missing one). */
		onfull?: (full: boolean) => void;
		/** The quick view of the canvas, while it is shown. */
		view: CanvasPreviewState | null;
		oncount?: (count: number) => void;
	}

	let { data, onopen, collapsed, ontoggle, full, onfull, view, oncount }: Props = $props();
</script>

{#snippet quick()}
	{#if view && !full}<CanvasPreview preview={view} {oncount} />{/if}
{/snippet}

<DocEmbed {data} size="full" {onopen} {collapsed} {ontoggle} preview={view && !full ? quick : undefined} onfullscreen={onfull ? () => onfull(true) : undefined} />

{#if full && view}
	<ExpandShell kind={data.label} title={data.title} oncollapse={() => onfull?.(false)} data-canvas-fullscreen={data.id}>
		<div class="min-h-0 flex-1"><CanvasPreview preview={view} {oncount} /></div>
	</ExpandShell>
{/if}
