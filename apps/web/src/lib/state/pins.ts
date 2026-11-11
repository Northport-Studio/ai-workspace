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
	return { kind: pin.kind, id: pin.id, label: pin.label, sheetId: pin.sheetId, blockType: pin.blockType, path: pin.path, repoId: pin.kind === "repo" ? (pin.repoId ?? pin.id) : pin.kind === "file" ? pin.repoId : undefined, ...(pin.ref ? { ref: pin.ref } : {}) };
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

/** The pin `ref` stands for moved to the gap before index `to` of the list as it is (its length: the end). Not pinned: the list as it is. */
export function movePin(list: readonly NavPin[], ref: Pick<WorkRef, "kind" | "id" | "path" | "ref" | "repoId">, to: number): NavPin[] {
	const key = refPinKey(ref);
	const from = list.findIndex((pin) => pinKey(pin) === key);
	if (from < 0) return [...list];
	const next = [...list];
	const [pin] = next.splice(from, 1);
	// `to` is a gap in the list as it was, the pin still in it: below its old place, one fewer is before it.
	const at = to > from ? to - 1 : to;
	next.splice(Math.max(0, Math.min(at, next.length)), 0, pin!);
	return next;
}

/** Why a pin is not shown as a live row: its target is archived, or it is not there any more. */
export type MissingReason = "archived" | "gone";

/**
 * What a pin stands for, as the lists know it:
 * - `{ row, sheetId? }`: found. `sheetId` is where the target really is, when the pin names another document (a doc
 *   or block of a board tab that was merged into the workspace's own document).
 * - `{ missing }`: archived, or not there.
 * - `"pending"`: the list it would be found in is not read yet. Pending pins are neither shown nor counted.
 */
export type PinTarget<Row> = { row: Row; sheetId?: string | null } | { missing: MissingReason } | "pending";

export interface ResolvedPins<Row> {
	/** Found, in the order of the list, each with its pin as it should be stored (`sheetId` corrected). */
	live: { pin: NavPin; row: Row }[];
	/** Archived or not there: shown so they can be unpinned, never counted or given to the agent. */
	missing: { pin: NavPin; reason: MissingReason }[];
	/** The whole list with the corrected `sheetId`s, when one was corrected; null when nothing changed. */
	corrected: NavPin[] | null;
}

/**
 * The one reading of a Pinned list, for every place that shows or counts it (the sidebar's Overview row, the composer,
 * the overview's cards), so they cannot disagree.
 */
export function resolvePins<Row>(list: readonly NavPin[], find: (pin: NavPin) => PinTarget<Row>): ResolvedPins<Row> {
	const live: ResolvedPins<Row>["live"] = [];
	const missing: ResolvedPins<Row>["missing"] = [];
	let changed = false;
	const corrected = list.map((pin) => {
		const target = find(pin);
		if (target === "pending") return pin;
		if ("missing" in target) {
			missing.push({ pin, reason: target.missing });
			return pin;
		}
		const moved = target.sheetId !== undefined && (pin.sheetId ?? null) !== target.sheetId;
		const next: NavPin = moved ? { ...pin, sheetId: target.sheetId } : pin;
		if (moved) changed = true;
		live.push({ pin: next, row: target.row });
		return next;
	});
	return { live, missing, corrected: changed ? corrected : null };
}

/**
 * Where a pinned block is: in the document its pin names while that document is there; else (a board tab merged into
 * the workspace's own document, which keeps its blocks' ids) in the workspace's document when that has the block.
 * `sheetKnown` is undefined while the sheets are not read, `workspaceHas` while the workspace's blocks are not known.
 */
export function blockHome(pin: Pick<NavPin, "sheetId">, sheetKnown: boolean | undefined, workspaceHas: boolean | undefined): { sheetId: string | null } | { missing: MissingReason } | "pending" {
	const named = pin.sheetId ?? null;
	if (sheetKnown === undefined) return "pending";
	if (sheetKnown) return { sheetId: named };
	if (workspaceHas) return { sheetId: null };
	return { missing: "gone" };
}
