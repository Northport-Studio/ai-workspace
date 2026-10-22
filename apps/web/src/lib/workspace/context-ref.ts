/** A block of some tab as a context names it: the context picker's entries, and the blocks a project or a chat reads. */
import { contextual, type Block } from "@yard/shared/canvas";
import type { WorkRef } from "@yard/shared/ui";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

export interface ContextRef {
	id: string;
	/** The tab it is on; null for the first tab. */
	sheetId: string | null;
	type: Block["type"];
	title: string;
	/** The repository a repo or code block stands for. */
	repoId?: string;
}

/** A block as a context entry, called what its tab calls it. */
export function contextRef(block: Block, sheetId: string | null, title: string): ContextRef {
	return { id: block.id, sheetId, type: block.type, title: title || "Untitled", ...(block.type === "repo" || block.type === "code" ? { repoId: block.repoId } : {}) };
}

/** The selected blocks of the board on screen as context entries. */
export function selectionRefs(session: WorkspaceSession): ContextRef[] {
	return session.selection.filter(contextual).map((block) => contextRef(block, session.sheetId, session.titleOf(block)));
}

/** A context entry as a chip of the work composer: a prototype block is a prototype, any other a block. */
export function workRef(ref: ContextRef): WorkRef {
	return { kind: ref.type === "prototype" ? "prototype" : "block", id: ref.id, label: ref.title, sheetId: ref.sheetId, blockType: ref.type, ...(ref.repoId ? { repoId: ref.repoId } : {}) };
}

/** A chip of a block or prototype as a context entry (what the block pickers answer); null for anything else. */
export function contextRefOf(ref: WorkRef): ContextRef | null {
	if (ref.kind !== "block" && ref.kind !== "prototype") return null;
	return { id: ref.id, sheetId: ref.sheetId ?? null, type: (ref.blockType ?? (ref.kind === "prototype" ? "prototype" : "note")) as Block["type"], title: ref.label, ...(ref.repoId ? { repoId: ref.repoId } : {}) };
}
