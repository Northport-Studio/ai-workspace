import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Block } from "@yard/shared/canvas";
import { readReference, type Reference } from "@yard/shared/doc";
import { formatDateTime } from "@yard/shared/status";
import MarkdownIt from "markdown-it";
import { escapeHtml as esc } from "../email-layout.ts";
import { tokenVariables } from "../status/page.ts";

/**
 * A shared doc as a plain HTML page anyone with its link can read (`/d/<token>`): no script, no cookies, no sign-in
 * (docs/public/features/sharing-and-roles.md → Share a doc outside the organization). Only the doc's own words and its
 * pictures go out. References into the workspace (other docs, branches, pull requests) read as their labels;
 * prototypes, canvases, repositories, code, cards and other blocks as a "not included" line, without their content;
 * the questions an agent asked in the doc are left out. Nothing links back into the workspace.
 */

/** What the page is made from, read from the doc's document. */
export interface SharedDoc {
	title: string;
	markdown: string;
	/** The blocks of the document the doc is in, by id: a placed picture is one of them. */
	blocks: Map<string, Block>;
	/** Where that document's files are from the workspace home: "" or `sheets/<id>/`. */
	prefix: string;
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
/** A workspace path a picture may be read from: relative, without `..`, a picture by its name. */
const isPicturePath = (path: string) => IMAGE_EXT.test(path) && !/^[a-z][a-z0-9+.-]*:/i.test(path) && !path.startsWith("/") && !path.split("/").includes("..");

/** What one render met: the workspace paths of the pictures it shows, which are the only files `/d/<token>/files/` serves. */
interface Env {
	doc: SharedDoc;
	/** The page's address relative to itself (`<token>`), so the pictures resolve under it behind any path prefix. */
	base: string;
	images: Set<string>;
}

const omitted = (label: string) => `<span class="omitted">${esc(label)} — not included in the shared view</span>`;

function picture(env: Env, path: string, alt: string): string {
	const full = `${env.doc.prefix}${path}`;
	env.images.add(full);
	const src = `${env.base}/files/${full.split("/").map(encodeURIComponent).join("/")}`;
	return `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy">`;
}

const BLOCK_NAMES: Partial<Record<Block["type"], string>> = { prototype: "A prototype", repo: "A repository", code: "Code", link: "A link", note: "A note", file: "A file", spec: "A spec", goal: "A goal" };

function reference(env: Env, ref: Reference): string {
	const label = ref.title || ref.target;
	switch (ref.kind) {
		case "image":
		case "file":
			return isPicturePath(ref.target) ? picture(env, ref.target, label) : omitted(label);
		case "link":
			return /^https?:\/\//i.test(ref.target) ? `<a href="${esc(ref.target)}" rel="noopener noreferrer nofollow">${esc(label)}</a>` : esc(label);
		case "block": {
			const block = env.doc.blocks.get(ref.target);
			if (block && (block.type === "image" || block.type === "file") && isPicturePath(block.file)) return picture(env, block.file, ref.title || block.title);
			return omitted(ref.title || (block && "title" in block && typeof block.title === "string" && block.title) || (block && BLOCK_NAMES[block.type]) || "A block");
		}
		case "doc":
		case "branch":
		case "pr":
			return esc(label);
		default:
			// Prototypes, canvases, repositories, code, projects and research.
			return omitted(label);
	}
}

function markdown(): MarkdownIt {
	const md = new MarkdownIt({ html: false, linkify: true, typographer: false });
	// Only links out to the web and mail: a relative link would point into the API, anything else is text.
	md.validateLink = (url) => /^(https?:|mailto:)/i.test(url.trim());
	md.inline.ruler.before("link", "yard_reference", (state, silent) => {
		if (state.src.charCodeAt(state.pos) !== 0x5b || state.src.charCodeAt(state.pos + 1) !== 0x5b) return false;
		const found = readReference(state.src.slice(state.pos));
		if (!found) return false;
		if (!silent) state.push("yard_reference", "", 0).meta = found.ref;
		state.pos += found.length;
		return true;
	});
	md.renderer.rules.yard_reference = (tokens, i, _options, env: Env) => reference(env, tokens[i]!.meta as Reference);
	// A picture written as Markdown: a workspace path is served like a placed one; a picture from another site is not
	// loaded (it would tell that site who reads the doc) and reads as its description.
	md.renderer.rules.image = (tokens, i, _options, env: Env) => {
		const token = tokens[i]!;
		const alt = token.content || "Picture";
		let src = token.attrGet("src") ?? "";
		try {
			src = decodeURI(src);
		} catch {}
		return isPicturePath(src) ? picture(env, src, alt) : esc(alt);
	};
	md.validateLink = ((validate) => (url: string) => validate(url) || isPicturePath(url))(md.validateLink);
	md.renderer.rules.link_open = (tokens, i, options, _env, self) => {
		tokens[i]!.attrSet("rel", "noopener noreferrer nofollow");
		return self.renderToken(tokens, i, options);
	};
	const fence = md.renderer.rules.fence!;
	md.renderer.rules.fence = (tokens, i, options, env, self) => {
		const info = tokens[i]!.info.trim().split(/\s+/)[0];
		// An agent's question belongs to its chat, which stays in the workspace.
		if (info === "question") return "";
		if (info === "cards") return `<p>${omitted("Cards")}</p>`;
		return fence(tokens, i, options, env, self);
	};
	// Task lists read as boxes, ticked or not.
	md.core.ruler.push("yard_tasks", (state) => {
		for (const token of state.tokens) {
			const first = token.type === "inline" ? token.children?.[0] : undefined;
			if (first?.type !== "text") continue;
			const box = /^\[([ xX])\]\s+/.exec(first.content);
			if (box) first.content = `${box[1] === " " ? "☐" : "☑"} ${first.content.slice(box[0].length)}`;
		}
	});
	return md;
}

let parser: MarkdownIt | null = null;

/** The doc's body as HTML, and the pictures it shows. */
export function renderBody(doc: SharedDoc, token: string): { html: string; images: Set<string> } {
	parser ??= markdown();
	const env: Env = { doc, base: token, images: new Set() };
	return { html: parser.render(doc.markdown, env), images: env.images };
}

const PAGE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font-family:"Atkinson Hyperlegible Next",system-ui,-apple-system,"Segoe UI",sans-serif;font-size:1rem;line-height:1.6}
a{color:var(--accent-text);text-underline-offset:2px}
a:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.wrap{max-width:760px;margin:0 auto;padding:40px 16px 64px}
.badge{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px;border-radius:6px;background:var(--surface-hover);color:var(--text-muted);font-size:.8125rem;font-weight:500}
h1.title{margin:12px 0 24px;font-size:2rem;line-height:2.5rem;font-weight:700;overflow-wrap:anywhere}
.doc{overflow-wrap:anywhere}
.doc h1,.doc h2,.doc h3,.doc h4,.doc h5,.doc h6{line-height:1.3;margin:1.6em 0 .5em;font-weight:700}
.doc h1{font-size:1.5rem}.doc h2{font-size:1.25rem}.doc h3{font-size:1.0625rem}.doc h4,.doc h5,.doc h6{font-size:1rem}
.doc>:first-child{margin-top:0}
.doc p,.doc ul,.doc ol,.doc pre,.doc blockquote,.doc table{margin:0 0 1em}
.doc ul,.doc ol{padding-left:1.5em}
.doc li>p{margin:0}
.doc code,.doc pre{font-family:"Atkinson Hyperlegible Mono",ui-monospace,"SF Mono",Menlo,monospace;font-size:.875rem}
.doc :not(pre)>code{background:var(--surface-hover);border-radius:4px;padding:.1em .35em}
.doc pre{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:12px 14px;overflow-x:auto;white-space:pre}
.doc blockquote{border-left:3px solid var(--line-strong);margin-left:0;padding-left:14px;color:var(--text-muted)}
.doc hr{border:0;border-top:1px solid var(--line);margin:2em 0}
.doc table{display:block;max-width:100%;overflow-x:auto;border-collapse:collapse}
.doc th,.doc td{border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top}
.doc th{background:var(--surface)}
.doc img{display:block;max-width:100%;height:auto;margin:.5em 0;border-radius:8px;border:1px solid var(--line)}
.omitted{display:inline-block;padding:2px 8px;border:1px dashed var(--line-strong);border-radius:6px;color:var(--text-muted);font-size:.875rem}
.message{padding:24px;border:1px solid var(--line);border-radius:10px;background:var(--surface)}
.message h1{margin:0 0 8px;font-size:1.25rem;line-height:1.75rem}
.message p{margin:0;color:var(--text-muted)}
footer{margin-top:48px;padding-top:16px;border-top:1px solid var(--line);display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 16px;font-size:.875rem;line-height:1.25rem;color:var(--text-muted)}
`;

let styles: { css: string; hash: string } | null = null;

/** Read once: the design tokens in both themes and the page's own rules, with the hash the CSP allows. */
function stylesheet(): { css: string; hash: string } {
	if (styles) return styles;
	let tokens = "";
	try {
		tokens = tokenVariables(readFileSync(Bun.resolveSync("@yard/shared/ui/tokens.css", import.meta.dir), "utf8"));
	} catch (err) {
		console.error(JSON.stringify({ tag: "doc_share_tokens_unreadable", error: String(err) }));
	}
	const css = `${tokens}\n${PAGE_CSS}`;
	styles = { css, hash: createHash("sha256").update(css).digest("base64") };
	return styles;
}

/** The tokens and reading styles of a shared doc: also what a project's Markdown page is shown with (`lib/pages/host.ts`). */
export const readingStylesheet = (): string => stylesheet().css;

/** Its one stylesheet and its own pictures; no script, no forms, never in a frame. */
export function shareCsp(): string {
	return `default-src 'none'; style-src 'sha256-${stylesheet().hash}'; img-src 'self' data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;
}

