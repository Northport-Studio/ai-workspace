/**
 * "From the workspace" on a canvas that gathers: the items of the workspace's library it can link, as the reference
 * picker lists them. Only what people keep there (notes, pictures, files, links, code excerpts, prototypes); blocks
 * that stand for something running (a repository, a project, a monitor, a stat) are placed by their own tiles.
 */
import { type Block, fileGroupOf, FILE_GROUP_LABELS, FILE_GROUPS } from "@yard/shared/canvas";
import type { ReferenceCardKind, ReferencePickerItem } from "@yard/shared/ui";

const KIND: Partial<Record<Block["type"], ReferenceCardKind>> = { note: "note", tree: "note", image: "image", file: "file", link: "link", code: "code", prototype: "prototype" };

/** The library's items that can be linked, by group (Uploads first, as the library lists them), newest first in each; `query` narrows by title. */
export function gatherOptions(blocks: readonly Block[], titleOf: (block: Block) => string, linked: ReadonlySet<string>, query = ""): ReferencePickerItem[] {
	const q = query.trim().toLowerCase();
	const order = (block: Block) => FILE_GROUPS.indexOf(fileGroupOf(block)!);
	return blocks
		.filter((block) => !block.archived && KIND[block.type] && fileGroupOf(block) && !("uploading" in block && block.uploading))
		.sort((a, b) => order(a) - order(b) || (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.id.localeCompare(b.id))
		.flatMap((block) => {
			const title = titleOf(block);
			if (q && !title.toLowerCase().includes(q)) return [];
			return [{ id: block.id, kind: KIND[block.type]!, title, group: FILE_GROUP_LABELS[fileGroupOf(block)!], ...(linked.has(block.id) ? { meta: "On this canvas" } : {}) }];
		});
}
