/**
 * Rename, New folder and move on the Files page (A8), without state: which part of a name is edited and which stays
 * (a file's extension, a bundle's `.ydoc`), the name a new folder takes, and what a move would collide with. The
 * API refuses the same things (`newNameRefusal`, `moveRefusal`); checking here first keeps the edit open to fix.
 */
import { newNameRefusal } from "@yard/shared/contract";
import { BUNDLE_KINDS, kindOfBundleName } from "@yard/shared/objects";

/** A name as rename edits it: the stem, and the ending that stays. */
export interface NameParts {
	stem: string;
	/** `.md`, `.ydoc`; empty for a folder or a name without one. */
	suffix: string;
	/** The suffix may not change: a bundle's kind lives in it. */
	locked: boolean;
}

/**
 * `plan.ydoc` → `plan` + locked `.ydoc`; `notes.md` → `notes` + `.md` (shown after the field and kept: "the .md
 * extension stays"); a folder or a dotfile → all of it.
 */
export function nameParts(name: string, dir: boolean): NameParts {
	const kind = dir ? kindOfBundleName(name) : null;
	if (kind) {
		const suffix = BUNDLE_KINDS[kind].suffix;
		return { stem: name.slice(0, -suffix.length), suffix, locked: true };
	}
	if (dir) return { stem: name, suffix: "", locked: false };
	const dot = name.lastIndexOf(".");
	if (dot <= 0) return { stem: name, suffix: "", locked: false };
	return { stem: name.slice(0, dot), suffix: name.slice(dot), locked: false };
}

/**
 * The new name from what was typed: the suffix is put back whatever was typed (typing `plan.ydoc` for a doc is not
 * `plan.ydoc.ydoc`, `v1.2 cut` for a video is `v1.2 cut.mp4`). Only a name without a suffix is taken whole.
 */
export function renamed(parts: NameParts, typed: string): string {
	const text = typed.trim();
	if (!parts.suffix) return text;
	return `${text.endsWith(parts.suffix) ? text.slice(0, -parts.suffix.length) : text}${parts.suffix}`;
}

/** The rename hint, naming the ending that stays: "Enter to rename · the .mp4 extension stays". */
export function renameHint(parts: NameParts): string {
	if (!parts.suffix) return "Enter to rename · Esc to cancel";
	return `Enter to rename · the ${parts.suffix} ${parts.locked ? "ending" : "extension"} stays`;
}

const BUNDLE_STEM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** Why a new name is refused, in words for under the field; null when it may be used. */
export function renameRefusal(parts: NameParts, name: string, siblings: readonly string[], current?: string): string | null {
	const base = newNameRefusal(name);
	if (base) return base;
	if (parts.locked && !BUNDLE_STEM.test(name.slice(0, -parts.suffix.length))) return `Letters, digits, dots, dashes and underscores only: the ${parts.suffix} keeps its name plain.`;
	const lower = name.toLowerCase();
	if (siblings.some((s) => s !== current && s.toLowerCase() === lower)) return `Something here is already called ${name}.`;
	return null;
}

/** `untitled folder`, or `untitled folder 2` and up when that is taken. */
export function untitledName(siblings: readonly string[], base = "untitled folder"): string {
	const taken = new Set(siblings.map((s) => s.toLowerCase()));
	if (!taken.has(base)) return base;
	for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** The parent folder of a path (`""` at the top). */
export const parentOf = (path: string): string => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
export const join = (folder: string, name: string): string => (folder ? `${folder}/${name}` : name);

/** One move planned: where each path goes, or why it can not. */
export interface MovePlan {
	moves: { from: string; to: string }[];
	refused: { from: string; reason: string }[];
}

/**
 * Dropping `paths` on `folder`: each lands under its own name. A folder into itself or one of its own, a path
 * already there, and two of the same name are refused here; the ones in `folder` already are left out.
 */
export function planMove(paths: readonly string[], folder: string, inFolder: readonly string[]): MovePlan {
	const plan: MovePlan = { moves: [], refused: [] };
	const names = new Set(inFolder.map((n) => n.toLowerCase()));
	for (const from of paths) {
		const name = from.split("/").pop() ?? from;
		if (parentOf(from) === folder) continue;
		if (folder === from || folder.startsWith(`${from}/`)) plan.refused.push({ from, reason: `${name} can not go inside itself.` });
		else if (names.has(name.toLowerCase())) plan.refused.push({ from, reason: `${folder.split("/").pop() || "The project"} already has a ${name}.` });
		else {
			names.add(name.toLowerCase());
			plan.moves.push({ from, to: join(folder, name) });
		}
	}
	return plan;
}
