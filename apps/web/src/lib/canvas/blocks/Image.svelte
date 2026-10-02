<script lang="ts">
	import type { BlockOf } from "@horus/shared/canvas";
	import { ImageBlock } from "@horus/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"image">;
	}

	let { canvas, block }: Props = $props();

	/** Padding, border, gap and the file-name line around the picture. */
	const CHROME = 39;

	const src = $derived(block.file && !block.uploading ? canvas.host.fileUrl(block.file) : undefined);
	// A resized image block has a height; the picture takes what the frame leaves.
	const boxHeight = $derived(canvas.resizing?.id === block.id ? canvas.resizing.h : block.h);
	const height = $derived(boxHeight === undefined ? undefined : Math.max(40, Math.round(boxHeight - CHROME)));
</script>

<ImageBlock name={block.title} {src} uploading={!!block.uploading} progress={canvas.uploads.get(block.id) ?? 0} {height} />
