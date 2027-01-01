/** A block of some tab as a chip names it: what the context dialog picks, and the blocks a project or a chat reads. */
import type { Block } from "@yard/shared/canvas";
import type { WorkRef } from "@yard/shared/ui";

/** A block as a chip, with its tab (null: the first tab), called what its tab calls it: a prototype block is a prototype. */
export function blockRef(block: Block, sheetId: string | null, title: string): WorkRef {
	return { kind: block.type === "prototype" ? "prototype" : "block", id: block.id, label: title || "Untitled", sheetId, blockType: block.type, ...(block.type === "repo" || block.type === "code" ? { repoId: block.repoId } : {}) };
}
