<script lang="ts">
	import type { BlockOf } from "@horus/shared/canvas";
	import { ContainerBox } from "@horus/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"container">;
	}

	let { canvas, block }: Props = $props();

	const info = $derived(canvas.host.containerInfo(block.containerId));
</script>

<!-- Double-click opens the container (see `CanvasState.activate`). -->
<ContainerBox
	title={block.title}
	status={info?.status ?? "creating"}
	agentText={info?.agentText ?? undefined}
	needsInput={info?.needsInput ?? false}
	additions={info?.additions ?? 0}
	deletions={info?.deletions ?? 0}
	worktrees={info?.worktrees ?? 0}
	linked={canvas.linkedBlocks(block)}
	specLine={info?.specLine ?? "Writing spec.md…"}
	selected={canvas.selection.has(block.id)}
	dropActive={canvas.dropTargetId === block.id}
/>
