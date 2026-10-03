/**
 * The legal documents, read from `docs/legal/*.md` when the app is built and
 * rendered to HTML for the prerendered legal pages. The Markdown is the
 * source of truth: front matter for the facts about a document (title,
 * effective date, version, the "In short." list), the body for its text.
 * `docs/legal/README.md` describes the format.
 *
 * The files are ours, not users': still, raw HTML in them is not rendered,
 * so the pages only ever contain what Markdown can express.
 */
import MarkdownIt from "markdown-it";
import { LEGAL } from "./legal.ts";

export interface LegalDoc {
	slug: string;
	title: string;
	description: string;
	/** `YYYY-MM-DD`. */
	effective: string;
	version: number;
	/** The "In short." items, as HTML. */
	summary: string[];
	html: string;
}

const sources = import.meta.glob("../../../../../docs/legal/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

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

/** The small part of YAML the front matter uses: `key: value` scalars and one-level `- item` lists. */
function parseFrontMatter(source: string, file: string): { data: Record<string, string | string[]>; body: string } {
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

/** `{{operator}}` and the like, from `LEGAL`; an unknown name stops the build instead of shipping a hole. */
function fill(text: string, file: string): string {
	return text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
		const value = (LEGAL as Record<string, string>)[key];
		if (value === undefined) throw new Error(`${file}: unknown placeholder {{${key}}}`);
		return value;
	});
}

function read(path: string, source: string): LegalDoc {
	const file = path.split("/").pop()!;
	const { data, body } = parseFrontMatter(source, file);
	const text = (key: string): string => {
		const value = data[key];
		if (typeof value !== "string" || !value) throw new Error(`${file}: front matter needs \`${key}\``);
		return value;
	};
	const slug = text("slug");
	if (`${slug}.md` !== file) throw new Error(`${file}: slug \`${slug}\` does not match the file name`);
	const effective = text("effective");
	if (!/^\d{4}-\d{2}-\d{2}$/.test(effective)) throw new Error(`${file}: effective must be YYYY-MM-DD`);
	const version = Number(text("version"));
	if (!Number.isInteger(version) || version < 1) throw new Error(`${file}: version must be a whole number from 1`);
	const summary = data.summary;
	return {
		slug,
		title: text("title"),
		description: fill(text("description"), file),
		effective,
		version,
		summary: Array.isArray(summary) ? summary.map((s) => md.renderInline(fill(s, file))) : [],
		html: md.render(fill(body, file)),
	};
}

const docs: LegalDoc[] = Object.entries(sources)
	.filter(([path]) => !path.endsWith("/README.md"))
	.map(([path, source]) => read(path, source))
	.sort((a, b) => a.slug.localeCompare(b.slug));

export const legalDocs = (): LegalDoc[] => docs;

export function legalDoc(slug: string): LegalDoc | undefined {
	return docs.find((d) => d.slug === slug);
}

/** "October 2, 2026", the way the pages have always said it. */
export function effectiveDate(doc: LegalDoc): string {
	return new Date(`${doc.effective}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}
