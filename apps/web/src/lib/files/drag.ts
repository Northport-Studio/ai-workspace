/** A file of one of the file trees: which root it is under and its path there. */
import type { CodeRoot } from "#lib/code/roots.ts";

export interface FileRef {
	root: CodeRoot;
	path: string;
}
