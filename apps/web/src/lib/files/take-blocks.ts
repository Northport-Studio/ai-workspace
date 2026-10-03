/**
 * The files that "Take into workspace" carries along with blocks of a
 * project's canvas: what image and file blocks point at, and the images,
 * files and references in a note's text. A block linked from the workspace
 * (one with `origin`) brings none: its files are in the workspace already.
 */
import * as Y from "yjs";
import { blocksMap, noteFragmentName, type Block } from "@yard/shared/canvas";

export interface TakeFile {
	/** Path under the project's directory. */
	path: string;
	/** What it is called on the canvas. */
	title: string;
}

export interface TakeFilesPlan {
	/** Files of blocks made in the project: they move into the workspace. */
	move: TakeFile[];
	/** Files of linked blocks: left alone, the workspace has them. */
	skip: TakeFile[];
}

const ATTACHMENTS = new Set(["noteImage", "noteFile"]);
const REFERENCES = new Set(["reference", "mention"]);

const nameOf = (path: string) => path.split("/").pop() || path;

/** Each element of a note's text that names a file, with the attribute that holds the path. */
function* fileNodes(fragment: Y.XmlFragment): Generator<{ element: Y.XmlElement; key: "path" | "target"; path: string; title: string }> {
	for (const node of fragment.createTreeWalker((item) => item instanceof Y.XmlElement)) {
		const element = node as Y.XmlElement;
		if (ATTACHMENTS.has(element.nodeName)) {
			const path = element.getAttribute("path");
			if (typeof path === "string" && path) yield { element, key: "path", path, title: String(element.getAttribute("title") || nameOf(path)) };
		} else if (REFERENCES.has(element.nodeName)) {
			const kind = element.getAttribute("kind");
			const target = element.getAttribute("target");
			if ((kind === "image" || kind === "file") && typeof target === "string" && target) yield { element, key: "target", path: target, title: String(element.getAttribute("title") || nameOf(target)) };
		}
	}
}

/** The files of these blocks (the ones chosen and everything inside them), split into what moves and what is skipped. */
export function planTakeFiles(doc: Y.Doc, blocks: readonly Block[]): TakeFilesPlan {
	const move = new Map<string, TakeFile>();
	const skip = new Map<string, TakeFile>();
	for (const block of blocks) {
		const into = block.origin ? skip : move;
		if ((block.type === "image" || block.type === "file") && block.file && !block.uploading) into.set(block.file, { path: block.file, title: block.title });
		if (block.type === "note") for (const found of fileNodes(doc.getXmlFragment(noteFragmentName(block.id)))) into.set(found.path, { path: found.path, title: found.title });
	}
	// A file a linked block shows is the workspace's already, whoever else points at it.
	for (const path of skip.keys()) move.delete(path);
	return { move: [...move.values()], skip: [...skip.values()] };
}

/**
 * Points the blocks (and their notes' text) at where their files went. Returns
 * whether anything changed. One transaction, with an origin the canvas's undo
 * does not track: it is bookkeeping, not an edit the person can take back alone.
 */
export function repointFiles(doc: Y.Doc, blocks: readonly Block[], moved: ReadonlyMap<string, string>): boolean {
	let changed = false;
	doc.transact(() => {
		const map = blocksMap(doc);
		for (const block of blocks) {
			if (block.origin) continue;
			if ((block.type === "image" || block.type === "file") && block.file && moved.has(block.file) && moved.get(block.file) !== block.file) {
				const current = map.get(block.id);
				if (current && (current.type === "image" || current.type === "file")) {
					map.set(block.id, { ...current, file: moved.get(block.file)! });
					changed = true;
				}
			}
			if (block.type !== "note") continue;
			for (const found of [...fileNodes(doc.getXmlFragment(noteFragmentName(block.id)))]) {
				const next = moved.get(found.path);
				if (next && next !== found.path) {
					found.element.setAttribute(found.key, next);
					changed = true;
				}
			}
		}
	}, "take-files");
	return changed;
}

/** Where a file goes in the workspace: the same folder it had in the project, so its path stays the same when that is free. */
export const takeDir = (path: string): string => {
	const slash = path.lastIndexOf("/");
	return slash > 0 ? path.slice(0, slash) : "uploads";
};

const list = (files: readonly TakeFile[], max = 4): string => {
	const names = files.slice(0, max).map((file) => nameOf(file.path));
	return files.length > max ? `${names.join(", ")} and ${files.length - max} more` : names.join(", ");
};

/**
 * What the "Take into workspace" dialog says, after `subject` ("It is", "They are", "The group and the 2 blocks
 * inside it are"): where the blocks go, which files move with them and which are skipped.
 */
export function takeDialogBody(subject: string, files: TakeFilesPlan | undefined, linked = 0): string {
	const move = files?.move ?? [];
	const skip = files?.skip ?? [];
	const parts: string[] = [];
	if (move.length === 0) parts.push(`${subject} copied onto the workspace canvas, files included, into a free place. This project keeps its own copy.`);
	else {
		parts.push(`${subject} put on the workspace canvas, into a free place.`);
		parts.push(`${move.length === 1 ? "1 file moves" : `${move.length} files move`} into the workspace: ${list(move)}. ${move.length === 1 ? "It leaves" : "They leave"} this project, which links the blocks from the workspace from then on.`);
	}
	if (skip.length > 0) parts.push(`Skipped: ${list(skip)}. ${skip.length === 1 ? "It belongs" : "They belong"} to blocks linked from the workspace, so ${skip.length === 1 ? "it is" : "they are"} there already.`);
	if (linked > 0) parts.push(`${linked === 1 ? "1 selected block is" : `${linked} selected blocks are`} linked from the workspace already and ${linked === 1 ? "is" : "are"} left as ${linked === 1 ? "it is" : "they are"}.`);
	parts.push("A block the workspace already has from an earlier take is updated with what is here.");
	return parts.join("\n\n");
}
