/**
 * What a drop on a conversation becomes: files from the computer are uploaded, a workspace file (a row of Files, a
 * file dragged out of a message) is attached as a copy, and anything else the app lets you drag (a doc, a task, a
 * project, a pull request…) is written into the text as its reference, which the message shows as a chip and a card.
 * Dropped on the conversation the result is sent at once; dropped on the composer it joins the draft.
 */
import { writeReference } from "@yard/shared/doc";
import { baseType, type DragItem } from "@yard/shared/ui/dnd/item.ts";

export interface DroppedMessage {
	/** Files from the computer. */
	files: File[];
	/** Workspace files to attach a copy of. */
	paths: { path: string; name: string }[];
	/** References, addresses and text, one per line. */
	text: string;
}

const nameOf = (path: string) => path.split("/").pop() || path;

export function messageOfDrop(items: readonly DragItem[]): DroppedMessage {
	const out: DroppedMessage = { files: [], paths: [], text: "" };
	const lines: string[] = [];
	for (const item of items) {
		if (item.file) {
			out.files.push(item.file);
			continue;
		}
		const kind = baseType(item.type);
		if (kind === "text") {
			const text = typeof item.data?.text === "string" ? item.data.text.trim() : item.label;
			if (text) lines.push(text);
			continue;
		}
		if (kind === "url") {
			lines.push(typeof item.data?.url === "string" ? item.data.url : item.id);
			continue;
		}
		const path = item.source.path ?? (kind === "file" ? item.id : undefined);
		if ((kind === "file" || kind === "image") && path && !item.source.repoId) {
			if (!out.paths.some((one) => one.path === path)) out.paths.push({ path, name: nameOf(path) });
			continue;
		}
		const reference = writeReference({ kind, target: item.id, title: item.label.replace(/[[\]()]/g, "") });
		const href = typeof item.data?.href === "string" ? item.data.href : null;
		const line = reference ?? (href ? `[${item.label.replace(/[[\]]/g, "")}](${href})` : item.label);
		if (line && !lines.includes(line)) lines.push(line);
	}
	out.text = lines.join("\n");
	return out;
}

/** Nothing in it: a drop the conversation does not take. */
export const isEmptyDrop = (drop: DroppedMessage): boolean => !drop.files.length && !drop.paths.length && !drop.text;
