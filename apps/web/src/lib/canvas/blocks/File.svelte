<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { FilePreviewBlock } from "@yard/shared/ui";
	import { useFilePreview } from "#lib/files/use-preview.svelte.ts";
	import { formatBytes } from "@yard/shared";
	import { fileKind, type CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"file">;
	}

	let { canvas, block }: Props = $props();

	// With its preview turned off the file is not even read.
	const preview = useFilePreview(() => ({ canvas, file: block.file && !block.uploading && block.preview !== false ? block.file : null, name: block.title, mime: block.mime }));
</script>

<!-- The preview is read once the block comes near the screen. -->
<div class="contents" data-file-kind={preview.kind}>
	<div class="h-full" use:preview.observe>
		<FilePreviewBlock
			name={block.title}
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
	</div>
</div>
