<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { integrationInfo } from "@yard/shared/contract";
	import { FilePreviewBlock, GenerationBlock, SourceCaption } from "@yard/shared/ui";
	import { useFilePreview } from "#lib/files/use-preview.svelte.ts";
	import { fileKind, formatBytes, type CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"file">;
	}

	let { canvas, block }: Props = $props();

	const provider = $derived(block.source ? (integrationInfo(block.source.provider)?.name ?? block.source.provider) : null);
	// With its preview turned off the file is not even read.
	const preview = useFilePreview(() => ({ canvas, file: block.file && !block.uploading && block.preview !== false ? block.file : null, name: block.title, mime: block.mime }));
</script>

<!-- A generation still running (or failed) has no file yet: the service, the prompt and how it stands. -->
{#if block.source && provider && !block.file}
	<GenerationBlock {provider} prompt={block.source.prompt} error={block.source.error ?? null} />
{:else}
<!-- The preview is read once the block comes near the screen. -->
<div class="contents" data-file-kind={preview.kind}>
	<div class="relative h-full" use:preview.observe>
		<FilePreviewBlock
			name={block.source ? block.file.split("/").pop()! : block.title}
			size={block.size === undefined ? "" : formatBytes(block.size)}
			type={fileKind(block.title, block.mime)}
			kind={preview.kind}
			src={preview.src}
			text={preview.text}
			fill={canvas.fixedHeight(block) !== undefined}
			offline={canvas.offline}
			uploading={!!block.uploading}
			path={block.file}
			compact={block.preview === false}
			progress={canvas.uploads.get(block.id) ?? 0}
			onretry={() => preview.retry()}
		/>
		{#if block.source && provider}<div class="pointer-events-none absolute top-[44px] right-[12px] left-[12px] flex"><SourceCaption {provider} prompt={block.source.prompt} /></div>{/if}
	</div>
</div>
{/if}
