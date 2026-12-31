/**
 * The product docs, read from `docs/public/**.md` when the app is built and
 * rendered to HTML for the prerendered pages under `/docs`. The format is in
 * `docs/public/README.md`. A page that cannot be read (front matter missing
 * or malformed, a link to a page that does not exist, an unknown demo) stops
 * the build instead of shipping a broken page.
 */
import { createMarkdown } from "@yard/shared/markdown";
import { parseFrontMatter } from "#lib/marketing/markdown.ts";
import type { IconName } from "@yard/shared/ui";
import { fullSlug } from "@yard/shared";
import { backlinkIndex, type Backlink } from "./backlinks.ts";
import { DEMO_IDS } from "./demos/index.ts";
import { TOPICS, topicOf, type DocTopic } from "./topics.ts";

/** The sidebar's sections, in Diátaxis order: learn, then do, then look up, then set up. */
export const SECTIONS = ["Start", "Tutorials", "How-to", "Reference", "Install"] as const;
export type Section = (typeof SECTIONS)[number];

/** How-to pages are grouped by the task they help with, in this order. */
export const HOWTO_GROUPS = ["Plan in docs", "Run a project", "Work together", "Connect and configure", "Examples and tips"] as const;

/** A run of rendered Markdown, or a live demo placed by a ```` ```demo <id> ```` fence. */
export type DocPart = { kind: "html"; html: string } | { kind: "demo"; id: string };

export interface DocHeading {
	id: string;
	text: string;
	level: 2 | 3;
}

export interface DocPage {
	/** The path under `docs/public` without `.md`, and the page's address under `/docs`. */
	slug: string;
	title: string;
	description: string;
	section: Section;
	/** The task a How-to page belongs to (`group` in its front matter). */
	group?: string;
	order: number;
	/** `YYYY-MM-DD`: when the page was last brought in line with the code. */
	updated: string;
	/** Repository paths or globs of the code the page describes (`bun run check:docs`). */
	covers: string[];
	parts: DocPart[];
	headings: DocHeading[];
	/** The page's words without markup, for search. */
	text: string;
	/** Minutes to read it, at about 200 words a minute; at least one. */
	minutes: number;
	/** The pages it links to (slugs), for "Linked to this page" on theirs (`docBacklinks`). */
	links: string[];
}

