<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { LinkBlock } from "@yard/shared/ui";
	import { displayUrl } from "../canvas.svelte.ts";

	interface Props {
		block: BlockOf<"link">;
	}

	let { block }: Props = $props();
</script>

<!-- Double-click opens the address in a new tab (see `CanvasState.activate`). -->
<LinkBlock title={block.title} url={displayUrl(block.url)} />
