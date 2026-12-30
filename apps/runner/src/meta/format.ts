/**
 * The shapes of a bundle's `.meta/` mirrors (DM23), pure. The API serialises the database rows; the runner checks what
 * arrives before it is written: `.json` files are one JSON value, `.jsonl` files one JSON value per line, each written
 * back canonically (one line each, a newline at the end), so a mirror is always readable whatever was sent.
 */

/** Which mirror a `.meta/` file name is. */
export type MetaKind = "json" | "jsonl";

const FILE = /^(item\.json|chat\.jsonl|comments\.jsonl|state\.json|runs\/[A-Za-z0-9_-]{1,64}\.json)$/;

export const isMetaFile = (file: string): boolean => FILE.test(file);
export const metaKind = (file: string): MetaKind => (file.endsWith(".jsonl") ? "jsonl" : "json");

export class MetaFormatError extends Error {}

/** Canonical text of a JSON mirror. */
export const formatJson = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** Canonical text of a JSONL mirror: one record per line. An empty list is an empty file. */
export const formatJsonl = (records: readonly unknown[]): string => records.map((r) => `${JSON.stringify(r)}\n`).join("");

/** Parses a JSONL mirror (blank lines ignored). Throws `MetaFormatError` on a line that is not JSON. */
export function parseJsonl(text: string): unknown[] {
	const out: unknown[] = [];
	for (const [i, line] of text.split("\n").entries()) {
		if (!line.trim()) continue;
		try {
			out.push(JSON.parse(line));
		} catch {
			throw new MetaFormatError(`line ${i + 1} is not JSON`);
		}
	}
	return out;
}

/** What is written for `file` given the text sent: validated and made canonical. Throws `MetaFormatError`. */
export function canonicalMeta(file: string, data: string): string {
	if (!isMetaFile(file)) throw new MetaFormatError(`not a .meta file: ${JSON.stringify(file)}`);
	if (metaKind(file) === "jsonl") return formatJsonl(parseJsonl(data));
	try {
		return formatJson(JSON.parse(data));
	} catch {
		throw new MetaFormatError(`${file} is not JSON`);
	}
}
