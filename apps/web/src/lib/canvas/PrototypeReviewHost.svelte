<script lang="ts">
	/*
	 * The opened review of one prototype: `PrototypeReview` fed from the canvas's `PrototypeBlocks`. Used over a board
	 * (`BoardPrototypes`) and in a project ("Made by this project", `ProjectPrototypes`).
	 */
	import { ROUND_COMMENTS, type BlockOf } from "@yard/shared/canvas";
	import { PrototypeReview } from "@yard/shared/ui";
	import type { CanvasState } from "./canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"prototype">;
		/** `narrow`: one column (a phone). */
		variant?: "wide" | "narrow";
	}

	let { canvas, block, variant = "wide" }: Props = $props();

	const prototypes = $derived(canvas.prototypes);
	const view = $derived(prototypes.reviewView(block));
	const board = $derived(!canvas.host.container);
</script>

<PrototypeReview
	{variant}
	title={view.title}
	rounds={view.rounds}
	round={view.round}
	current={view.current}
	screens={view.screens}
	screenId={view.screenId}
	comments={view.comments}
	history={view.history}
	total={view.total}
	refine={view.refine}
	working={view.working}
	asking={view.asking}
	busy={view.busy}
	canEdit={prototypes.canEdit}
	draft={prototypes.draft}
	editing={prototypes.editing}
	onround={(round) => prototypes.showRound(round)}
	onscreen={(id) => prototypes.showScreen(id)}
	ondraft={(text) => (prototypes.draft = text)}
	oncomment={() => prototypes.comment()}
	onedit={(id) => prototypes.edit(id)}
	oneditdraft={(text) => prototypes.setEditing(text)}
	onsave={() => prototypes.save()}
	oncanceledit={() => (prototypes.editing = null)}
	ondelete={(id) => prototypes.remove(id)}
	onfiles={canvas.host.fileHref ? () => prototypes.openFolder(block, view.round) : undefined}
	onrefine={() => void prototypes.refine(block)}
	onspec={board ? () => prototypes.createSpec(block) : undefined}
	onstart={board ? () => prototypes.startWork(block) : undefined}
	onlog={board ? () => prototypes.openLog(block) : undefined}
	onanswer={board ? () => prototypes.openLog(block) : undefined}
	onclose={() => prototypes.close()}
	rail={view.rail}
	next={view.next}
	todaySrc={view.todaySrc}
	view={prototypes.mode}
	onview={(mode) => (prototypes.mode = mode)}
	against={prototypes.against}
	onagainst={(against) => (prototypes.against = against)}
	notes={view.notes}
	areas={view.areas}
	pending={prototypes.pin}
	onpick={(x, y) => prototypes.pinAt(x, y)}
	onunpin={() => (prototypes.pin = null)}
	whole={view.whole}
	onwhole={() => prototypes.showScreen(ROUND_COMMENTS)}
	roundComments={view.roundComments}
	roundDraft={prototypes.roundDraft}
	onrounddraft={(text) => (prototypes.roundDraft = text)}
	oncommentround={() => prototypes.commentRound()}
/>
