/**
 * Markdown for agent replies. Raw HTML in the source is escaped, links only
 * use safe schemes and open in a new tab, and the `chat-questions` and
 * `chat-actions` fences (the form and the cards are drawn from them
 * separately) are removed. The result is safe for
 * `{@html}`.
 *
 * File names can become links into the Files view: the caller passes
 * `fileHref`, which says where a name leads or null when it is not a file.
 * This module only asks; it knows nothing about which files exist.
 *
 * A link to a workspace file that is made to be saved (a PDF, a spreadsheet, an archive: anything but code and
 * Markdown, or any file whose link's title is "download") is followed by a Download button. It needs `workspaceUrl`.
 */
import type { StateCore, StateInline } from "markdown-it";
import { createMarkdown } from "@yard/shared/markdown";
import { stripChatActions, stripChatQuestions, stripChatSteps } from "@yard/shared/chat";
import { constraintTags, DECISION_STATE_LABEL, mathPlugin, readDecisions, readReference, readSchema, SCHEMA_FOLDED_ROWS, tableFolds, type ConstraintKind, type DecisionRow, type DecisionState, type SchemaTable } from "@yard/shared/doc";
import { githubPillHtml, type GithubPillProps } from "@yard/shared/ui/github-pill.ts";
import { mentionChipHtml, type MentionChipProps } from "@yard/shared/ui/mention-chip.ts";
import type { Reference } from "@yard/shared/doc";
import { readObjectReference, type ObjectReference } from "./object-references.ts";
import { iconSvg } from "@yard/shared/ui/icons.ts";
import { escapeHtml } from "@yard/shared";
import { highlightLines, languageFor } from "#lib/code/highlight.ts";
import { downloadUrl } from "#lib/files/download.ts";
import { previewKind } from "#lib/files/preview-kind.ts";

/** Fence names people write that are not file extensions. */
const ALIASES: Record<string, string> = { typescript: "ts", javascript: "js", python: "py", rust: "rs", ruby: "rb", shell: "sh", console: "sh", golang: "go", "c++": "cpp", docker: "dockerfile" };

/** Highlighted code by `language\ncode`. Filled by `highlightFences`; `renderMarkdown` only reads it. */
const highlighted = new Map<string, string>();
const MAX_CACHED = 200;

const pathFor = (info: string): string => {
	const name = (info.trim().split(/\s+/)[0] ?? "").toLowerCase();
	return name ? `x.${ALIASES[name] ?? name}` : "";
};
const cacheKey = (info: string, code: string) => `${pathFor(info)}\n${code}`;

// A reply must not make the browser fetch from wherever the agent (or text it read) points: images stay as written.
const md = createMarkdown({ linkify: true, images: false });

/** The state tags of a Decisions block (`DecisionsBlock.svelte`), so a table of decisions reads the same here. */
const STATE_CLASS: Record<DecisionState, string> = {
	you: "border-line bg-(--panel) text-fg",
	recommended: "border-ok-text bg-transparent text-ok-text",
	assumed: "border-transparent bg-info-bg text-info-text",
	open: "border-warn bg-warn-bg font-semibold text-warn-text",
	limit: "border-line bg-(--press) font-semibold text-fg",
};

/** A `decisions` fence that reads (`decisions.ts`), as a read-only table; open rows are tinted, as in a doc. */
function decisionsHtml(rows: DecisionRow[]): string {
	const body = rows
		.map((row) => {
			const tag = `<span class="inline-flex items-center whitespace-nowrap rounded-(--r-2) border px-1.5 text-(length:--text-sm)/(--lh) ${STATE_CLASS[row.state]}" data-decision-state="${row.state}">${DECISION_STATE_LABEL[row.state]}</span>`;
			return `<tr class="align-top${row.state === "open" ? " bg-warn-bg" : ""}" data-decision-row="${row.state}"><td class="text-(--text-2)">${escapeHtml(row.key)}</td><td>${escapeHtml(row.value)}</td><td>${tag}</td><td class="text-(--text-2)">${escapeHtml(row.why)}</td></tr>`;
		})
		.join("");
	return `<div class="md-table" role="region" aria-label="Decisions" tabindex="0" data-decisions-block><table><thead><tr><th>Key</th><th>Value</th><th>State</th><th>Why</th></tr></thead><tbody>${body}</tbody></table></div>\n`;
}

