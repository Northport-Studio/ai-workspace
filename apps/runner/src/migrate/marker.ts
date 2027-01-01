/**
 * A migration's marker: the file whose presence says a layout is done. It is written last, after every move, so a
 * crash leaves no marker and the next run finishes the job (see `runMigration`). Read and written through the path
 * jail: a project home's marker sits in a directory its user controls.
 */
import { lstatSync } from "node:fs";
import { assertEntryUnderRoot } from "../fs/jail.ts";
import { safeReadText, safeRemove, safeWrite } from "../fs/safe.ts";

export interface Marker {
	/** Where it is, for messages. */
	readonly path: string;
	exists(): boolean;
	read(): string | null;
	write(): void;
	remove(): void;
}

/** True when `rel` names an entry under `root` (a file, a directory or a link), without following the entry itself. */
export function entryExists(root: string, rel: string): boolean {
	try {
		lstatSync(assertEntryUnderRoot(root, rel));
		return true;
	} catch {
		return false;
	}
}

/** A marker file `rel` under `root`; `content` is called when it is written. */
export function fileMarker(root: string, rel: string, content: () => string): Marker {
	return {
		path: `${root}/${rel}`,
		exists: () => entryExists(root, rel),
		read: () => safeReadText(root, rel),
		write: () => {
			safeWrite(root, rel, content(), 0o644);
		},
		remove: () => safeRemove(root, rel),
	};
}

/** Layout v2's marker in a project home: `.yard/layout.json`, `{"v":2,"migratedAt":…,"from":1}`. */
export const LAYOUT_MARKER = ".yard/layout.json";

export function layoutV2Marker(home: string, now: () => Date = () => new Date()): Marker {
	return fileMarker(home, LAYOUT_MARKER, () => `${JSON.stringify({ v: 2, migratedAt: now().toISOString(), from: 1 })}\n`);
}
