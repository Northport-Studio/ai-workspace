/**
 * The conflict markers git writes into a file a merge could not settle, read into what is shared and what each side
 * wanted, and written back with a choice for one conflict. Both styles are read: `merge` (ours, `=======`, theirs) and
 * `diff3`/`zdiff3` (ours, `|||||||` base, `=======`, theirs). Line endings are kept as they are in the file.
 */

/** One conflict: what this branch has (`ours`, git's "current"), what the base branch brings in (`theirs`, "incoming"). */
export type Conflict = { ours: string; theirs: string; base: string | null; oursLabel: string; theirsLabel: string };
/** `raw`: the conflict exactly as it stands in the file, markers and all. */
export type ConflictPart = { kind: "text"; text: string } | ({ kind: "conflict"; index: number; raw: string } & Conflict);
/** How one conflict is settled: a side, both in either order, or text written by hand. */
export type ConflictChoice = "ours" | "theirs" | "both" | "both-theirs-first" | { text: string };

const OPEN = /^<{7}(?: (.*))?\r?\n?$/;
const BASE = /^\|{7}(?: .*)?\r?\n?$/;
const SPLIT = /^={7}\r?\n?$/;
const CLOSE = /^>{7}(?: (.*))?\r?\n?$/;

/** The file's lines, each with its own line ending. */
function lines(text: string): string[] {
	return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

/**
 * The file in parts: text both sides agree on, and the conflicts. A marker that opens a conflict without closing it is
 * read as plain text, so a half-edited file never loses lines.
 */
export function parseConflicts(text: string): ConflictPart[] {
	const parts: ConflictPart[] = [];
	const all = lines(text);
	let plain = "";
	let index = 0;
	let i = 0;
	while (i < all.length) {
		const open = OPEN.exec(all[i]!);
		const found = open ? readConflict(all, i, open[1]?.trim() ?? "") : null;
		if (!found) {
			plain += all[i];
			i += 1;
			continue;
		}
		if (plain) parts.push({ kind: "text", text: plain });
		plain = "";
		parts.push({ kind: "conflict", index, raw: all.slice(i, found.next).join(""), ...found.conflict });
		index += 1;
		i = found.next;
	}
	if (plain) parts.push({ kind: "text", text: plain });
	return parts;
}

function readConflict(all: string[], start: number, oursLabel: string): { conflict: Conflict; next: number } | null {
	let ours = "";
	let base: string | null = null;
	let theirs = "";
	let section: "ours" | "base" | "theirs" = "ours";
	for (let i = start + 1; i < all.length; i++) {
		const line = all[i]!;
		if (section !== "theirs" && BASE.test(line) && section === "ours") {
			section = "base";
			base = "";
			continue;
		}
		if (section !== "theirs" && SPLIT.test(line)) {
			section = "theirs";
			continue;
		}
		const close = section === "theirs" ? CLOSE.exec(line) : null;
		if (close) return { conflict: { ours, theirs, base, oursLabel, theirsLabel: close[1]?.trim() ?? "" }, next: i + 1 };
		// A new conflict opening before this one closed: this one was not a conflict after all.
		if (OPEN.test(line)) return null;
		if (section === "ours") ours += line;
		else if (section === "base") base += line;
		else theirs += line;
	}
	return null;
}

/** How many conflicts are left in a file's text. */
export function countConflicts(text: string): number {
	return parseConflicts(text).filter((part) => part.kind === "conflict").length;
}

/** `b` after `a`, with a line break between them when `a` does not end in one. */
function join(a: string, b: string): string {
	if (!a || !b || a.endsWith("\n")) return a + b;
	return `${a}\n${b}`;
}

/** The text one choice puts where a conflict was. */
export function chosenText(conflict: Conflict, choice: ConflictChoice): string {
	if (typeof choice === "object") return choice.text;
	if (choice === "ours") return conflict.ours;
	if (choice === "theirs") return conflict.theirs;
	if (choice === "both") return join(conflict.ours, conflict.theirs);
	return join(conflict.theirs, conflict.ours);
}


/** The file's text with the conflicts `picks` names settled; the others are written back exactly as they were read. */
export function settle(text: string, picks: Readonly<Record<number, ConflictChoice>>): string {
	return parseConflicts(text)
		.map((part) => (part.kind === "text" ? part.text : picks[part.index] ? chosenText(part, picks[part.index]!) : part.raw))
		.join("");
}

/** The file's text with conflict `index` settled by `choice`. */
export function resolveConflict(text: string, index: number, choice: ConflictChoice): string {
	return settle(text, { [index]: choice });
}

/** Every conflict of the file settled the same way. */
export function resolveAll(text: string, choice: ConflictChoice): string {
	return parseConflicts(text)
		.map((part) => (part.kind === "text" ? part.text : chosenText(part, choice)))
		.join("");
}