/** The constraint tags of a Schema block (`SchemaBlock.svelte`). */
const TAG_CLASS: Record<ConstraintKind, string> = {
	key: "border-line bg-(--press) font-semibold text-fg",
	ref: "border-transparent bg-info-bg text-info-text",
	plain: "border-line bg-(--panel) text-(--text-2)",
};

/**
 * A `schema` fence that reads (`schema-block.ts`), as one read-only table per table of the schema, under its name.
 * Folded as in a doc (`SchemaBlock.svelte`): a table of more than four fields shows its first three and a "Show all N
 * fields" toggle. The toggle is a checkbox in a label, so it works in `{@html}` with no script; the rows past the
 * first three hide while it is off. A printed page has no app styles, so it shows every row and no toggle.
 */
function schemaHtml(tables: SchemaTable[]): string {
	return tables
		.map((table) => {
			const head = `<p class="font-mono font-bold" data-schema-table>${escapeHtml(table.name)}${table.note ? ` <span class="font-sans font-normal text-(--text-2)">· ${escapeHtml(table.note)}</span>` : ""}</p>`;
			const folds = tableFolds(tables, table);
			const rows = table.fields
				.map((field, f) => {
					const tags = constraintTags(field.constraints)
						.map((tag) => `<span class="inline-flex items-center whitespace-nowrap rounded-(--r-2) border px-1.5 text-(length:--text-sm)/(--lh) ${TAG_CLASS[tag.kind]}" data-schema-tag="${tag.kind}">${escapeHtml(tag.text)}</span>`)
						.join(" ");
					const more = folds && f >= SCHEMA_FOLDED_ROWS ? ` hidden group-has-checked/schema:table-row" data-schema-more` : `"`;
					return `<tr class="align-top${more}><td class="font-mono">${escapeHtml(field.name)}</td><td class="font-mono text-(--text-2)">${escapeHtml(field.type)}</td><td>${tags}</td><td class="text-(--text-2)">${escapeHtml(field.note)}</td></tr>`;
				})
				.join("");
			const toggle = folds
				? `<label class="inline-flex cursor-pointer items-center gap-1.5 rounded-(--r-2) text-(length:--text-sm)/(--lh) font-semibold text-fg hover:underline has-focus-visible:focus-ring" data-schema-toggle><input type="checkbox" class="sr-only"><span class="group-has-checked/schema:hidden">Show all ${table.fields.length} fields <span class="font-normal text-(--text-2)">+${table.fields.length - SCHEMA_FOLDED_ROWS} more</span></span><span class="hidden group-has-checked/schema:inline">Show fewer</span></label>`
				: "";
			const body = table.fields.length ? `<div class="md-table" role="region" aria-label="${escapeHtml(table.name || "Table")}" tabindex="0"><table><thead><tr><th>Field</th><th>Type</th><th>Constraints</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table></div>` : "";
			return folds ? `<div class="group/schema" data-schema-fold>${head}${body}${toggle}</div>` : head + body;
		})
		.join("\n");
}

/** A fence that names where it is from (```` ```ts src/routes/uploads.ts:18-24 ````): its path and lines, for the excerpt's head. */
export function excerptOf(info: string): { path: string; from: number | null; to: number | null } | null {
	const [, where] = info.trim().split(/\s+/);
	if (!where || !where.includes("/") && !/\.[a-z0-9]+(:|$)/i.test(where)) return null;
	const match = /^(.+?)(?::(\d+)(?:-(\d+))?)?$/.exec(where);
	if (!match) return null;
	const from = match[2] ? Number(match[2]) : null;
	return { path: match[1]!, from, to: match[3] ? Number(match[3]) : from };
}

