<script lang="ts">
	/*
	 * A prototype opened on a board or in a project: the same review as its page in the library (`PrototypeReviewBody`),
	 * in a dialog over the canvas. Its screens, comments, pins and rounds are the block's, live for everyone. On a board
	 * the head offers Refine, Start work and Write spec; in a project, Refine (the project's agent makes the round).
	 * Escape closes an open comment first, then the dialog.
	 */
	import type { BlockOf } from "@yard/shared/canvas";
	import { Icon, IconButton, Modal } from "@yard/shared/ui";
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
		<div class="flex h-12 flex-none items-center gap-2 border-b border-line px-4" data-prototype-review-head>
			<Icon name="layers" size={16} class="flex-none text-fg-muted" />
			<span class="min-w-0 flex-1 truncate text-small text-fg-muted">{board ? "On this board" : "Made in this project"} · {proto.title}</span>
			<span class="flex flex-none" data-prototype-review-close><IconButton label="Close the review" size={review.phone ? 44 : 32} onclick={() => prototypes.close()}><Icon name="close" size={16} /></IconButton></span>
		</div>
		<div class="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-prototype-page={block.id} data-prototype-scroll>
			<PrototypeReviewBody
				{session}
				{proto}
				phone={review.phone}
				actions={{
					onrefine: proto.canEdit ? () => proto.refineNow() : undefined,
					onfiles: proto.onfiles ?? undefined,
					onstart: board ? () => proto.startWork() : undefined,
					onspec: board ? () => proto.writeSpec() : undefined,
				}}
				onchat={() => proto.showChat()}
			/>
		</div>
	</div>
</Modal>
