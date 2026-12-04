/**
 * The row actions of a found thing, the same in Search and in Files: open it, show what it links to and its comments,
 * copy a reference to it (pasted into a doc, a message or a comment it becomes a mention), and, for a file, download
 * it. Each list adds its own after these (Files: pin, select, delete).
 */
import type { SearchResult } from "@yard/shared/contract";

export type ResultActionId = "open" | "linked" | "copy-link" | "download";

export interface ResultAction {
	id: ResultActionId;
	label: string;
}

/** The actions a row offers, in menu order. */
export function resultActions(result: Pick<SearchResult, "ref">): ResultAction[] {
	const actions: ResultAction[] = [
		{ id: "open", label: "Open" },
		{ id: "linked", label: "Linked and comments" },
		{ id: "copy-link", label: "Copy link" },
	];
	if (filePathOf(result)) actions.push({ id: "download", label: "Download" });
	return actions;
}

/** The workspace path of a file row (`file:<path>`), else null. */
export function filePathOf(result: Pick<SearchResult, "ref">): string | null {
	return result.ref.startsWith("file:") ? result.ref.slice("file:".length) || null : null;
}

/** The reference a row copies: `[[kind:target]](title)`, the grammar docs and messages mention things with. */
export function referenceOf(result: Pick<SearchResult, "ref" | "title">): string {
	const label = (result.title || "Untitled").replace(/[[\]()]/g, "");
	return `[[${result.ref}]](${label})`;
}
