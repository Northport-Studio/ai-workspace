/** The prototype review dialog's system: the review over one prototype of a canvas. Call while the component starts. */
import { untrack } from "svelte";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import { viewport } from "#lib/state/viewport.svelte.ts";
import { useSession } from "#lib/state/workspace.svelte.ts";
import { PrototypePageState } from "./prototype-page.svelte.ts";

export function prototypeReview(props: () => { canvas: CanvasState; blockId: string }) {
	const session = useSession();
	const canvas = $derived(props().canvas);
	// Made once per prototype: the block itself changes with every comment, and the review keeps what is being written.
	const blockId = $derived(props().blockId);
	const proto = $derived.by(() => {
		const id = blockId;
		const on = canvas;
		return untrack(
			() =>
				new PrototypePageState({ canvas: on, library: null, chats: null }, session, id, {
					screen: () => on.prototypes.screenId,
					show: (screenId) => on.prototypes.showScreen(screenId),
				}),
		);
	});

	return {
		session,
		get proto() { return proto; },
		get phone() { return viewport.phone; },
		/** Escape closes an open comment first, then the dialog. */
		close() {
			if (proto.commentsOf || proto.pin || proto.newPin) proto.closePopovers();
			else canvas.prototypes.close();
		},
	};
}
