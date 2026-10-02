<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { ImageBlock } from "@yard/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"image">;
	}

	let { canvas, block }: Props = $props();

	const src = $derived(block.file && !block.uploading ? canvas.host.fileUrl(block.file) : undefined);
</script>

<!-- A resized image block has a height: the picture takes what the frame leaves and is scaled to fit. -->
<ImageBlock name={block.title} {src} uploading={!!block.uploading} progress={canvas.uploads.get(block.id) ?? 0} fill={canvas.fixedHeight(block) !== undefined} />
