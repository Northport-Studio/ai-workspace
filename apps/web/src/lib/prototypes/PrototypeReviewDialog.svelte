<script lang="ts">
	/*
	 * A prototype opened on a board or in a project: the same review as its page in the library (`PrototypeReviewBody`),
	 * in a dialog over the canvas. Its screens, comments, pins and rounds are the block's, live for everyone. On a board
	 * the head offers Refine, Start work and Write spec; in a project, Refine (the project's agent makes the round).
	 * Escape closes an open comment first, then the dialog.
	 */
	import type { BlockOf } from "@yard/shared/canvas";
	import { Modal, WindowHeader } from "@yard/shared/ui";
	import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import { prototypeReview } from "./prototype-review.svelte.ts";
	import PrototypeReviewBody from "./PrototypeReviewBody.svelte";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"prototype">;
	}

	let { canvas, block }: Props = $props();

	const review = prototypeReview(() => ({ canvas, blockId: block.id }));
	const session = review.session;
	const prototypes = $derived(canvas.prototypes);
	const board = $derived(!canvas.host.container);
	const proto = $derived(review.proto);
	const close = () => review.close();
</script>

<Modal width={1080} height={760} label="Prototype review" sheet onclose={close} data-prototype-review={review.phone ? "narrow" : "wide"} data-prototype-pane={block.id}>
	<div class="flex h-full min-h-0 flex-col overflow-hidden">
		<div class="contents" data-prototype-review-head>
			<WindowHeader icon="layers" title={proto.title} subtitle={board ? "On this board" : "Made in this project"} size={review.phone ? "lg" : "md"} onclose={() => prototypes.close()} />
		</div>
		<div class="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-prototype-page={block.id} data-prototype-scroll>
			<PrototypeReviewBody
				{session}
				{proto}
				phone={review.phone}
				actions={{
					onrefine: proto.canEdit ? () => proto.refineNow() : undefined,
					oninsert: proto.docInsert ? () => proto.insert() : undefined,
					onfiles: proto.onfiles ?? undefined,
					onstart: board ? () => proto.startWork() : undefined,
					onspec: board ? () => proto.writeSpec() : undefined,
				}}
				onchat={() => proto.showChat()}
			/>
		</div>
	</div>
</Modal>
