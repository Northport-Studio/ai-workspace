/** The one way a markdown-it renderer is made: raw HTML is never rendered, so output only holds what Markdown can express. */
import MarkdownIt from "markdown-it";

export interface MarkdownOptions {
	/** markdown-it's preset: `default` (GFM tables and strikethrough) or plain `commonmark`. */
	preset?: "default" | "commonmark";
	/** Bare web addresses become links (the option; the `commonmark` preset also needs the rule enabled). */
	linkify?: boolean;
	/** `false`: `![alt](src)` stays text, so nothing makes the browser fetch from where the text points. */
	images?: boolean;
	/** `## Heading {#id}`: the anchor is taken off the text and becomes the heading's id. */
	headingIds?: boolean;
}

const ANCHOR = /\s*\{#([a-z0-9-]+)\}\s*$/;

export function createMarkdown(o: MarkdownOptions = {}): MarkdownIt {
	const md = new MarkdownIt(o.preset ?? "default", { html: false, linkify: o.linkify ?? false });
	if (o.images === false) md.disable("image");
	if (o.headingIds)
		md.core.ruler.push("heading_anchor", (state) => {
			const tokens = state.tokens;
			for (let i = 0; i < tokens.length; i++) {
				if (tokens[i]!.type !== "heading_open") continue;
				const inline = tokens[i + 1];
				const match = inline?.content.match(ANCHOR);
				if (!inline || !match) continue;
				inline.content = inline.content.slice(0, match.index);
				const last = inline.children?.at(-1);
				if (last?.type === "text") last.content = last.content.replace(ANCHOR, "");
				tokens[i]!.attrSet("id", match[1]!);
			}
		});
	return md;
}
