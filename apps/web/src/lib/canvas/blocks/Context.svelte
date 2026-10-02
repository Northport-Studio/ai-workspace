<script lang="ts">
	import type { BlockOf } from "@horus/shared/canvas";
	import { ContextBox } from "@horus/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"context">;
	}

	let { canvas, block }: Props = $props();
</script>

<ContextBox title={block.title} items={canvas.contextItems(block.id)} dropActive={canvas.dropTargetId === block.id} onitemclick={(id) => canvas.expand(block.id, id)} />
