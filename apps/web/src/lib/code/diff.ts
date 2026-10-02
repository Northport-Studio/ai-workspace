/** Unified diff text (`git diff`) → the rows `DiffLines` draws, with syntax highlighting inside the lines. */
import type { DiffLine } from "@horus/shared/ui";
import { escapeHtml, highlightLines } from "./highlight.ts";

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