md.renderer.rules.fence = (tokens, idx, _options, env) => {
	const token = tokens[idx]!;
	const code = token.content.replace(/\n$/, "");
	// A fence named `decisions` that does not read stays code, as in a doc.
	const decisions = token.info.trim() === "decisions" ? readDecisions(code) : null;
	if (decisions) return decisionsHtml(decisions);
	const schema = token.info.trim() === "schema" ? readSchema(code) : null;
	if (schema) return `<div data-schema-block>${schemaHtml(schema)}</div>\n`;
	const body = highlighted.get(cacheKey(token.info, code)) ?? escapeHtml(code);
	// Focusable so the keyboard can scroll a long line.
	const pre = `<pre class="hljs-host" tabindex="0"><code>${body}</code></pre>\n`;
	const excerpt = excerptOf(token.info);
	if (!excerpt) return pre;
	const lines = excerpt.from ? (excerpt.to && excerpt.to !== excerpt.from ? `, lines ${excerpt.from} to ${excerpt.to}` : `, line ${excerpt.from}`) : "";
	const href = (env as RenderOptions | undefined)?.fileHref?.(excerpt.path) ?? null;
	const open = href ? `<a href="${escapeHtml(href)}" ${FILE_LINK} class="md-excerpt-open">Open</a>` : "";
	return `<figure class="md-excerpt" data-chat-excerpt="${escapeHtml(excerpt.path)}"><figcaption><span>${escapeHtml(excerpt.path)}${lines}</span>${open}</figcaption>${pre}</figure>\n`;
};

// A wide table scrolls inside its own box instead of widening the whole chat; the box takes focus so the keyboard can scroll it.
md.renderer.rules.table_open = () => `<div class="md-table" role="region" aria-label="Table" tabindex="0"><table>\n`;
md.renderer.rules.table_close = () => `</table></div>\n`;

export interface RenderOptions {
	/**
	 * Where a file name leads: an address inside the app, or null when the text
	 * does not name a file that exists. Asked for inline code (`src/a.ts:12`),
	 * links with a relative target, and bare names the linkifier took for a
	 * domain (`spec.md`).
	 */
	fileHref?: (text: string) => string | null;
	/**
	 * Where a relative path in the text loads from (an image, or a link's
	 * target), or null to leave it as written. Without it images are never
	 * drawn: an agent reply must not make the browser fetch from wherever it
	 * points. Previews of Markdown files pass it, for files inside the
	 * workspace.
	 */
	workspaceUrl?: (path: string) => string | null;
	/**
	 * The chip for a link to GitHub, given its address and its text, or null when the address is not one of the
	 * workspace's repositories (it stays a plain link). See `lib/github/links.svelte.ts`.
	 */
	githubPill?: (url: string, text: string | null) => GithubPillProps | null;
	/** The chip for a `[[code:…]]` or `[[repo:…]]` reference at the start of `source`, or its label when there is no chip. */
	referencePill?: (source: string) => { pill: GithubPillProps | null; text: string; length: number } | null;
	/**
	 * The chip for a `[[block:…]]`, `[[file:…]]`, `[[image:…]]`, `[[link:…]]`, `[[doc:…]]` or `[[prototype:…]]`
	 * reference, or null to draw it as its label. Code and repository references stay GitHub chips (`referencePill`).
	 */
	referenceChip?: (ref: Reference) => MentionChipProps | null;
	/**
	 * The chip for an object a `#` pick named (`[[item:SHED-41]](…)`, `[[run:…]]`, `[[app:…]]`, `[[automation:…]]`,
	 * `[[example:…]]`: `object-references.ts`), or null to draw it as its label. Without it they read as their label.
	 */
	objectChip?: (ref: ObjectReference) => MentionChipProps | null;
	/**
	 * Pictures the turn made that the text does not show (paths it only names, files its commands wrote): drawn after
	 * the text as one gallery, those that exist only. Needs `workspaceUrl` and `fileHref`.
	 */
	moreImages?: string[];
	/**
	 * Draws TeX, given it and whether it is a block: `$…$` and `$$…$$` are then read as math (`@yard/shared/doc`'s
	 * `math.ts`), as in a doc. Without it they stay text. The caller loads KaTeX (`@yard/shared/math`); pictures stay
	 * as written.
	 */
	math?: (latex: string, display: boolean) => string;
}

/** What the renderer passes its rules: the options, and the files the text already shows as pictures. */
interface Env extends RenderOptions {
	shown: Set<string>;
}

