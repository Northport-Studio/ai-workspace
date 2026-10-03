/**
 * What the Markdown pages built into the site share: the legal documents
 * (`docs/legal`) and the product docs (`docs/public`). Raw HTML in the files
 * is never rendered, so the pages only ever contain what Markdown can express.
 */
import MarkdownIt from "markdown-it";

/** A Markdown renderer without raw HTML, where `## Heading {#id}` gives the heading that id. */
export function createMarkdown(): MarkdownIt {
	const md = new MarkdownIt({ html: false, linkify: false, typographer: false });
	// `## 7. How long we keep it {#retention}`: the anchor is taken off the text and becomes the heading's id.
	md.core.ruler.push("heading_anchor", (state) => {
		const tokens = state.tokens;
		for (let i = 0; i < tokens.length; i++) {
			if (tokens[i]!.type !== "heading_open") continue;
			const inline = tokens[i + 1];
			const match = inline?.content.match(/\s*\{#([a-z0-9-]+)\}\s*$/);
			if (!inline || !match) continue;
			inline.content = inline.content.slice(0, match.index);
			const last = inline.children?.at(-1);
			if (last?.type === "text") last.content = last.content.replace(/\s*\{#[a-z0-9-]+\}\s*$/, "");
			tokens[i]!.attrSet("id", match[1]!);
		}
	});
	return md;
}

/** The small part of YAML the front matter uses: `key: value` scalars and one-level `- item` lists. */
export function parseFrontMatter(source: string, file: string): { data: Record<string, string | string[]>; body: string } {
	source = source.replace(/\r\n/g, "\n");
	const match = source.match(/^---\n([\s\S]*?)\n---\n?/);
	if (!match) throw new Error(`${file}: no front matter`);
	const data: Record<string, string | string[]> = {};
	let list: string[] | null = null;
	for (const line of match[1]!.split("\n")) {
		if (!line.trim()) continue;
		const item = line.match(/^\s+-\s+(.*)$/);
		if (item) {
			if (!list) throw new Error(`${file}: list item outside a list: ${line}`);
			list.push(unquote(item[1]!));
			continue;
		}
		const pair = line.match(/^([a-zA-Z]+):\s*(.*)$/);
		if (!pair) throw new Error(`${file}: cannot read front matter line: ${line}`);
		if (pair[2] === "") data[pair[1]!] = list = [];
		else {
			data[pair[1]!] = unquote(pair[2]!);
			list = null;
		}
	}
	return { data, body: source.slice(match[0].length) };
}

const unquote = (value: string): string => (/^".*"$/.test(value) ? JSON.parse(value) : value);
