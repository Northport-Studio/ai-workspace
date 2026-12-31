/**
 * The words of the work composer: what a message starts (its mode), the button that starts it, and the prototype
 * preferences of a run. One vocabulary for every place work is started from: Home, the dock, a doc, a dialog.
 */
import { plural } from "../../../src/format.ts";
import { chipOf } from "../../dnd/convert.ts";
import { baseType, blockTypeOf, readDrop, setItemDrag, type DragItem } from "../../dnd/item.ts";
import type { FlatRef } from "../../../src/entity/adapters.ts";
import { parseRange, rangeKey } from "../../../src/entity/conversation-range.ts";
import type { IconName } from "../../icons.ts";

/** What sending starts: an answer in a chat, a project, a prototype, an investigation, or a prototype's next round. */
export type WorkMode = "ask" | "work" | "prototype" | "investigate" | "refine";

/** Each mode, with `hint`: what it does in a word or two, at the end of its row in the mode menu. */
export const WORK_MODES: { value: WorkMode; label: string; icon: IconName; hint?: string }[] = [
	{ value: "ask", label: "Ask", icon: "message-square", hint: "Answers only" },
	{ value: "work", label: "Project", icon: "layers", hint: "Changes code" },
	{ value: "prototype", label: "Prototype", icon: "monitor", hint: "Mocks screens" },

	{ value: "investigate", label: "Research project", icon: "search" },
	{ value: "refine", label: "Refine", icon: "refresh-cw" },
];