/** Marks a link that opens a file in the app. */
const FILE_LINK = "data-file-link";
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

const fileHrefOf = (env: unknown, text: string): string | null => (env as RenderOptions | undefined)?.fileHref?.(text) ?? null;

/** Whether the token at `idx` is inside a link's text. */
function insideLink(tokens: { type: string }[], idx: number): boolean {
	let depth = 0;
	for (let i = 0; i < idx; i++) depth += tokens[i]!.type === "link_open" ? 1 : tokens[i]!.type === "link_close" ? -1 : 0;
	return depth > 0;
}

/** What a link's target says about a file: the name as written for a bare `spec.md`, the target itself when it is relative. */
function fileTextOf(tokens: { type: string; content: string }[], idx: number, href: string, auto: boolean): string | null {
	if (auto) {
		// `spec.md` became `http://spec.md`: the text is what was written. A URL typed with its scheme is a URL.
		const text = tokens[idx + 1]?.type === "text" ? tokens[idx + 1]!.content : "";
		return text && !SCHEME.test(text) && !text.startsWith("www.") && !text.includes("@") ? text : null;
	}
	if (SCHEME.test(href) || href.startsWith("//") || href.startsWith("#")) return null;
	try {
		return decodeURI(href);
	} catch {
		return href;
	}
}

