<script lang="ts">
	import { ROUND_COMMENTS, type BlockOf } from "@yard/shared/canvas";
	import { PrototypeBlock } from "@yard/shared/ui";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"prototype">;
		/** Drawn to be picked from (a dialog's copy of the board): nothing on it can be pressed. */
		preview?: boolean;
	}

	let { canvas, block, preview = false }: Props = $props();

	const prototypes = $derived(canvas.prototypes);
	const view = $derived(prototypes.view(block));
	const board = $derived(!canvas.host.container);
	const canEdit = $derived(prototypes.canEdit && !preview);
</script>

<PrototypeBlock
	title={view.title}
	round={view.round}
	screens={view.screens}
	folder={view.folder}
	comments={view.comments}
	refine={view.refine}
	working={view.working}
	asking={view.asking}
	request={view.request}
	error={view.error}
	rounds={view.rounds}
	changed={view.changed}
	roundComments={view.roundComments}
	selected={view.selected}
	busy={view.busy}
	{canEdit}
	onopen={preview ? undefined : (screenId) => (screenId ? prototypes.open(block.id, screenId) : canvas.expand(block.id))}
	onselect={preview ? undefined : (screenId) => prototypes.toggleScreen(block, screenId)}
	onrefine={() => void prototypes.refine(block)}
	onspec={board ? () => prototypes.createSpec(block) : undefined}
	onstart={board ? () => prototypes.startWork(block) : undefined}
	onlog={preview || !board ? undefined : () => prototypes.openLog(block)}
	onanswer={preview || !board ? undefined : () => prototypes.openLog(block)}
	onstop={board ? () => void canvas.blockChats.stop(block.id) : undefined}
	onfolder={preview || !canvas.host.fileHref ? undefined : () => prototypes.openFolder(block)}
	onretry={board ? () => void prototypes.retry(block) : undefined}
	onround={preview ? undefined : (round) => prototypes.open(block.id, undefined, { round })}
	onchanges={preview ? undefined : () => prototypes.open(block.id, undefined, { mode: "side" })}
	oncommentround={preview ? undefined : () => prototypes.open(block.id, ROUND_COMMENTS)}
/>
