<script lang="ts">
	/*
	 * A goal of the workspace on the board: where it stands, the question it waits on, Pause/Resume, 
	 * project ("Preview") and its page. Read from the API (`session.goals`) and kept live while the block is drawn.
	 */
	import type { BlockOf } from "@yard/shared/canvas";
	import { GoalBlock } from "@yard/shared/ui";
	import { goalBlock } from "./goal-block.svelte.ts";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"goal">;
		/** Drawn to be picked from (a dialog's copy of the board): nothing on it can be pressed. */
		preview?: boolean;
	}

	let { canvas, block, preview = false }: Props = $props();

	const view = goalBlock(() => ({ canvas, block }));
	const data = $derived(view.data);
	const loading = $derived(view.loading);
	const busy = $derived(view.busy);
</script>

<GoalBlock
	goal={data}
	title={block.title}
	{loading}
	canEdit={!preview && !canvas.readOnly && view.canEdit}
	{busy}
	onpause={() => void view.toggle(true)}
	onresume={() => void view.toggle(false)}
	onopen={() => !preview && canvas.openGoal(block.goalId)}
	onmore={preview || canvas.readOnly
		? undefined
		: (anchor) => {
				canvas.select([block.id]);
				canvas.runAction(block.id, "more", anchor);
			}}
/>
