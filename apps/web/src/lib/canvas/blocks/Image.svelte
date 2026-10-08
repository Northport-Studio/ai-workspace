<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { integrationInfo } from "@yard/shared/contract";
	import { FileAttachmentBlock, ImageBlock, SourceCaption } from "@yard/shared/ui";
	import { fileKind, type CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"image">;
	}

	let { canvas, block }: Props = $props();

	const provider = $derived(block.source ? (integrationInfo(block.source.provider)?.name ?? block.source.provider) : null);
	const src = $derived(block.file && !block.uploading && block.preview !== false ? canvas.host.fileUrl(block.file) : undefined);
</script>

<!-- A resized image block has a height: the picture takes what the frame leaves and is scaled to fit. -->
{#if block.preview === false && !block.uploading}
	<!-- Its preview turned off: the picture is not loaded, only what it is and where. -->
	<FileAttachmentBlock name={block.title} size="—" type={fileKind(block.title)} path={block.file} />
{:else if block.source && provider}
	<!-- Made by a connected service: the file's name under the picture, the service and the prompt over it. -->
	<div class="relative h-full">
		<ImageBlock name={block.file.split("/").pop() ?? block.title} {src} uploading={!!block.uploading} progress={canvas.uploads.get(block.id) ?? 0} fill={canvas.fixedHeight(block) !== undefined} />
		<div class="pointer-events-none absolute top-[13px] right-[13px] left-[13px] flex"><SourceCaption {provider} prompt={block.source.prompt} /></div>
	</div>
{:else}
<ImageBlock name={block.title} {src} uploading={!!block.uploading} progress={canvas.uploads.get(block.id) ?? 0} fill={canvas.fixedHeight(block) !== undefined} />
{/if}
