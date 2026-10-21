/**
 * One change kept so that exactly it can be taken back later, whatever happened to the document since: what a toast's
 * Undo does after a bulk delete, when the toolbar's Undo may already stand on newer steps. Later changes by anyone,
 * to the same types too, are not undone; the deleted content is kept from garbage collection until `drop`.
 */
import * as Y from "yjs";
import { edgesMap, blocksMap } from "./ops.ts";
import { docsMap, pageFragment } from "./docs.ts";

export interface TakeBack {
	/** Undoes the change, once: false when it was already taken back or dropped. */
	undo(): boolean;
	/** Lets go of it without undoing. */
	drop(): void;
}

/**
 * Runs `change` (a transaction with `origin`) and records only it on the types of `scope`. Null when `change` says it
 * changed nothing.
 */
export function recordTakeBack(doc: Y.Doc, scope: Y.AbstractType<any>[], origin: unknown, change: () => boolean): TakeBack | null {
	const manager = new Y.UndoManager(scope, { trackedOrigins: new Set([origin]), captureTimeout: 0, doc });
	let changed = false;
	try {
		changed = change();
	} finally {
		// Nothing after the change joins it, not even the undo itself (no redo is kept).
		manager.trackedOrigins.clear();
	}
	if (!changed || manager.undoStack.length === 0) {
		manager.destroy();
		return null;
	}
	let open = true;
	return {
		undo() {
			if (!open) return false;
			open = false;
			const done = manager.undo() !== null;
			manager.destroy();
			return done;
		},
		drop() {
			if (!open) return;
			open = false;
			manager.destroy();
		},
	};
}

/** What deleting these docs changes: the docs' list and their pages. */
export const docsScope = (doc: Y.Doc, docIds: string[]): Y.AbstractType<any>[] => [docsMap(doc), ...docIds.map((id) => pageFragment(doc, id))];

/** What deleting blocks changes: the blocks and their connectors. */
export const blocksScope = (doc: Y.Doc): Y.AbstractType<any>[] => [blocksMap(doc), edgesMap(doc)];
