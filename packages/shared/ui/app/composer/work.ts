/**
 * The words of the work composer: what a message starts (its mode), the button that starts it, and the prototype
 * preferences of a run. One vocabulary for every place work is started from: Home, the dock, a board, a dialog.
 */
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

/** The data type a block carries while it is dragged into a doc: the block's id. */
export const BLOCK_DRAG_TYPE = "application/x-yard-block";

/** The drag payload of anything that can be context for work: a sidebar row, a Files row, a chat tab. Its data is a `WorkRef` as JSON. */
export const REF_DRAG_TYPE = "yard/ref";

/** Something work starts from, as a chip of the work composer and as the `yard/ref` drag payload. */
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

/** Puts `ref` on a drag (a row's `ondragstart`), with its label as plain text for other drop targets. */
export function setRefDrag(data: DataTransfer | null, ref: WorkRef): void {
	if (!data) return;
	data.setData(REF_DRAG_TYPE, JSON.stringify(ref));
	// A block (a prototype is one) can also be placed in a doc.
	if (ref.kind === "block" || ref.kind === "prototype") data.setData(BLOCK_DRAG_TYPE, ref.id);
	data.setData("text/plain", ref.label);
	data.effectAllowed = "copyLink";
}

/** The ref a drop carries, or null. */
export function refOfDrop(data: DataTransfer | null): WorkRef | null {
	const raw = data?.getData(REF_DRAG_TYPE);
	if (!raw) return null;
	try {
		const ref = JSON.parse(raw) as WorkRef;
		return typeof ref?.kind === "string" && typeof ref.id === "string" ? { ...ref, label: String(ref.label ?? "Untitled") } : null;
	} catch {
		return null;
	}
}
