<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { FileAttachmentBlock, ImageBlock } from "@yard/shared/ui";
	import { localImageSrc } from "#lib/files/local-image.svelte.ts";
	import { fileKind, type CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"image">;
	}

	let { canvas, block }: Props = $props();

	const src = $derived(block.file && !block.uploading && block.preview !== false ? localImageSrc(canvas.host.fileUrl(block.file)) : undefined);
</script>

<!-- A resized image block has a height: the picture takes what the frame leaves and is scaled to fit. -->
{#if block.preview === false && !block.uploading}
	<!-- Its preview turned off: the picture is not loaded, only what it is and where. -->
	<FileAttachmentBlock name={block.title} size="" type={fileKind(block.title)} path={block.file} />
{:else}
<ImageBlock name={block.title} {src} uploading={!!block.uploading} progress={canvas.uploads.get(block.id) ?? 0} fill={canvas.fixedHeight(block) !== undefined} />
{/if}
