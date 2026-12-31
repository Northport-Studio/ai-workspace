/**
 * A research doc's sections as HTML for the reader: markdown-it with raw HTML off (what the doc says is text, never
 * markup), then the numbered citations as links to the sources list.
 */
import { createMarkdown } from "@yard/shared/markdown";
import { citeHtml } from "./research.ts";

const md = createMarkdown({ linkify: true });

export function sectionHtml(markdown: string, sources: number): string {
	return citeHtml(md.render(markdown), sources);
}
