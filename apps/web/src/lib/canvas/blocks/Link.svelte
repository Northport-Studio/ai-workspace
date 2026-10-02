<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { LinkBlock } from "@yard/shared/ui";
	import { displayUrl, type CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"link">;
	}

	let { canvas, block }: Props = $props();
</script>

<!-- Double-click opens the address in a new tab (see `CanvasState.activate`). -->
<LinkBlock title={block.title} url={displayUrl(block.url)} site={block.site} description={block.description} image={block.image} loading={canvas.previewing.has(block.id)} />
