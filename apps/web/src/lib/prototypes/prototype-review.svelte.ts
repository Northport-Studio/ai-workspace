/** The prototype review dialog's system: the review over one prototype of a canvas. Call while the component starts. */
import { untrack } from "svelte";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { docIds } from "@yard/shared/canvas";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import { lastDocOf } from "#lib/library/last-doc.ts";
import { viewport } from "#lib/state/viewport.svelte.ts";
import { useProject } from "#lib/project/project-context.svelte.ts";
import { DocInsert, type DocInsertDeps } from "./doc-insert.svelte.ts";
import { placeInLiveDoc, projectDocs } from "./doc-insert-live.ts";
import { PrototypePageState } from "./prototype-page.svelte.ts";

/**
 * "Insert into a doc" for a prototype of this canvas, or null where a doc could not show it: a doc's embeds read the
 * blocks of the project's own canvas (its first sheet), not another sheet's nor a run's.
 */
function docInsertFor(canvas: CanvasState, blockId: string, toast: DocInsertDeps["toast"]): DocInsert | null {
	const project = canvas.host.workspaceId;
	if (!project || canvas.host.docId !== docIds.workspace(project)) return null;
	const base = `/${page.params.org ?? ""}/${page.params.scope ?? "all"}`;
	const docs = new DocInsert({
		project: () => project,
		docs: projectDocs,
		lastDoc: (id) => lastDocOf(id),
		place: async (id, docId) => {
			const block = canvas.byId.get(blockId);
			return block ? placeInLiveDoc(id, docId, block) : "failed";
		},
		title: () => {
			const block = canvas.byId.get(blockId);
			return block ? canvas.titleOf(block) : "";
		},
		toast,
		open: (doc) => void goto(`${base}/docs/${encodeURIComponent(doc.id)}`),
	});
	void docs.load();
	return docs;
}

export function prototypeReview(props: () => { canvas: CanvasState; blockId: string }) {
	const session = useProject();
	const canvas = $derived(props().canvas);
	// Made once per prototype: the block itself changes with every comment, and the review keeps what is being written.
	const blockId = $derived(props().blockId);
	const proto = $derived.by(() => {
		const id = blockId;
		const on = canvas;
		return untrack(
			() =>
				new PrototypePageState(
					on,
					session,
					id,
					{
						screen: () => on.prototypes.screenId,
						show: (screenId) => on.prototypes.showScreen(screenId),
					},
					docInsertFor(on, id, (text, tone, action) => session.toast(text, tone, action)),
				),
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
