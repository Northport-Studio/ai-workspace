/**
 * The product docs, read from `docs/public/**.md` when the app is built and
 * rendered to HTML for the prerendered pages under `/docs`. The format is in
 * `docs/public/README.md`. A page that cannot be read (front matter missing
 * or malformed, a link to a page that does not exist, an unknown demo) stops
 * the build instead of shipping a broken page.
 */
import { createMarkdown, parseFrontMatter } from "#lib/marketing/markdown.ts";
import { DEMO_IDS } from "./demos/index.ts";

/** The sidebar's sections, in order. */
export const SECTIONS = ["Start", "Install", "Features", "Tutorials", "Reference", "Examples & tips"] as const;
export type Section = (typeof SECTIONS)[number];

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
	order: number;
	/** `YYYY-MM-DD`: when the page was last brought in line with the code. */
	updated: string;
	/** Repository paths or globs of the code the page describes (`bun run check:docs`). */
	covers: string[];
	parts: DocPart[];
	headings: DocHeading[];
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

interface Env {
	file: string;
	slug: string;
	headings: DocHeading[];
}

const md = createMarkdown();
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
			const base = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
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
			token.attrSet("href", docHref(target) + (match[2] ?? ""));
		}
	}
});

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
	const order = Number(text("order"));
	if (!Number.isInteger(order)) throw new Error(`${file}: order must be a whole number`);
	const updated = text("updated");
	if (!/^\d{4}-\d{2}-\d{2}$/.test(updated)) throw new Error(`${file}: updated must be YYYY-MM-DD`);
	const covers = data.covers;
	if (!Array.isArray(covers) || covers.length === 0) throw new Error(`${file}: front matter needs a \`covers\` list`);
	const env: Env = { file, slug, headings: [] };
	return { slug, title: text("title"), description: text("description"), section, order, updated, covers, parts: render(body, env), headings: env.headings };
}

const pages: DocPage[] = Object.entries(sources)
	.filter(([path]) => !path.endsWith("/README.md"))
	.map(([path, source]) => read(path, source))
	.sort((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) || a.order - b.order || a.title.localeCompare(b.title));

export const docPages = (): DocPage[] => pages;

export function docPage(slug: string): DocPage | undefined {
	return pages.find((p) => p.slug === slug);
}

/** The sidebar: each section with its pages, in reading order. */
export function docNav(): { section: Section; pages: { slug: string; title: string }[] }[] {
	return SECTIONS.map((section) => ({ section, pages: pages.filter((p) => p.section === section).map(({ slug, title }) => ({ slug, title })) })).filter((s) => s.pages.length > 0);
}

/** The pages before and after this one in reading order. */
export function neighbours(slug: string): { prev?: { slug: string; title: string }; next?: { slug: string; title: string } } {
	const i = pages.findIndex((p) => p.slug === slug);
	const pick = (p: DocPage | undefined) => (p ? { slug: p.slug, title: p.title } : undefined);
	return i < 0 ? {} : { prev: pick(pages[i - 1]), next: pick(pages[i + 1]) };
}

/** "October 3, 2026". */
export function updatedDate(page: DocPage): string {
	return new Date(`${page.updated}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}
