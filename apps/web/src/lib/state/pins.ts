/**
 * The sidebar's Pinned list as pure functions: what a pin is, how a `WorkRef` becomes one, and how a list changes.
 * `PinsState` (pins.svelte.ts) keeps the list on the account.
 */
import type { NavPin } from "@yard/shared/contract";
import type { WorkRef } from "@yard/shared/ui";

/** What can be pinned: the kinds a `WorkRef` can have that the sidebar or Files lists. */
const KINDS: readonly NavPin["kind"][] = ["doc", "prototype", "project", "research", "block", "file", "repo"];

/** The one key of a pin: `doc:<id>`, and `file:<path>` for a file. */
export const pinKey = (pin: Pick<NavPin, "kind" | "id" | "ref">): string => `${pin.kind}:${pin.id}${pin.kind === "file" ? "" : repoRefSuffix(pin.ref)}`;

/** A file is identified by its path. */
const repoRefSuffix = (ref?: { type: string; name: string; number?: number }): string => (ref ? `@${ref.type}:${ref.number ?? ref.name}` : "");

export function refPinKey(ref: Pick<WorkRef, "kind" | "id" | "path" | "ref" | "repoId">): string {
	if (ref.kind === "file") return ref.repoId ? `file:${ref.repoId}:${ref.path ?? ref.id}` : `file:${ref.path ?? ref.id}`;
	return `${ref.kind}:${ref.id}${repoRefSuffix(ref.ref)}`;
}

export function canPin(ref: Pick<WorkRef, "kind">): boolean {
	return (KINDS as readonly string[]).includes(ref.kind);
}

/** The pin a ref becomes, or null for a kind that cannot be pinned. */
export function pinOf(ref: WorkRef): NavPin | null {
	if (!canPin(ref)) return null;
	const kind = ref.kind as NavPin["kind"];
	// A file of a repository is told from a workspace file by its repository; it is read at the ref the pin names.
	const inRepo = kind === "file" && !!ref.repoId;
	const pin: NavPin = { kind, id: kind === "file" ? (inRepo ? `${ref.repoId}:${ref.path ?? ref.id}` : (ref.path ?? ref.id)) : ref.id, label: ref.label };
	if (ref.boardId !== undefined) pin.boardId = ref.boardId;
	if (ref.sheetId !== undefined) pin.sheetId = ref.sheetId;
	if (ref.blockType) pin.blockType = ref.blockType;
	if (kind === "file") pin.path = ref.path ?? ref.id;
	if (kind === "repo") pin.repoId = ref.repoId ?? ref.id;
	if (inRepo) pin.repoId = ref.repoId;
	if ((kind === "repo" || inRepo) && ref.ref) pin.ref = ref.ref;
	return pin;
}

/** The ref a pin stands for. */
export function refOfPin(pin: NavPin): WorkRef {
	return { kind: pin.kind, id: pin.id, label: pin.label, boardId: pin.boardId, sheetId: pin.sheetId, blockType: pin.blockType, path: pin.path, repoId: pin.kind === "repo" ? (pin.repoId ?? pin.id) : pin.kind === "file" ? pin.repoId : undefined, ...(pin.ref ? { ref: pin.ref } : {}) };
}

/** `ref` added at the end, or at `at`; a ref that is pinned already keeps its place. */
export function addPin(list: readonly NavPin[], ref: WorkRef, at?: number): NavPin[] {
	const pin = pinOf(ref);
	if (!pin || list.some((p) => pinKey(p) === pinKey(pin))) return [...list];
	const next = [...list];
	next.splice(at === undefined ? next.length : Math.max(0, Math.min(at, next.length)), 0, pin);
	return next;
}

export function removePin(list: readonly NavPin[], ref: Pick<WorkRef, "kind" | "id" | "path" | "ref" | "repoId">): NavPin[] {
	const key = refPinKey(ref);
	return list.filter((pin) => pinKey(pin) !== key);
}

/** The pin `ref` stands for moved to index `to`. Not pinned: the list as it is. */
export function movePin(list: readonly NavPin[], ref: Pick<WorkRef, "kind" | "id" | "path" | "ref" | "repoId">, to: number): NavPin[] {
	const key = refPinKey(ref);
	const from = list.findIndex((pin) => pinKey(pin) === key);
	if (from < 0) return [...list];
	const next = [...list];
	const [pin] = next.splice(from, 1);
	next.splice(Math.max(0, Math.min(to, next.length)), 0, pin!);
	return next;
}
