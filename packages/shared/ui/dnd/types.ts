/**
 * The item types the app has today, registered through the same registry a new type uses. A type that has an
 * address (`data.href`, put on the drag by the row that is dragged) becomes a link block, a link card or a link in
 * the files of its target; a file with a path becomes a file or image block.
 */
import { docReferenceOfItem } from "./entity.ts";
import { baseType, type DragItem } from "./item.ts";
import { registerItemType, type ItemTypeDescriptor } from "./registry.ts";

const hrefOf = (item: DragItem): string | null => {
	const href = item.data?.href;
	return typeof href === "string" && /^https?:\/\//i.test(href) ? href : null;
};
const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;

/** What every type with an address does; the type adds its label and icon. */
function linked(type: string, label: string, icon: string): ItemTypeDescriptor {
	return {
		type,
		label,
		icon,
		asCanvasBlock: (item) => {
			const url = hrefOf(item);
			return url ? { type: "link", fields: { url, title: item.label } } : null;
		},
		asDocNode: (item, context) => {
			const block = baseType(item.type) === "block" || item.type === "prototype";
			const sameBoard = !item.source.boardId || !context?.boardId || item.source.boardId === context.boardId;
			// A block or prototype of this board is placed as the block itself.
			if (block && sameBoard) return { node: "reference", attrs: { kind: "block", target: item.id, title: item.label } };
			// Everything else is a live reference to the object by id (a project, a canvas, a branch, a pull request).
			const url = hrefOf(item);
			// From another board a doc or block is not here: its address is what still works.
			if (url && !sameBoard) return { node: "reference", attrs: { kind: "link", target: url, title: item.label } };
			const ref = docReferenceOfItem(item, context?.slugOf);
			if (ref && !(block && ref.kind === "block")) return { node: "reference", attrs: ref };
			return url ? { node: "reference", attrs: { kind: "link", target: url, title: item.label } } : null;
		},
		asFile: (item) => {
			const href = hrefOf(item);
			return href ? { name: item.label, href } : null;
		},
		asRef: (item) => ({ label: item.label, mention: `@${item.label}` }),
	};
}

export const BUILTIN_TYPES: ItemTypeDescriptor[] = [
	linked("doc", "Doc", "file-text"),
	linked("prototype", "Prototype", "square-dashed"),
	linked("project", "Project", "folder"),
	linked("research", "Investigation", "search"),
	linked("canvas", "Canvas", "layout-grid"),
	linked("board", "Board", "board"),
	linked("monitor", "Monitor", "activity"),
	linked("repo", "Repository", "repo"),
	linked("repo-branch", "Branch", "branch"),
	linked("repo-pr", "Pull request", "pull-request"),
	linked("repo-commit", "Commit", "commit"),
	linked("chat", "Chat", "chat"),
	linked("block", "Block", "square"),
	{
		type: "file",
		label: "File",
		icon: "file",
		asCanvasBlock: (item) => {
			const path = item.source.path;
			if (!path) return null;
			const title = path.split("/").pop() || path;
			return IMAGE.test(path) ? { type: "image", fields: { title, file: path } } : { type: "file", fields: { title, file: path } };
		},
		asDocNode: (item, context) => {
			// A file of a repository names repo, ref and path, so the reference stays live.
			if (item.source.repoId) {
				const ref = docReferenceOfItem(item, context?.slugOf);
				if (ref) return { node: "reference", attrs: ref };
			}
			return item.source.path ? { node: "reference", attrs: { kind: IMAGE.test(item.source.path) ? "image" : "file", target: item.source.path, title: item.label } } : null;
		},
		asFile: (item) => (item.source.path ? { name: item.label, path: item.source.path } : null),
		asRef: (item) => ({ label: item.label, mention: `@${item.label}` }),
	},
	{ type: "image", label: "Image", icon: "image", asRef: (item) => ({ label: item.label, mention: `@${item.label}` }) },
	{
		type: "url",
		label: "Link",
		icon: "link",
		asCanvasBlock: (item) => (typeof item.data?.url === "string" ? { type: "link", fields: { url: item.data.url, title: "" } } : null),
		asDocNode: (item) => (typeof item.data?.url === "string" ? { node: "reference", attrs: { kind: "link", target: item.data.url, title: "" } } : null),
		asFile: (item) => (typeof item.data?.url === "string" ? { name: item.label, href: item.data.url } : null),
	},
	{ type: "text", label: "Text", icon: "text" },
];

let registered = false;
/** Registers the built-in types once. Called by the app's setup; tests that start from nothing leave it out. */
export function registerBuiltinItemTypes(): void {
	if (registered) return;
	registered = true;
	for (const descriptor of BUILTIN_TYPES) registerItemType(descriptor);
}


