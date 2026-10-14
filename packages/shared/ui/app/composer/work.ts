/**
 * The words of the work composer: what a message starts (its mode), the button that starts it, and the prototype
 * preferences of a run. One vocabulary for every place work is started from: Home, the dock, a board, a dialog.
 */
import { baseType, blockTypeOf, readDrop, setItemDrag, type DragItem } from "../../dnd/item.ts";
import type { IconName } from "../../icons.ts";

/** What sending starts: an answer in a chat, a project, a prototype, an investigation, or a prototype's next round. */
export type WorkMode = "ask" | "work" | "prototype" | "investigate" | "refine";

export const WORK_MODES: { value: WorkMode; label: string; icon: IconName }[] = [
	{ value: "ask", label: "Ask", icon: "chat" },
	{ value: "work", label: "Work", icon: "layers" },
	{ value: "prototype", label: "Prototype", icon: "monitor" },
	{ value: "investigate", label: "Investigate", icon: "search" },
	{ value: "refine", label: "Refine", icon: "refresh" },
];

/** The primary button's word: it follows the mode, and for Work whether a spec is written first. */
export function workAction(mode: WorkMode, specFirst: boolean): string {
	switch (mode) {
		case "ask":
			return "Ask";
		case "work":
			return specFirst ? "Start with a spec" : "Start work";
		case "prototype":
			return "Build prototype";
		case "investigate":
			return "Investigate";
		case "refine":
			return "Refine";
	}
}

/** Said under the spec-first switch. */
export function specFirstLine(on: boolean): string {
	return on ? "On: you get a plan to edit before any code is written." : "Off: the agent starts on the code right away.";
}

/** A prototype run's preferences ("Specify"): left out, they are decided from the context. */
export interface ComposerPrefs {
	kind?: string;
	directions?: number;
	look?: string;
	also: string[];
}

export const PREF_KINDS = [
	["web", "Web app"],
	["mobile", "Mobile"],
	["tablet", "Tablet"],
	["dashboard", "Dashboard"],
	["desktop", "Desktop app"],
	["landing", "Landing page"],
	["email", "Email"],
	["slides", "Slides"],
] as const;
export const PREF_DIRECTIONS = [
	[1, "One"],
	[2, "Two"],
	[3, "Three"],
] as const;
export const PREF_LOOKS = [
	["wireframe", "Wireframe"],
	["product", "Product styles"],
	["polished", "Polished"],
] as const;
export const PREF_ALSO = [
	["empty", "Empty states"],
	["errors", "Errors"],
	["loading", "Loading"],
	["dialogs", "Dialogs"],
] as const;

/** Something work starts from, as a chip of the work composer and as a drag item (`itemOfWorkRef`). */
export interface WorkRef {
	kind: "doc" | "prototype" | "project" | "research" | "canvas" | "block" | "board" | "monitor" | "file" | "repo" | "chat";
	id: string;
	label: string;
	/** The board it belongs to (a doc, a prototype, a block). */
	boardId?: string | null;
	/** The tab a block is on; null for the board's first. */
	sheetId?: string | null;
	/** A block's type: `note`, `repo`, `image`. */
	blockType?: string;
	/** The repository a repo or code block, or a repository, stands for. */
	repoId?: string;
	/** A workspace file's path. */
	path?: string;
}

/** The one key of a ref among the chips: `doc:<id>`. */
export const refKey = (ref: Pick<WorkRef, "kind" | "id">): string => `${ref.kind}:${ref.id}`;

const REF_KINDS = new Set<string>(["doc", "prototype", "project", "research", "canvas", "block", "board", "monitor", "file", "repo", "chat"]);

/** A `WorkRef` as the one drag item (`setItemDrag(data, itemOfWorkRef(ref))`). */
export const itemOfWorkRef = (ref: WorkRef): DragItem => ({
	type: ref.kind === "block" && ref.blockType ? `block:${ref.blockType}` : ref.kind,
	id: ref.id,
	label: ref.label,
	source: { boardId: ref.boardId, sheetId: ref.sheetId, repoId: ref.repoId, path: ref.path },
});

/** The chip an item stands for, or null for what is not work (text, an address, an upload). */
export function workRefOfItem(item: DragItem): WorkRef | null {
	const kind = baseType(item.type);
	if (!REF_KINDS.has(kind)) return null;
	return {
		kind: kind as WorkRef["kind"],
		id: item.id,
		label: item.label || "Untitled",
		...(item.source.boardId !== undefined ? { boardId: item.source.boardId } : {}),
		...(item.source.sheetId !== undefined ? { sheetId: item.source.sheetId } : {}),
		...(blockTypeOf(item) ? { blockType: blockTypeOf(item) } : {}),
		...(item.source.repoId ? { repoId: item.source.repoId } : {}),
		...(item.source.path ? { path: item.source.path } : {}),
	};
}

/** Puts `ref` on a drag (a row's `ondragstart`). */
export const setRefDrag = (data: DataTransfer | null, ref: WorkRef): void => setItemDrag(data, itemOfWorkRef(ref));

/** The refs a drop carries (any payload `readDrop` knows), without uploads, text and addresses. */
export const refsOfDrop = (data: DataTransfer | null | undefined): WorkRef[] => readDrop(data).flatMap((item) => (item.file || item.type === "text" || item.type === "url" ? [] : (workRefOfItem(item) ?? [])));
