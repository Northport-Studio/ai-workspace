/**
 * What a message's file is, as its card says it: the kind of badge, its size, and a PDF's pages or a table's rows
 * (`PDF · 12 pages · 6.4 MB`, `CSV · 1,204 rows · 84 KB`). Read from the file's bytes, in the browser.
 */
import { extensionOf, formatBytes } from "@yard/shared/ui/app/composer/attachment-kind.ts";

/** What a file shows in place of a picture: a PDF badge, a table, or its extension. */
export type FileBadge = "pdf" | "table" | "other";

/** What is known of a file: all optional, a card says what it has. */
export interface FileFacts {
	size?: number;
	pages?: number;
	rows?: number;
}

const TABLE_EXT = new Set(["csv", "tsv", "xlsx", "xls", "ods", "numbers"]);
/** Larger files are not read for their pages or rows: the size is enough. */
export const FACTS_MAX_BYTES = 20 * 1024 * 1024;

export function fileBadge(name: string): FileBadge {
	const ext = extensionOf(name);
	return ext === "pdf" ? "pdf" : TABLE_EXT.has(ext) ? "table" : "other";
}

/** A PDF's page count, from its page objects; null when none are found (a compressed object stream). */
export function pdfPages(text: string): number | null {
	const count = text.match(/\/Type\s*\/Page(?![a-zA-Z])/g)?.length ?? 0;
	return count || null;
}

/** A CSV or TSV's data rows: its non-empty lines after the header. */
export function tableRows(text: string): number {
	const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
	return Math.max(0, lines.length - 1);
}

/** Reads the facts a card shows from a file's bytes. */
export async function factsOf(name: string, blob: Blob): Promise<FileFacts> {
	const facts: FileFacts = { size: blob.size };
	if (blob.size > FACTS_MAX_BYTES) return facts;
	const ext = extensionOf(name);
	if (ext === "pdf") {
		const pages = pdfPages(new TextDecoder("latin1").decode(await blob.arrayBuffer()));
		if (pages) facts.pages = pages;
	} else if (ext === "csv" || ext === "tsv") {
		facts.rows = tableRows(await blob.text());
	}
	return facts;
}

const plural = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

/** A sent file's line: `PDF · 12 pages · 6.4 MB`. */
export function fileNote(name: string, facts: FileFacts): string {
	return [extensionOf(name).toUpperCase(), facts.pages ? plural(facts.pages, "page") : "", facts.rows !== undefined ? plural(facts.rows, "row") : "", facts.size !== undefined ? formatBytes(facts.size) : ""].filter(Boolean).join(" · ");
}

/** A staged file's line in the composer: `Pasted · 412 KB`, `4 pages · 1.8 MB`, `CSV · 84 KB`, `Uploading · 62%`. */
export function stagedNote(name: string, facts: FileFacts & { pasted?: boolean; progress?: number; error?: string }): string {
	if (facts.error) return facts.error;
	if (facts.progress !== undefined && facts.progress < 1) return `Uploading · ${Math.round(facts.progress * 100)}%`;
	const size = facts.size !== undefined ? formatBytes(facts.size) : "";
	if (facts.pasted) return ["Pasted", size].filter(Boolean).join(" · ");
	if (facts.pages) return [plural(facts.pages, "page"), size].filter(Boolean).join(" · ");
	return [extensionOf(name).toUpperCase(), size].filter(Boolean).join(" · ");
}
