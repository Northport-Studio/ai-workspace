<script lang="ts">
	import type { BlockOf } from "@horus/shared/canvas";
	import { FileBlock } from "@horus/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"code">;
	}

	let { canvas, block }: Props = $props();

	const repo = $derived(canvas.byId.get(block.repoBlockId));
</script>

<!-- The excerpt itself is loaded once repositories can be read. -->
<FileBlock path={block.path} repo={repo?.type === "repo" ? repo.title : "repo"} lines={[]} />