const ROOT = "../../../../../docs/public/";
const sources = import.meta.glob("../../../../../docs/public/**/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** Every page's slug, known before any page is rendered so links between pages can be checked. */
const slugs = new Set(
	Object.keys(sources)
		.filter((path) => !path.endsWith("/README.md"))
		.map((path) => path.slice(ROOT.length, -".md".length)),
);

export const docHref = (slug: string): string => (slug === "index" ? "/docs" : `/docs/${slug}`);

/** Where the docs' Markdown is kept: "Edit this page" opens a page's file there. */
const DOCS_REPO = "https://github.com/Northport-Studio/ai-workspace/blob/main/docs/public";

/** "Edit this page": the page's Markdown file on GitHub; null for an address that is not a page of `docs/public` (the API reference). */
export const docEditHref = (slug: string): string | null => (pages.some((page) => page.slug === slug) ? `${DOCS_REPO}/${slug}.md` : null);

interface Env {
	file: string;
	slug: string;
	headings: DocHeading[];
	/** The pages this one links to, for "Linked to this page" on theirs. */
	links: string[];
}

const md = createMarkdown({ headingIds: true });
type Token = ReturnType<typeof md.parse>[number];

// Headings without an explicit `{#id}` get one from their text; `##` and `###` make the "On this page" list.
md.core.ruler.push("heading_ids", (state) => {
	const env = state.env as Env;
	const used = new Set<string>();
	const tokens = state.tokens;
	for (let i = 0; i < tokens.length; i++) {
		const open = tokens[i]!;
		if (open.type !== "heading_open") continue;
		const inline = tokens[i + 1]!;
		const text = (inline.children ?? []).filter((t) => t.type === "text" || t.type === "code_inline").map((t) => t.content).join("");
		let id = open.attrGet("id");
		if (!id) {
			const base = fullSlug(text) || "section";
			id = base;
			for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
			open.attrSet("id", id);
		}
		used.add(id);
		if (open.tag === "h2" || open.tag === "h3") env.headings.push({ id, text, level: open.tag === "h2" ? 2 : 3 });
	}
});

// `./other.md`, `../features/canvas.md#groups`: links between pages are written as file paths and become addresses.
md.core.ruler.push("page_links", (state) => {
	const env = state.env as Env;
	for (const block of state.tokens) {
		for (const token of block.children ?? []) {
			if (token.type !== "link_open") continue;
			const href = token.attrGet("href") ?? "";
			if (/^[a-z]+:|^\/|^#/i.test(href)) continue;
			const match = href.match(/^([^#]+)\.md(#[a-z0-9-]+)?$/);
			if (!match) throw new Error(`${env.file}: a link to another page must end in .md: ${href}`);
			const target = resolve(env.slug, match[1]!);
			if (!slugs.has(target)) throw new Error(`${env.file}: link to a page that does not exist: ${href}`);
			env.links.push(target);
			token.attrSet("href", docHref(target) + (match[2] ?? ""));
		}
	}
});

// `> **Note** …` and `> **Warning** …` become admonitions: a tinted callout (no side edge) with its word as the label.
md.core.ruler.push("admonitions", (state) => {
	const tokens = state.tokens;
	for (let i = 0; i < tokens.length; i++) {
		if (tokens[i]!.type !== "blockquote_open") continue;
		const inline = tokens[i + 2];
		const label = inline?.type === "inline" ? inline.content.match(/^\*\*(Note|Warning|Tip)\*\*/) : null;
		tokens[i]!.attrSet("class", `admonition ${label ? label[1]!.toLowerCase() : "note"}`);
	}
});

// Code tabs: fences next to each other that each name a tab (```` ```sh tab="Windows" ````) are one block with a
// segmented control in its head, the first tab showing (DocsArticle switches them).
const TAB = /\btab="([^"]+)"/;
interface TabMeta {
	tabs: string[];
	tab: number;
}
md.core.ruler.push("code_tabs", (state) => {
	const tokens = state.tokens;
	const tabbed = (token: Token | undefined) => token?.type === "fence" && TAB.test(token.info);
	for (let i = 0; i < tokens.length; i++) {
		if (!tabbed(tokens[i])) continue;
		let end = i;
		while (tabbed(tokens[end + 1])) end++;
		const run = tokens.slice(i, end + 1);
		const tabs = run.map((token) => token.info.match(TAB)![1]!);
		run.forEach((token, tab) => (token.meta = { tabs, tab } satisfies TabMeta));
		i = end;
	}
});

// A code block (Pane's `.p-site-code`) gets a head with its language, or its tabs, and a "Copy" button (DocsArticle
// copies the text of the tab showing).
const LANGUAGES: Record<string, string> = { sh: "Shell", bash: "Shell", shell: "Shell", ts: "TypeScript", typescript: "TypeScript", js: "JavaScript", json: "JSON", yaml: "YAML", yml: "YAML", md: "Markdown", markdown: "Markdown", text: "Text", toml: "TOML", dockerfile: "Dockerfile", svelte: "Svelte", html: "HTML", css: "CSS", sql: "SQL", http: "HTTP" };
const COPY = '<button type="button" class="p-btn sm ghost code-copy" data-copy>Copy</button>';
const fence = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
	const token = tokens[idx]!;
	const lang = token.info.trim().split(/\s+/)[0] ?? "";
	const label = md.utils.escapeHtml(LANGUAGES[lang.toLowerCase()] ?? (lang ? lang : "Code"));
	const meta = token.meta as TabMeta | null;
	const tabs = meta && meta.tabs.length > 1 ? meta : null;
	// The block scrolls sideways when a line is long: it takes focus, so the keyboard can scroll it too.
	const name = tabs ? `${md.utils.escapeHtml(tabs.tabs[tabs.tab]!)} ${label}` : label;
	const pane = tabs ? ` data-code-pane="${tabs.tab}"${tabs.tab ? " hidden" : ""}` : "";
	const block = fence(tokens, idx, options, env, self).replace("<pre>", `<pre tabindex="0" aria-label="${name} code"${pane}>`);
	if (!tabs) return `<div class="p-site-code"><div class="p-site-code-head"><span>${meta ? md.utils.escapeHtml(meta.tabs[0]!) : label}</span>${COPY}</div>${block}</div>`;
	const head =
		tabs.tab === 0
			? `<div class="p-site-code" data-code-tabs><div class="p-site-code-head"><span>${label}</span><div class="p-seg sm" role="group" aria-label="Choose one">${tabs.tabs
					.map((tab, n) => `<button type="button" aria-pressed="${n === 0}" data-code-tab="${n}">${md.utils.escapeHtml(tab)}</button>`)
					.join("")}</div>${COPY}</div>`
			: "";
	return `${head}${block}${tabs.tab === tabs.tabs.length - 1 ? "</div>" : ""}`;
};

// A wide table scrolls sideways inside its own box: it takes focus, so the keyboard can scroll it too.
md.renderer.rules.table_open = () => '<table tabindex="0">\n';

/** `../features/canvas` seen from `tutorials/first-project` is `features/canvas`. */
function resolve(from: string, relative: string): string {
	const parts = from.split("/").slice(0, -1);
	for (const segment of relative.split("/")) {
		if (segment === "..") parts.pop();
		else if (segment !== ".") parts.push(segment);
	}
	return parts.join("/");
}

/** Renders the body, cut into HTML runs at each demo fence. */
function render(body: string, env: Env): DocPart[] {
	const tokens = md.parse(body, env);
	const parts: DocPart[] = [];
	let run: Token[] = [];
	const flush = () => {
		if (run.length) parts.push({ kind: "html", html: md.renderer.render(run, md.options, env) });
		run = [];
	};
	for (const token of tokens) {
		const demo = token.type === "fence" ? token.info.trim().match(/^demo\s+([a-z0-9-]+)$/) : null;
		if (!demo) {
			run.push(token);
			continue;
		}
		if (!DEMO_IDS.includes(demo[1]!)) throw new Error(`${env.file}: unknown demo \`${demo[1]}\``);
		flush();
		parts.push({ kind: "demo", id: demo[1]! });
	}
	flush();
	return parts;
}

function read(path: string, source: string): DocPage {
	const slug = path.slice(ROOT.length, -".md".length);
	const file = `docs/public/${slug}.md`;
	const { data, body } = parseFrontMatter(source, file);
	const text = (key: string): string => {
		const value = data[key];
		if (typeof value !== "string" || !value) throw new Error(`${file}: front matter needs \`${key}\``);
		return value;
	};
	if (text("slug") !== slug) throw new Error(`${file}: slug \`${text("slug")}\` does not match the file's path`);
	const section = text("section") as Section;
	if (!SECTIONS.includes(section)) throw new Error(`${file}: section must be one of ${SECTIONS.join(", ")}`);
	const group = typeof data.group === "string" ? data.group : undefined;
	if (section === "How-to" && !HOWTO_GROUPS.includes(group as (typeof HOWTO_GROUPS)[number])) throw new Error(`${file}: a How-to page needs a group, one of ${HOWTO_GROUPS.join(", ")}`);
	const order = Number(text("order"));
	if (!Number.isInteger(order)) throw new Error(`${file}: order must be a whole number`);
	const updated = text("updated");
	if (!/^\d{4}-\d{2}-\d{2}$/.test(updated)) throw new Error(`${file}: updated must be YYYY-MM-DD`);
	const covers = data.covers;
	if (!Array.isArray(covers) || covers.length === 0) throw new Error(`${file}: front matter needs a \`covers\` list`);
	const env: Env = { file, slug, headings: [], links: [] };
	// The page shows its title as its heading: a body that starts with `# Title` too would say it twice.
	const parts = render(body.replace(/^\s*# [^\n]*\n/, ""), env);
	const words = plain(parts);
	return { slug, title: text("title"), description: text("description"), section, group, order, updated, covers, parts, headings: env.headings, text: words, minutes: Math.max(1, Math.round(words.split(" ").length / 200)), links: env.links };
}

/** The rendered HTML as plain words: tags dropped, entities read, space collapsed. */
function plain(parts: DocPart[]): string {
	return parts
		.map((part) => (part.kind === "html" ? part.html : ""))
		.join(" ")
		.replace(/<[^>]+>/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/\s+/g, " ")
		.trim();
}

/** A page's topic, which every page needs: the hub links every page through its topic. */
function topic(page: DocPage): DocTopic {
	const found = topicOf(page.slug);
	if (!found) throw new Error(`docs/public/${page.slug}.md: the page is in no topic; add its slug to TOPICS in apps/web/src/lib/docs/topics.ts`);
	return found;
}

/** Reading order: by topic, then where the topic lists the page (its own `order` for the pages a prefix brings in). */
const rank = (page: DocPage): [number, number] => {
	const t = topic(page);
	const at = t.slugs.indexOf(page.slug);
	return [TOPICS.indexOf(t), at < 0 ? t.slugs.length + page.order : at];
};

const pages: DocPage[] = Object.entries(sources)
	.filter(([path]) => !path.endsWith("/README.md"))
	.map(([path, source]) => read(path, source))
	.sort((a, b) => {
		const [ta, ia] = rank(a);
		const [tb, ib] = rank(b);
		return ta - tb || ia - ib || a.title.localeCompare(b.title);
	});

for (const t of TOPICS) for (const slug of t.slugs) if (!slugs.has(slug)) throw new Error(`apps/web/src/lib/docs/topics.ts: ${t.label} lists ${slug}, which is not a page of docs/public`);

export const docPages = (): DocPage[] => pages;

const backlinks = backlinkIndex(pages);

/** "Linked to this page": the pages that link to this one, in reading order. */
export const docBacklinks = (slug: string): Backlink[] => backlinks.get(slug) ?? [];

export function docPage(slug: string): DocPage | undefined {
	return pages.find((p) => p.slug === slug);
}

/** A group in the sidebar and a card on the hub: one topic with its pages in reading order. */
export interface DocNavSection {
	id: string;
	/** Its heading. */
	label: string;
	icon: IconName;
	blurb: string;
	lookup: boolean;
	pages: { slug: string; title: string }[];
}

/** Where a page is listed: its topic ("Mods", "Computers"). */
export function docPlace(page: Pick<DocPage, "slug">): string {
	return topicOf(page.slug)?.label ?? "Docs";
}

/** The sidebar and the hub: every topic in order, each with its pages. */
export function docNav(): DocNavSection[] {
	return TOPICS.map((t) => ({
		id: t.id,
		label: t.label,
		icon: t.icon,
		blurb: t.blurb,
		lookup: !!t.lookup,
		pages: pages.filter((page) => topic(page) === t).map((page) => ({ slug: page.slug, title: page.title })),
	}));
}

/** One searchable entry per page and per heading, built when the site is built. */
export interface DocSearchEntry {
	id: string;
	title: string;
	/** Where it is: the page's section, or the page a heading is on. */
	where: string;
	/** The sidebar list it is under (`docPlace`): search results are grouped by it. */
	place: string;
	href: string;
	/** Words it is also found by. */
	text: string;
}

export function docSearchIndex(): DocSearchEntry[] {
	const entries: DocSearchEntry[] = [];
	for (const page of pages) {
		const place = docPlace(page);
		entries.push({ id: page.slug, title: page.title, where: page.section, place, href: docHref(page.slug), text: `${page.description} ${page.text}`.slice(0, 4000) });
		for (const heading of page.headings) entries.push({ id: `${page.slug}#${heading.id}`, title: heading.text, where: page.title, place, href: `${docHref(page.slug)}#${heading.id}`, text: "" });
	}
	return entries;
}

/** A page another one points to: the next-page cards. */
export interface DocLink {
	slug: string;
	title: string;
	description: string;
}

/** The pages before and after this one in reading order. */
export function neighbours(slug: string): { prev?: DocLink; next?: DocLink } {
	const i = pages.findIndex((p) => p.slug === slug);
	const pick = (p: DocPage | undefined) => (p ? { slug: p.slug, title: p.title, description: p.description } : undefined);
	return i < 0 ? {} : { prev: pick(pages[i - 1]), next: pick(pages[i + 1]) };
}

/** "October 3, 2026". */
export function updatedDate(page: DocPage): string {
	return new Date(`${page.updated}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}
