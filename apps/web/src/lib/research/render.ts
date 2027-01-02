/**
 * A research doc's Markdown as HTML for the reader: markdown-it with raw HTML off (what the doc says is text, never
 * markup), links to other research opened where that doc is, and the numbered citations as links to the sources list.
 */
import { createMarkdown } from "@yard/shared/markdown";
import { citeHtml, withoutSources } from "./research.ts";

const md = createMarkdown({ linkify: true });

/** `[[research:res_…]](Title)` and `[Title](res_…)`. */
const TO_RESEARCH = /\[\[research:(res_[0-9A-Za-z]+)\]\]\(([^)\n]*)\)|\[([^\]\n]+)\]\((res_[0-9A-Za-z]+)\)/g;

/** Links to other research as ordinary ones; what `href` does not know stays as its title. Code is left alone. */
export function linkResearch(markdown: string, href: (id: string) => string | undefined): string {
	return markdown
		.split(/(```[\s\S]*?```|`[^`\n]*`)/)
		.map((part, i) =>
			i % 2 === 1
				? part
				: part.replace(TO_RESEARCH, (_, id1: string | undefined, title1: string | undefined, title2: string | undefined, id2: string | undefined) => {
						const to = href((id1 ?? id2)!);
						const title = title1 ?? title2 ?? "";
						return to ? `[${title}](${to})` : title;
					}),
		)
		.join("");
}

export function researchHtml(markdown: string, sources: number, href: (id: string) => string | undefined = () => undefined): string {
	return citeHtml(md.render(linkResearch(withoutSources(markdown), href)), sources);
}