function shell(title: string, body: string, footer: string): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${esc(title)}</title>
<link rel="icon" href="data:,">
<style>${stylesheet().css}</style>
</head>
<body>
<div class="wrap">
${body}
<footer>${footer}</footer>
</div>
</body>
</html>`;
}

/** The shared doc's page. `readAt` is when its text was read, which is what it shows. */
export function renderSharedDocPage(input: { doc: SharedDoc; token: string; workspaceName: string; readAt: Date }): string {
	const { html } = renderBody(input.doc, input.token);
	const title = input.doc.title.trim() || "Untitled";
	const at = input.readAt.toISOString();
	return shell(
		title,
		`<main><span class="badge">View only</span><h1 class="title">${esc(title)}</h1><article class="doc">${html}</article></main>`,
		`<span>Shared from ${esc(input.workspaceName)} · View only · Made with Yard</span><span>As of <time datetime="${esc(at)}">${esc(formatDateTime(at))}</time></span>`,
	);
}

/** "Not valid", "can't be shown right now", "too many requests": a short message, the same for every link it answers. */
export function renderShareMessage(input: { heading: string; text: string }): string {
	return shell(input.heading, `<main class="message"><h1>${esc(input.heading)}</h1><p>${esc(input.text)}</p></main>`, "<span>Made with Yard</span>");
}
