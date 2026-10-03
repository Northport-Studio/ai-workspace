<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { FilePreviewBlock } from "@yard/shared/ui";
	import { useFilePreview } from "#lib/files/use-preview.svelte.ts";
	import { fileKind, formatBytes, type CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"file">;
	}

	let { canvas, block }: Props = $props();

	const preview = useFilePreview(() => ({ canvas, file: block.file && !block.uploading ? block.file : null, name: block.title, mime: block.mime }));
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
			progress={canvas.uploads.get(block.id) ?? 0}
			onretry={() => preview.retry()}
		/>
	</div>
</div>
