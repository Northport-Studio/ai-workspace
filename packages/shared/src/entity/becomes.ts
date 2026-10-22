/**
 * What a thing becomes when it is dropped: a block on a canvas, a node in a doc, an entry among a project's files,
 * a chip in a composer. Each kind's `becomes` part holds these; the drag layer (`ui/dnd`) turns a `DragItem` into
 * an `EntityRef` and asks its kind. A kind with an address (`href`) becomes a link wherever nothing better fits.
 */
import type { Reference } from "../doc/schema.ts";
import { referenceOfEntity } from "./adapters.ts";
import type { EntityRef } from "./ref.ts";

/** What a thing becomes on a canvas: a block of `type` with these fields (the canvas adds geometry). */
export interface CanvasBlockDraft {
	type: string;
	fields: Record<string, unknown>;
}

/** What a thing becomes in a doc: a node of `node` with attributes. */
export interface DocNodeDraft {
	node: string;
	attrs: Record<string, unknown>;
}

/** What a thing becomes among a project's, prototype's or investigation's files. */
export interface FileEntryDraft {
	name: string;
	/** A path under the workspace, when the thing is a file already. */
	path?: string;
	/** The address to keep as a link, when it is not a file. */
	href?: string;
}

export interface DocNodeContext {
	/** The document the doc is kept in (null: the workspace's own): a block of it is placed, anything else is a link card. */
	sheetId?: string | null;
	/** A repository's directory name, which doc references use. */
	slugOf?: (repoId: string) => string | undefined;
}

export interface Becomes {
	canvasBlock?(ref: EntityRef): CanvasBlockDraft | null;
	docNode?(ref: EntityRef, context?: DocNodeContext): DocNodeDraft | null;
	file?(ref: EntityRef): FileEntryDraft | null;
	/** The chip or mention a composer shows. */
	chip?(ref: EntityRef): { label: string; mention: string } | null;
}

const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
const webHref = (ref: EntityRef): string | null => (ref.href && /^https?:\/\//i.test(ref.href) ? ref.href : null);
const chip = (ref: EntityRef) => ({ label: ref.label ?? ref.id, mention: `@${ref.label ?? ref.id}` });
const reference = (attrs: Reference): DocNodeDraft => ({ node: "reference", attrs: { ...attrs } });

/** What a thing with an address does: a link block, a reference by id in a doc (a link from elsewhere), a link file. */
export const linked: Becomes = {
	canvasBlock: (ref) => {
		const url = webHref(ref);
		return url ? { type: "link", fields: { url, title: ref.label ?? "" } } : null;
	},
	docNode: (ref, context) => {
		const placeable = ref.kind === "block" || ref.kind === "prototype";
		// The document the doc is kept in: a block or prototype of it is placed as the block itself.
		const here = ref.scope?.sheetId === undefined || context?.sheetId === undefined || ref.scope.sheetId === context.sheetId;
		if (placeable && here) return reference({ kind: "block", target: ref.id, title: ref.label ?? "" });
		const url = webHref(ref);
		// From another document a block is not here: its address is what still works.
		if (url && !here) return reference({ kind: "link", target: url, title: ref.label ?? "" });
		// Everything else is a live reference to the object by id (a project, a canvas, a branch, a pull request).
		const attrs = referenceOfEntity(ref, context?.slugOf);
		if (attrs && !(placeable && attrs.kind === "block")) return reference(attrs);
		return url ? reference({ kind: "link", target: url, title: ref.label ?? "" }) : null;
	},
	file: (ref) => {
		const href = webHref(ref);
		return href ? { name: ref.label ?? ref.id, href } : null;
	},
	chip,
};

/** The path of a workspace file, or of a file in a repository. */
const filePath = (ref: EntityRef): string | undefined => (ref.repo ? ref.repo.path : ref.id) || undefined;

/**
 * A file becomes a file or image block, a reference that names repo, ref and path, and an entry with its path. A
 * repository's file has no block of its own on a canvas (an excerpt is made from the file's page, with its lines).
 */
export const fileBecomes: Becomes = {
	canvasBlock: (ref) => {
		if (ref.repo) return null;
		const path = filePath(ref);
		if (!path) return null;
		const title = path.split("/").pop() || path;
		return { type: IMAGE.test(path) ? "image" : "file", fields: { title, file: path } };
	},
	docNode: (ref, context) => {
		// A file of a repository names repo, ref and path, so the reference stays live.
		if (ref.repo) {
			const attrs = referenceOfEntity(ref, context?.slugOf);
			return attrs ? reference(attrs) : null;
		}
		return ref.id ? reference({ kind: IMAGE.test(ref.id) ? "image" : "file", target: ref.id, title: ref.label ?? "" }) : null;
	},
	file: (ref) => {
		const path = filePath(ref);
		return path ? { name: ref.label ?? path, path } : null;
	},
	chip,
};

/** A web address becomes a link block, a link card and a link among files. */
export const urlBecomes: Becomes = {
	canvasBlock: (ref) => ({ type: "link", fields: { url: ref.id, title: "" } }),
	docNode: (ref) => reference({ kind: "link", target: ref.id, title: "" }),
	file: (ref) => ({ name: ref.label ?? ref.id, href: ref.id }),
	chip,
};
