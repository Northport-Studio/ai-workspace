<script lang="ts">
	import type { BlockOf } from "@horus/shared/canvas";
	import { FileAttachmentBlock } from "@horus/shared/ui";
	import { formatBytes, type CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"file">;
	}

	let { canvas, block }: Props = $props();

	const type = $derived.by(() => {
		const extension = block.title.includes(".") ? block.title.split(".").pop() : "";
		return (extension || block.mime?.split("/").pop() || "file").toUpperCase().slice(0, 8);
	});
</script>

<!-- Double-click downloads it (see `CanvasState.activate`). -->
<FileAttachmentBlock name={block.title} size={formatBytes(block.size)} {type} uploading={!!block.uploading} progress={canvas.uploads.get(block.id) ?? 0} />
