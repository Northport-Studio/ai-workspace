/**
 * A file of the workspace's folder that is really something the app shows on a page of its own: a doc's Markdown
 * (`docs/<prefix>-<title>.md`, or under `sheets/<id>/`) opens as the doc, a prototype's folder (`prototypes/<slug>/…`)
 * as the prototype. Files opens these there, and the file itself only when asked (`&raw`). Anything else (an upload,
 * what an agent wrote, a repository's file) is a file and opens in Files.
 */
import { docFilePrefix, docSlugs, type DocMeta } from "@yard/shared/canvas";
import { entityOfPath } from "@yard/shared/entity";

interface LibraryDoc {
	id: string;
	title: string;
	untitled?: boolean;
	sheetId: string | null;
}

interface LibraryPrototype {
	id: string;
	title: string;
	/** Its current picture, from the home: `prototypes/<slug>/round-2/shots/home.png`. */
	image: string | null;
	sheetId: string | null;
}

export interface FileView {
	kind: "doc" | "prototype";
	href: string;
	/** `Doc “Launch plan”`. */
	label: string;
}

export interface FileViewHrefs {
	doc(id: string, sheetId: string | null): string;
	prototype(id: string, sheetId: string | null): string;
}

/** The page a file of the workspace's folder opens on, or null when it is a plain file. */
export function viewOfPath(path: string, library: { docs: readonly LibraryDoc[]; prototypes: readonly LibraryPrototype[] }, hrefs: FileViewHrefs): FileView | null {
	const ref = entityOfPath(path, {
		docOfSlug(sheetId, slug) {
			const docs = library.docs.filter((doc) => doc.sheetId === sheetId);
			const exact = docSlugs(docs as unknown as DocMeta[]);
			for (const [id, name] of exact) if (name === slug) return id;
			// Renamed since the file was named: the id's prefix still says which doc it is.
			return docs.find((doc) => slug.startsWith(`${docFilePrefix(doc.id)}-`))?.id;
		},
		prototypeOfDir(dir) {
			const found = library.prototypes.find((row) => row.image?.startsWith(`${dir}/`));
			return found ? { id: found.id, sheetId: found.sheetId } : undefined;
		},
	});
	if (ref.kind === "doc") {
		const doc = library.docs.find((one) => one.id === ref.id)!;
		return { kind: "doc", href: hrefs.doc(doc.id, doc.sheetId), label: `Doc “${doc.untitled || !doc.title ? "Untitled" : doc.title}”` };
	}
	if (ref.kind === "block" && ref.blockType === "prototype") {
		const row = library.prototypes.find((one) => one.id === ref.id)!;
		return { kind: "prototype", href: hrefs.prototype(row.id, row.sheetId), label: `Prototype “${row.title || "Prototype"}”` };
	}
	return null;
}
