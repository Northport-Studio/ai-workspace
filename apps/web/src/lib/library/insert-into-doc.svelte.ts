/**
 * "Insert into a doc" outside the canvas: the same flow as a prototype's review (`DocInsert`: straight into the doc
 * last opened in the project, else the project's docs to pick from), putting the thing in as a reference card of the
 * doc (`[[object:obj_…]]` for a run, `[[conversation-message:…]]` for a message, `[[file:…]]` for a file). The page
 * says what is shown and where a doc opens; `InsertIntoDoc.svelte` is the button and the picker.
 */
import { isWorkspacePath } from "@yard/shared/doc";
import { lastDocOf } from "./last-doc.ts";
import { DocInsert, type DocChoice, type DocInsertDeps, type DocRef } from "#lib/prototypes/doc-insert.svelte.ts";
import { placeRefInLiveDoc, projectDocs } from "#lib/prototypes/doc-insert-live.ts";

export type { DocRef };

/** What is being inserted, and where: null while either is not known. */
export interface InsertTarget {
	projectId: string;
	ref: DocRef;
}

export interface InsertIntoDocOpts {
	target: () => InsertTarget | null;
	/** Opens the doc's page (the toast's Open). */
	open: (doc: DocChoice) => void;
	toast: DocInsertDeps["toast"];
	/** The reading and writing; the live docs in the app. */
	io?: Pick<DocInsertDeps, "docs" | "lastDoc"> & { place: (projectId: string, docId: string, ref: DocRef) => ReturnType<DocInsertDeps["place"]> };
}

const LIVE = { docs: projectDocs, lastDoc: (id: string) => lastDocOf(id), place: placeRefInLiveDoc };

/** A `DocInsert` for something that is not a block of the canvas. */
export function insertIntoDoc(opts: InsertIntoDocOpts): DocInsert {
	const io = opts.io ?? LIVE;
	return new DocInsert({
		project: () => opts.target()?.projectId ?? null,
		docs: io.docs,
		lastDoc: io.lastDoc,
		place: async (projectId, docId) => {
			const target = opts.target();
			return target && target.projectId === projectId ? io.place(projectId, docId, target.ref) : "failed";
		},
		title: () => opts.target()?.ref.title ?? "",
		toast: opts.toast,
		open: opts.open,
	});
}

/**
 * A file of the project as a doc's card: a picture as `image`, anything else as `file`, by its workspace path. Null
 * for a folder or an object's bundle (they open as themselves), a path a reference may not hold, or no project.
 */
export function fileRef(projectId: string | null, row: { path: string; name: string; dir: boolean } | null, image = false): InsertTarget | null {
	if (!projectId || !row || row.dir || !isWorkspacePath(row.path)) return null;
	return { projectId, ref: { kind: image ? "image" : "file", target: row.path, title: row.name } };
}

/** A run as a doc's card: the run's object, by its title. Null for a run with no object or no project. */
export function runRef(run: { title: string; number: number; projectId: string | null }, objectId: string | null, label?: string): InsertTarget | null {
	if (!run.projectId || !objectId || !/^obj_[A-Za-z0-9_-]{1,124}$/.test(objectId)) return null;
	const name = label ?? `Run #${run.number}`;
	return { projectId: run.projectId, ref: { kind: "object", target: objectId, title: run.title ? `${name}: ${run.title}` : name } };
}
