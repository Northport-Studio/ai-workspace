<script lang="ts">
	import type { BlockOf } from "@horus/shared/canvas";
	import { RepoBlock } from "@horus/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"repo">;
	}

	let { canvas, block }: Props = $props();
</script>

<RepoBlock name={block.title} branch={block.branch} highlights={block.highlights.length} worktrees={0} onexplore={() => canvas.openRepo(block.id)} />