/** A path without the line it points at (`a.ts:12`, `a.ts#L12`). */
const withoutLine = (path: string) => path.replace(/(?::\d+(?:[:-]\d+)?|#L\d+.*)$/, "");

/** The file a path names is something to save rather than read in place: not code, not Markdown. */
const savable = (path: string) => {
	const kind = previewKind(withoutLine(path));
	return kind !== "code" && kind !== "markdown";
};

/** The Download button after a link to the file `path`, served at `url`. */
function downloadButton(path: string, url: string): string {
	const name = fileNameOf(withoutLine(path));
	const label = escapeHtml(`Download ${name}`);
	return `<a href="${escapeHtml(downloadUrl(url))}" download="${escapeHtml(name)}" class="file-download" data-file-download aria-label="${label}" title="${label}">${iconSvg("download", 16, 2.25)}</a>`;
}

/** Where the file a link or a name points at is saved from, when it gets a Download button. */
function saveUrlOf(env: unknown, text: string, asked: boolean): string | null {
	if (!asked && !savable(text)) return null;
	return (env as RenderOptions | undefined)?.workspaceUrl?.(text) ?? null;
}

const renderLinkOpen = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
	const token = tokens[idx]!;
	const text = fileTextOf(tokens, idx, token.attrGet("href") ?? "", token.markup === "linkify");
	const file = text ? fileHrefOf(env, text) : null;
	// A relative target written as a link, never a bare name the linkifier guessed at.
	const raw = !file && text && token.markup !== "linkify" ? ((env as RenderOptions | undefined)?.workspaceUrl?.(text) ?? null) : null;
	// A bare name the linkifier guessed at gets the button only when it is a file that exists here.
	const asked = (token.attrGet("title") ?? "").trim().toLowerCase() === "download";
	if (text && (file || raw)) token.meta = { ...(token.meta ?? {}), save: saveUrlOf(env, text, asked), saveName: text };
	if (asked) token.attrs = token.attrs?.filter(([name]) => name !== "title") ?? null;
	if (file) {
		// Inside the app: the router takes it, in this tab.
		token.attrSet("href", file);
		token.attrSet(FILE_LINK, "");
	} else {
		// The file itself, never the relative address resolved against the page.
		if (raw) {
			token.attrSet("href", raw);
			token.attrSet("data-workspace-file", "");
		}
		token.attrSet("target", "_blank");
		token.attrSet("rel", "noopener noreferrer");
	}
	return renderLinkOpen(tokens, idx, options, env, self);
};

const renderLinkClose = md.renderer.rules.link_close ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_close = (tokens, idx, options, env, self) => {
	const html = renderLinkClose(tokens, idx, options, env, self);
	const open = openingOf(tokens, idx);
	const meta = open?.meta as { save?: string | null; saveName?: string } | null | undefined;
	return meta?.save && meta.saveName ? html + downloadButton(meta.saveName, meta.save) : html;
};

/** The `link_open` a `link_close` at `idx` ends. */
function openingOf<T extends { type: string }>(tokens: T[], idx: number): T | null {
	let depth = 0;
	for (let i = idx - 1; i >= 0; i--) {
		const type = tokens[i]!.type;
		if (type === "link_close") depth++;
		else if (type === "link_open" && depth-- === 0) return tokens[i]!;
	}
	return null;
}

const renderCode = md.renderer.rules.code_inline!;
md.renderer.rules.code_inline = (tokens, idx, options, env, self) => {
	const code = renderCode(tokens, idx, options, env, self);
	const text = tokens[idx]!.content;
	const file = insideLink(tokens, idx) ? null : fileHrefOf(env, text);
	if (!file) return code;
	const save = saveUrlOf(env, text, false);
	return `<a href="${escapeHtml(file)}" ${FILE_LINK}>${code}</a>${save ? downloadButton(text, save) : ""}`;
};

const MARKERS = ["chat-questions", "chat-actions"];

/**
 * A reply that is still being written, without a question or action fence
 * that has been opened but not closed yet: the JSON would otherwise show as
 * code until its last line arrives.
 */
export function hideOpenQuestions(text: string): string {
	const at = text.lastIndexOf("```json");
	if (at < 0) return text;
	const rest = text.slice(at + 7);
	if (/\n```/.test(rest)) return text;
	const newline = rest.indexOf("\n");
	const info = (newline < 0 ? rest : rest.slice(0, newline)).trim().toLowerCase();
	// While the first line is being typed, anything that can still become a marker is held back.
	return MARKERS.some((marker) => (newline < 0 ? marker.startsWith(info) : info === marker)) ? text.slice(0, at).trimEnd() : text;
}

/** An image's path as written, its `%20`s read. */
function sourceOf(token: { attrGet(name: string): string | null }): string {
	const written = token.attrGet("src") ?? "";
	try {
		return decodeURI(written);
	} catch {
		return written;
	}
}

md.renderer.rules.image = (tokens, idx, _options, env) => {
	const token = tokens[idx]!;
	const src = sourceOf(token);
	const url = (env as RenderOptions | undefined)?.workspaceUrl?.(src) ?? null;
	const alt = token.content;
	// SVG and HTML are code by kind, so they are never drawn; neither is anything that is not media.
	const kind = url ? previewKind(src) : "other";
	if (!url || (kind !== "image" && kind !== "video" && kind !== "audio")) return escapeHtml(`![${alt}](${src})`);
	// Players take their own clicks: they are not wrapped in a link.
	if (kind !== "image") return `<${kind} src="${escapeHtml(url)}" controls preload="metadata" aria-label="${escapeHtml(alt)}"></${kind}>`;
	const img = `<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" loading="lazy">`;
	if (insideLink(tokens, idx)) return img;
	// The picture opens its file: in the app when the caller knows it, otherwise the file itself in a new tab.
	// The chat opens either in its lightbox instead, by the path as written (`data-chat-image`).
	const file = fileHrefOf(env, src);
	(env as Env | undefined)?.shown?.add(file ?? url);
	return mediaLink(src, url, file, img);
};

const mediaLink = (path: string, url: string, file: string | null, img: string) =>
	file
		? `<a href="${escapeHtml(file)}" ${FILE_LINK} class="chat-media" data-chat-image="${escapeHtml(path)}">${img}</a>`
		: `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" data-workspace-file class="chat-media" data-chat-image="${escapeHtml(path)}">${img}</a>`;

/** The picture an image token shows from the workspace, or null for anything else (a video, a file that is not there to draw). */
function pictureOf(token: { type: string; attrGet(name: string): string | null }, env: unknown): string | null {
	if (token.type !== "image") return null;
	const src = sourceOf(token);
	return previewKind(src) === "image" && (env as RenderOptions | undefined)?.workspaceUrl?.(src) ? src : null;
}

/** A paragraph that holds nothing but pictures, and the breaks and spaces between them. */
function picturesOnly(tokens: StateCore["tokens"], i: number, env: unknown): boolean {
	const open = tokens[i];
	const kids = tokens[i + 1]?.type === "inline" ? tokens[i + 1]!.children : null;
	if (open?.type !== "paragraph_open" || open.hidden || !kids || tokens[i + 2]?.type !== "paragraph_close") return false;
	return kids.some((token) => pictureOf(token, env)) && kids.every((token) => pictureOf(token, env) || token.type === "softbreak" || token.type === "hardbreak" || (token.type === "text" && !token.content.trim()));
}

/** Pictures in a row (on one line, or in paragraphs one after another) are one gallery of thumbnails; a lone one keeps its size. */
function galleries(state: StateCore): void {
	const tokens = state.tokens;
	for (let i = 0; i < tokens.length; i++) {
		if (!picturesOnly(tokens, i, state.env)) continue;
		while (picturesOnly(tokens, i + 3, state.env)) {
			tokens[i + 1]!.children!.push(...tokens[i + 4]!.children!);
			tokens.splice(i + 2, 3);
		}
		if (tokens[i + 1]!.children!.filter((token) => token.type === "image").length < 2) continue;
		tokens[i]!.tag = tokens[i + 2]!.tag = "div";
		tokens[i]!.attrJoin("class", "chat-gallery");
	}
}

const fileNameOf = (path: string) => path.split("/").pop() || path;

/** The pictures of `paths` that exist and the text does not show already, as a gallery after it. */
function moreImagesHtml(paths: string[], env: Env): string {
	const seen = new Set(env.shown);
	const links: string[] = [];
	for (const path of paths) {
		if (previewKind(path) !== "image") continue;
		const file = env.fileHref?.(path) ?? null;
		const url = file ? (env.workspaceUrl?.(path) ?? null) : null;
		if (!file || !url || seen.has(file) || seen.has(url)) continue;
		seen.add(file);
		const name = fileNameOf(path);
		links.push(mediaLink(path, url, file, `<img src="${escapeHtml(url)}" alt="${escapeHtml(name)}" title="${escapeHtml(name)}" loading="lazy">`));
	}
	if (!links.length) return "";
	return `<p class="chat-gallery-label">${links.length === 1 ? "Image" : "Images"} from this turn</p>\n<div class="chat-gallery" data-chat-turn-images>${links.join("")}</div>\n`;
}

md.renderer.rules.gh_pill = (tokens, idx) => githubPillHtml(tokens[idx]!.meta as GithubPillProps);
md.renderer.rules.mention_chip = (tokens, idx) => mentionChipHtml(tokens[idx]!.meta as MentionChipProps);

/** Links to the workspace's repositories on GitHub become chips: the whole link, its text included, is one token. */
function githubLinks(state: StateCore): void {
	const pill = (state.env as RenderOptions | undefined)?.githubPill;
	if (!pill) return;
	for (const block of state.tokens) {
		const kids = block.type === "inline" ? block.children : null;
		if (!kids) continue;
		for (let i = 0; i < kids.length; i++) {
			if (kids[i]!.type !== "link_open") continue;
			const close = kids.findIndex((token, at) => at > i && token.type === "link_close");
			if (close < 0) continue;
			const inner = kids.slice(i + 1, close);
			// A link around a picture or code keeps its own rendering.
			if (inner.some((token) => token.type !== "text")) continue;
			const props = pill(kids[i]!.attrGet("href") ?? "", inner.map((token) => token.content).join("") || null);
			if (!props) continue;
			const token = new state.Token("gh_pill", "", 0);
			token.meta = props;
			kids.splice(i, close - i + 1, token);
		}
	}
}

/**
 * `[[code:…]]` and `[[repo:…]]`, written before repository files were linked on GitHub: a chip when the caller can
 * tell which repository it is, else its label. The other kinds read as their label too: never as a broken link.
 */

/** References drawn as GitHub chips, never as mention chips. */
const GITHUB_KINDS = new Set<Reference["kind"]>(["code", "repo", "pr", "branch", "issue"]);

function references(state: StateInline, silent: boolean): boolean {
	if (state.src.charCodeAt(state.pos) !== 0x5b || state.src.charCodeAt(state.pos + 1) !== 0x5b) return false;
	const source = state.src.slice(state.pos, state.posMax);
	const chipFor = (state.env as RenderOptions | undefined)?.referenceChip;
	if (chipFor) {
		const read = readReference(source);
		// The caller draws the kinds it can (null for the rest); what is on GitHub is a GitHub chip.
		const chip = read && !GITHUB_KINDS.has(read.ref.kind) ? chipFor(read.ref) : null;
		if (read && chip) {
			if (!silent) state.push("mention_chip", "", 0).meta = chip;
			state.pos += read.length;
			return true;
		}
	}
	// An object a `#` pick named (an item, a run, an app, an example): its chip, else its label.
	// Also a doc kind the caller drew no chip for (a run, an app, a doc by its registry id).
	const object = readObjectReference(source);
	if (object) {
		const chip = (state.env as RenderOptions | undefined)?.objectChip?.(object.ref) ?? null;
		if (!silent) {
			if (chip) state.push("mention_chip", "", 0).meta = chip;
			else state.push("text", "", 0).content = object.ref.title || object.ref.target;
		}
		state.pos += object.length;
		return true;
	}
	const resolved = (state.env as RenderOptions | undefined)?.referencePill?.(source) ?? null;
	const found = resolved ?? (() => {
		const read = readReference(source);
		return read ? { pill: null, text: read.ref.title || read.ref.target, length: read.length } : null;
	})();
	if (!found) return false;
	if (!silent) {
		if (found.pill) state.push("gh_pill", "", 0).meta = found.pill;
		else state.push("text", "", 0).content = found.text;
	}
	state.pos += found.length;
	return true;
}

md.core.ruler.push("github_links", githubLinks);
md.inline.ruler.before("link", "yard_reference", references);

/** The same rules with images read: only used when the caller says where images load from. */
const withImages = createMarkdown({ linkify: true });
withImages.renderer.rules = md.renderer.rules;
withImages.core.ruler.push("github_links", githubLinks);
withImages.core.ruler.push("galleries", galleries);
withImages.inline.ruler.before("link", "yard_reference", references);

/** The same rules reading math: only used when the caller draws it (`math`), such as a note printed as a PDF. */
const withMath = createMarkdown({ linkify: true, images: false });
withMath.renderer.rules = md.renderer.rules;
withMath.core.ruler.push("github_links", githubLinks);
withMath.inline.ruler.before("link", "yard_reference", references);
mathPlugin(withMath);
md.renderer.rules.math_inline = (tokens, idx, _options, env) => `<span class="math math-inline">${(env as RenderOptions).math!(tokens[idx]!.content, false)}</span>`;
md.renderer.rules.math_block = (tokens, idx, _options, env) => `<div class="math math-block">${(env as RenderOptions).math!(tokens[idx]!.content, true)}</div>\n`;

/** The reply without the fences the chat draws as a form or as cards. */
const prose = (text: string) => stripChatSteps(stripChatActions(stripChatQuestions(text)));

/** An agent reply as HTML. Synchronous: code that has not been highlighted yet is shown plain. */
export function renderMarkdown(text: string, options: RenderOptions = {}): string {
	if (options.math) return withMath.render(prose(text), options);
	if (!options.workspaceUrl) return md.render(prose(text), options);
	const env: Env = { ...options, shown: new Set() };
	const html = withImages.render(prose(text), env);
	return options.moreImages?.length ? html + moreImagesHtml(options.moreImages, env) : html;
}

/**
 * Highlights the fenced code in `text` that is not highlighted yet. Resolves
 * to true when something new is ready, so the caller renders again.
 */
export async function highlightFences(text: string): Promise<boolean> {
	if (!text.includes("```") && !text.includes("~~~")) return false;
	let fresh = false;
	for (const token of md.parse(prose(text), {})) {
		if (token.type !== "fence") continue;
		const code = token.content.replace(/\n$/, "");
		const key = cacheKey(token.info, code);
		const path = pathFor(token.info);
		if (highlighted.has(key) || !path || !languageFor(path)) continue;
		const lines = await highlightLines(code, path);
		if (highlighted.size >= MAX_CACHED) highlighted.delete(highlighted.keys().next().value!);
		highlighted.set(key, lines.join("\n"));
		fresh = true;
	}
	return fresh;
}
