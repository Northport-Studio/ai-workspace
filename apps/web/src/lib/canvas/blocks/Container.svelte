<script lang="ts">
	import { untrack } from "svelte";
	import type { BlockOf } from "@yard/shared/canvas";
	import { ContainerBox } from "@yard/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"container">;
	}

	let { canvas, block }: Props = $props();

	const info = $derived(canvas.host.containerInfo(block.containerId));

	// The project's own canvas is read while this frame is mounted (the canvas only mounts what is near the view)
	// and the runner is there to hand it out. Until it has arrived, and while the runner is offline, the frame
	// lists what the workspace linked into the project instead.
	$effect(() => {
		const slug = block.slug;
		if (!canvas.canWatchProjects) return;
		return untrack(() => canvas.watchProject(slug));
	});
</script>

<!-- Double-click opens the project (see `CanvasState.activate`). A tile dragged out of the frame takes that block into the workspace (see `canvasGestures`). -->
<ContainerBox
	title={block.title}
	status={info?.status ?? "creating"}
	agentText={info?.agentText ?? undefined}
	needsInput={info?.needsInput ?? false}
	additions={info?.additions ?? 0}
	deletions={info?.deletions ?? 0}
	worktrees={info?.worktrees ?? 0}
	linked={canvas.linkedBlocks(block)}
	items={canvas.projectItems(block)}
	itemsNote={canvas.projectNote(block)}
	draggable={!canvas.readOnly && !!canvas.host.takeFromContainer}
	specLine={info?.specLine ?? "Writing spec.md…"}
	selected={canvas.selection.has(block.id)}
	dropActive={canvas.dropTargetId === block.id}
/>
