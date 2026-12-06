<script lang="ts">
	/*
	 * A goal block from before Goals were removed: shown as "Goal (removed)" with the sentence it last knew. Nothing is
	 * read from the API any more.
	 */
	import type { BlockOf } from "@yard/shared/canvas";
	import { GoalBlock } from "@yard/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"goal">;
		/** Drawn to be picked from (a dialog's copy of the board): nothing on it can be pressed. */
		preview?: boolean;
	}

	let { canvas, block, preview = false }: Props = $props();
</script>

<GoalBlock
	title={block.title}
	onmore={preview || canvas.readOnly
		? undefined
		: (anchor) => {
				canvas.select([block.id]);
				canvas.runAction(block.id, "more", anchor);
			}}
/>
