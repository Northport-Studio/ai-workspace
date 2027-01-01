/** A block as a list shows it (its icon) and as a chip of a Context row. */
import type { Block } from "@yard/shared/canvas";
import type { IconName, ProjectContextChip } from "@yard/shared/ui";

/** How a block shows in a list: its icon, by kind. */
export function blockIcon(block: Block): IconName {
	switch (block.type) {
		case "image":
			return "image";
		case "file":
			return "file";
		case "note":
			return "note";
		case "link":
			return "link";
		case "code":
			return "code";
		case "repo":
			return "repo";
		case "prototype":
			return "grid";
		case "spec":
			return "file-text";
		case "container":
			return "layers";
		case "tree":
			return "list";
		case "stat":
			return "table";
		case "goal":
			return "target";
		default:
			return "activity";
	}
}

/** What a context chip says after the name: a repository its branch, everything else its kind. */
const CONTEXT_KIND: Partial<Record<string, string>> = { note: "note", image: "upload", file: "upload", link: "link", code: "code", repo: "repository", prototype: "prototype", spec: "spec", container: "project", tree: "tree", stat: "stat", goal: "goal" };

/** A block as a chip of a Context row (a doc's, a sheet's): its name, its kind, its icon, opening it as a block of `sheetId`. */
export function blockContextChip(block: Block, title: string, sheetId: string | null, removable: boolean): ProjectContextChip {
	const label = title || "Untitled";
	return {
		id: block.id,
		ref: { kind: "block", id: block.id, label, blockType: block.type, scope: { sheetId } },
		label,
		icon: blockIcon(block),
		kind: (block.type === "repo" ? block.branch || CONTEXT_KIND.repo : CONTEXT_KIND[block.type]) ?? block.type,
		removable,
	};
}
