/** A block of some tab as a chip names it: what the context dialog picks, and the blocks a project or a chat reads. */
import { contextual, type Block } from "@yard/shared/canvas";
import { entityOfFlat, type EntityRef } from "@yard/shared/entity";
import type { WorkRef } from "@yard/shared/ui";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

/** A block as a chip, with its tab (null: the first tab), called what its tab calls it: a prototype block is a prototype. */
export function blockRef(block: Block, sheetId: string | null, title: string): WorkRef {
	return { kind: block.type === "prototype" ? "prototype" : "block", id: block.id, label: title || "Untitled", sheetId, blockType: block.type, ...(block.type === "repo" || block.type === "code" ? { repoId: block.repoId } : {}) };
}

/** The selected blocks of the board on screen as chips. */
export function selectionRefs(session: WorkspaceSession): WorkRef[] {
	return session.selection.filter(contextual).map((block) => blockRef(block, session.sheetId, session.titleOf(block)));
}

/** The blocks among chips (what a block picker answers). */
export const blockRefs = (refs: readonly WorkRef[]): WorkRef[] => refs.filter((ref) => ref.kind === "block" || ref.kind === "prototype");

/** A chip as the entity it names: a prototype is its block, and a block's `#part` is left off. */
export const entityOfRef = (ref: WorkRef): EntityRef | null => {
	const [id] = ref.id.split("#");
	return entityOfFlat(ref.kind === "prototype" ? { ...ref, kind: "block", blockType: "prototype", id: id! } : ref.kind === "block" ? { ...ref, id: id! } : ref);
};
