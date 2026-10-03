<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { ContextBox } from "@yard/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"context">;
	}

	let { canvas, block }: Props = $props();
</script>

<!-- A group. A tile is a preview of the block inside (a group inside it is one tile); dragged out of the box, and confirmed, it is a block on the canvas again (see `canvasGestures`). -->
<ContextBox
	title={block.title}
	items={canvas.contextItems(block.id)}
	dropActive={canvas.dropTargetId === block.id}
	draggable={!canvas.readOnly}
	onitemclick={(id) => canvas.expand(block.id, id)}
	renaming={canvas.renamingId === block.id}
	onrenamestart={canvas.readOnly ? undefined : () => canvas.startRenaming(block.id)}
	onrename={(title) => canvas.rename(block.id, title)}
/>
