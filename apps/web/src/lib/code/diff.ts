/** Unified diff text (`git diff`) → the rows `DiffLines` draws, with syntax highlighting inside the lines. */
import type { DiffLine } from "@yard/shared/ui";
import { escapeHtml } from "@yard/shared";
import { highlightLines } from "./highlight.ts";

/** Lockfiles, minified bundles and source maps: written by tools, rarely read in a diff. */
const GENERATED = /(^|\/)(bun\.lockb?|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|Gemfile\.lock|poetry\.lock|uv\.lock|composer\.lock|go\.sum|flake\.lock|deno\.lock|[^/]+\.min\.(js|css)|[^/]+\.map)$/;

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/;

/**
 * Parses the diff of one file. File headers (`diff --git`, `index`, `---`,
 * `+++`) are dropped: the card above the lines already names the file.
 */
export function parseDiff(diff: string): DiffLine[] {
	const lines: DiffLine[] = [];
	let oldNo = 0;
	let newNo = 0;
	let inHunk = false;
	for (const raw of diff.replace(/\r\n?/g, "\n").split("\n")) {
		const hunk = HUNK.exec(raw);
		if (hunk) {
			oldNo = Number(hunk[1]);
			newNo = Number(hunk[2]);
			inHunk = true;
			lines.push({ type: "hunk", text: raw });
			continue;
		}
		if (raw.startsWith("diff --git ")) {
			inHunk = false;
			continue;
		}
		if (!inHunk) {
			if (raw.startsWith("Binary files ")) lines.push({ type: "hunk", text: "Binary file" });
			continue;
		}
		if (raw.startsWith("+")) lines.push({ type: "add", text: raw.slice(1), newNo: newNo++ });
		else if (raw.startsWith("-")) lines.push({ type: "del", text: raw.slice(1), oldNo: oldNo++ });
		else if (raw.startsWith(" ")) lines.push({ type: "ctx", text: raw.slice(1), oldNo: oldNo++, newNo: newNo++ });
		// `\ No newline at end of file` and the empty string after the last newline are not lines of the file.
	}
	return lines;
}

/**
 * Adds highlighted markup to parsed diff lines. Each hunk's old side and new
 * side are highlighted as two pieces of code, so a token that spans lines
 * (a block comment) is coloured the same way it would be in the file.
 */
export async function highlightDiff(lines: DiffLine[], path: string): Promise<DiffLine[]> {
	const out = lines.map((line) => ({ ...line }));
	let start = 0;
	const flush = async (end: number) => {
		const hunk = out.slice(start, end).filter((line) => line.type !== "hunk");
		const newSide = hunk.filter((line) => line.type !== "del");
		const oldSide = hunk.filter((line) => line.type === "del");
		const [newHtml, oldHtml] = await Promise.all([highlightLines(newSide.map((l) => l.text ?? "").join("\n"), path), highlightLines(oldSide.map((l) => l.text ?? "").join("\n"), path)]);
		newSide.forEach((line, i) => (line.html = newHtml[i] ?? escapeHtml(line.text ?? "")));
		oldSide.forEach((line, i) => (line.html = oldHtml[i] ?? escapeHtml(line.text ?? "")));
	};
	for (let i = 0; i <= out.length; i++) {
		if (i === out.length || out[i]!.type === "hunk") {
			if (i > start) await flush(i);
			start = i + 1;
		}
	}
	return out;
}

/** The path in `diff --git a/<p> b/<p>`. Diffs here never rename, so both halves name the same file. */
function headerPath(line: string): string | null {
	const rest = line.slice("diff --git ".length);
	const half = (rest.length - 1) / 2;
	if (!Number.isInteger(half) || rest[half] !== " ") return null;
	const a = rest.slice(0, half);
	const b = rest.slice(half + 1);
	return a.startsWith("a/") && b === `b/${a.slice(2)}` ? a.slice(2) : null;
}

/**
 * Splits the diff of a whole tree into the diff of each file, by path. A file
 * whose header cannot be read (a quoted path) is left out: it is fetched on
 * its own when it is opened.
 */
export function splitDiff(diff: string): Map<string, string> {
	const files = new Map<string, string>();
	let path: string | null = null;
	let start = 0;
	const lines = diff.split("\n");
	const flush = (end: number) => {
		if (path !== null) files.set(path, lines.slice(start, end).join("\n"));
	};
	lines.forEach((line, i) => {
		if (!line.startsWith("diff --git ")) return;
		flush(i);
		path = headerPath(line);
		start = i;
	});
	flush(lines.length);
	return files;
}

/**
 * The hunks of one file's diff text, each from its `@@` line to the next, as `git diff` printed them (the
 * `\ No newline at end of file` lines kept): what "Revert this change" sends. The `n`th is the `n`th `@@` row of
 * `parseDiff`.
 */
export function hunkTexts(diff: string): string[] {
	const hunks: string[] = [];
	let current: string[] | null = null;
	for (const raw of diff.split("\n")) {
		if (HUNK.test(raw.replace(/\r$/, ""))) {
			if (current) hunks.push(`${current.join("\n")}\n`);
			current = [raw];
		} else if (raw.startsWith("diff --git ")) {
			if (current) hunks.push(`${current.join("\n")}\n`);
			current = null;
		} else if (current && (raw.startsWith(" ") || raw.startsWith("+") || raw.startsWith("-") || raw.startsWith("\\"))) current.push(raw);
	}
	if (current) hunks.push(`${current.join("\n")}\n`);
	return hunks;
}

/** Which `@@` hunk (counted from 0) the row at `index` of `parseDiff`'s rows is or belongs to; -1 before the first. */
export function hunkOf(lines: DiffLine[], index: number): number {
	let n = -1;
	for (let i = 0; i <= index && i < lines.length; i++) if (lines[i]!.type === "hunk" && (lines[i]!.text ?? "").startsWith("@@")) n++;
	return n;
}

/** Added and removed lines of parsed diff rows: equal to the file's numstat when the diff is complete. */
export function countChanges(lines: DiffLine[]): { additions: number; deletions: number } {
	let additions = 0;
	let deletions = 0;
	for (const line of lines) {
		if (line.type === "add") additions++;
		else if (line.type === "del") deletions++;
	}
	return { additions, deletions };
}

/** Changed lines above which a file's diff is not opened without being asked for. */
export const LARGE_DIFF_LINES = 800;

/** A file whose diff starts closed: generated, or too large to read at a glance. */
export function startsClosed(file: { path: string; additions: number; deletions: number }): boolean {
	return GENERATED.test(file.path) || file.additions + file.deletions > LARGE_DIFF_LINES;
}