/** The primary button's word: it follows the mode, and for Work whether a spec is written first. */
export function workAction(mode: WorkMode, specFirst: boolean): string {
	switch (mode) {
		case "ask":
			return "Ask";
		case "work":
			return specFirst ? "Start with a spec" : "New project";

		case "prototype":
			return "Build prototype";
		case "investigate":
			return "Research project";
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

/**
 * Something work starts from, as a chip of the work composer and as a drag item (`itemOfWorkRef`): the flat form of
 * an `EntityRef` (`entityOfFlat` / `flatOfEntity`) with the words it is shown with.
 */
export interface WorkRef extends FlatRef {
	/** `entity`: anything in the entity store, its `id` the key (`task:…`, `jira.issue:…`). */
	kind: "doc" | "prototype" | "project" | "research" | "canvas" | "block" | "monitor" | "file" | "repo" | "chat" | "goal" | "action" | "conversation" | "entity";
	label: string;
	ref?: WorkRepoRef;
}

/** Which branch, pull request or commit of a repository. For a pull request `name` is its branch. */
export interface WorkRepoRef {
	type: "branch" | "pr" | "commit" | "issue";
	name: string;
	number?: number;
}

/**
 * The one key of a ref among the chips: `doc:<id>`; a branch or pull request of a repository adds `@<ref>`, a
 * conversation narrowed to some of its messages `~<range>`.
 */
export const refKey = (ref: Pick<WorkRef, "kind" | "id"> & Pick<FlatRef, "range"> & { ref?: WorkRepoRef }): string =>
	`${ref.kind}:${ref.id}${ref.ref ? `@${ref.ref.type}:${ref.ref.number ?? ref.ref.name}` : ""}${ref.range ? `~${rangeKey(ref.range)}` : ""}`;

const REPO_ITEMS: Record<string, WorkRepoRef["type"]> = { "repo-branch": "branch", "repo-pr": "pr", "repo-issue": "issue", "repo-commit": "commit" };
const REF_KINDS = new Set<string>(["doc", "prototype", "project", "research", "canvas", "block", "monitor", "file", "repo", "chat", "goal", "action", "conversation", "entity"]);

/** A `WorkRef` as the one drag item (`setItemDrag(data, itemOfWorkRef(ref))`). */
export const itemOfWorkRef = (ref: WorkRef): DragItem => ({
	type: ref.kind === "block" && ref.blockType ? `block:${ref.blockType}` : ref.kind === "repo" && ref.ref ? `repo-${ref.ref.type}` : ref.kind,
	id: ref.kind === "repo" && ref.ref ? ref.ref.name : ref.id,
	label: ref.label,
	source: { sheetId: ref.sheetId, repoId: ref.repoId ?? (ref.kind === "repo" ? ref.id : undefined), path: ref.path },
	...(ref.ref ? { data: { ref: ref.ref } } : ref.range ? { data: { range: ref.range } } : {}),
});

/** The chip an item stands for, or null for what is not work (text, an address, an upload). */
export function workRefOfItem(item: DragItem): WorkRef | null {
	const kind = baseType(item.type);
	const refType = REPO_ITEMS[kind];
	if (refType) {
		// A branch, pull request or commit is its repository at a ref.
		const repoId = item.source.repoId;
		if (!repoId) return null;
		const data = (item.data ?? {}) as { ref?: WorkRepoRef };
		return { kind: "repo", id: repoId, repoId, label: item.label || repoId, ref: data.ref ?? { type: refType, name: item.id } };
	}
	// An upload is a file of the workspace.
	if (kind === "upload") return { kind: "file", id: item.id, label: item.label || item.id, path: item.source.path ?? item.id };
	if (!REF_KINDS.has(kind)) return null;
	const data = (item.data ?? {}) as { ref?: WorkRepoRef; range?: unknown };
	// A conversation (a tab, a row) or a part of one (a selection of its messages, in `data.range`).
	const range = kind === "conversation" ? parseRange(data.range) : null;
	return {
		...(kind === "repo" && data.ref ? { ref: data.ref } : {}),
		...(range ? { range } : {}),
		kind: kind as WorkRef["kind"],
		id: item.id,
		label: item.label || "Untitled",
		...(item.source.sheetId !== undefined ? { sheetId: item.source.sheetId } : {}),
		...(blockTypeOf(item) ? { blockType: blockTypeOf(item) } : {}),
		...(item.source.repoId ? { repoId: item.source.repoId } : {}),
		...(item.source.path ? { path: item.source.path } : {}),
	};
}

/** The context box dragged as one item: every ref it held when the drag started, in `data.refs`. */
export const CONTEXT_ITEM = "context";

/** The whole context box as one drag item (a snapshot of `refs`). */
export const contextItem = (refs: readonly WorkRef[], workspaceId: string): DragItem => ({
	type: CONTEXT_ITEM,
	id: `context:${workspaceId}`,
	label: `Context · ${plural(refs.length, "reference")}`,
	source: {},
	data: { refs: refs.map((ref) => ({ ...ref })) },
});

/** The refs a context item carries; none for any other item. */
export function refsOfContext(item: DragItem): WorkRef[] {
	if (baseType(item.type) !== CONTEXT_ITEM) return [];
	const refs = (item.data as { refs?: unknown } | undefined)?.refs;
	return Array.isArray(refs) ? refs.filter((ref): ref is WorkRef => !!ref && typeof ref === "object" && REF_KINDS.has((ref as WorkRef).kind) && typeof (ref as WorkRef).id === "string") : [];
}

/** What an item stands for as chips: the context box's refs, or the one ref of anything else. */
export function refsOfItem(item: DragItem): WorkRef[] {
	if (baseType(item.type) === CONTEXT_ITEM) return refsOfContext(item);
	const ref = workRefOfItem(item);
	return ref ? [ref] : [];
}

/** Puts `ref` on a drag (a row's `ondragstart`). */
export const setRefDrag = (data: DataTransfer | null, ref: WorkRef): void => setItemDrag(data, itemOfWorkRef(ref));

/**
 * The chips a drop becomes in a composer (any payload `readDrop` knows), without uploads, text and addresses: each
 * item its kind turns into a chip (`becomes.chip`), called what that chip says.
 */
export const refsOfDrop = (data: DataTransfer | null | undefined): WorkRef[] =>
	readDrop(data).flatMap((item) => {
		if (item.file || item.type === "text" || item.type === "url") return [];
		if (baseType(item.type) === CONTEXT_ITEM) return refsOfContext(item);
		const chip = chipOf(item);
		// A thing of the entity store is a chip called what its row said, whether or not this page knows its kind (a mod's).
		const ref = chip || baseType(item.type) === "entity" ? workRefOfItem(item) : null;
		return ref ? [{ ...ref, label: chip?.label || ref.label }] : [];
	});
