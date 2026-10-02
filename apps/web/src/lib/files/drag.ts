/** A file row being dragged out of a tree: which root it is under and its path there. */
import type { CodeRoot } from "#lib/code/roots.ts";

/** The drag type the canvas listens for. Lower case: browsers fold types. */
export const FILE_DRAG_TYPE = "application/x-yard-file";

export interface FileRef {
	root: CodeRoot;
	path: string;
}

export function setFileDrag(event: DragEvent, ref: FileRef): void {
	const data = event.dataTransfer;
	if (!data) return;
	data.setData(FILE_DRAG_TYPE, JSON.stringify(ref));
	data.setData("text/plain", ref.path);
	data.effectAllowed = "copy";
}

/** What a drop carried, or null when it is not a file row (or not one this app wrote). */
export function readFileDrag(payload: string): FileRef | null {
	try {
		const value = JSON.parse(payload) as Partial<FileRef> | null;
		const scope = value?.root?.scope;
		if (!value || typeof value.path !== "string" || !value.path || (scope !== "workspace" && scope !== "container" && scope !== "worktree" && scope !== "repo")) return null;
		const { container, repo } = value.root!;
		return { root: { scope, ...(typeof container === "string" ? { container } : {}), ...(typeof repo === "string" ? { repo } : {}) }, path: value.path };
	} catch {
		return null;
	}
}
