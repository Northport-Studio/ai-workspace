/**
 * What Files tells Ask it is looking at (A15): the selected files and folders (`file:<path>`), or the open folder when
 * nothing is selected. The route writes these to `askContext` under `files.selection`.
 */
import type { AskChip } from "#lib/ask/ask-context.svelte.ts";

export const FILES_ASK_SOURCE = "files.selection";

/** At most this many chips: past it the panel says "and N more" through the last chip's label. */
export const FILES_ASK_MAX = 5;

const nameOf = (path: string) => path.replace(/\/+$/, "").split("/").pop() || path;

export function filesAskChips(selected: readonly { path: string; dir?: boolean }[], folder: string | null, max = FILES_ASK_MAX): AskChip[] {
	if (!selected.length) return folder ? [{ ref: `file:${folder.replace(/\/+$/, "")}`, label: nameOf(folder), icon: "folder" }] : [];
	const chips: AskChip[] = selected.slice(0, max).map((row) => ({ ref: `file:${row.path}`, label: nameOf(row.path), icon: row.dir ? "folder" : "file" }));
	const more = selected.length - max;
	if (more > 0) chips[chips.length - 1] = { ...chips[chips.length - 1]!, label: `${chips[chips.length - 1]!.label} and ${more} more` };
	return chips;
}
