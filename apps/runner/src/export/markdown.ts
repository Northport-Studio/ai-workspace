/**
 * A doc as a Markdown file (plan A33): its title as the `# heading`, then its page, with references written as their
 * labels so the file reads on its own outside Yard. The PDF and Word exports start from this text too.
 */
import { referencesAsText } from "@yard/shared/doc";

/** A file name for a doc's title: what any file system takes, never empty. */
export function exportName(title: string, ext: string): string {
	const name = title
		.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 120);
	return `${name || "Untitled"}.${ext}`;
}

/** The exported text: `# Title`, a blank line, the page (as its file has it, embeds labelled). */
export function docMarkdown(title: string, page: string): string {
	const body = referencesAsText(page).replace(/\s+$/, "");
	return `# ${title.trim() || "Untitled"}\n\n${body}\n`;
}
