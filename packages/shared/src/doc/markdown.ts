import type { Node as PmNode } from "@tiptap/pm/model";
import { updateYFragment, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap";

import type Token from "markdown-it/lib/token.mjs";
import { MarkdownParser, MarkdownSerializer, type MarkdownSerializerState } from "prosemirror-markdown";
import type * as Y from "yjs";
import { decisionsAttrs, decisionsFence, decisionsOf, readDecisions } from "./decisions.ts";
import { readSchema, schemaAttrs, schemaFence, schemaOf } from "./schema-block.ts";
import { readViewBlock, viewBlockAttrs, viewBlockFence, viewBlockOf } from "./view-block.ts";
import { questionAttrs, questionOf, readQuestion, writeQuestion } from "./question.ts";
import { docSchema, isReferenceKind, isReferenceTarget, isWebUrl, isWorkspacePath, type Reference } from "./schema.ts";
import { createMarkdown } from "../markdown.ts";

// CommonMark plus what GFM adds that the schema can hold: strikethrough, pipe tables and bare web addresses as links.
// Images inside a sentence or from the web have no node in the schema: they stay as literal text instead of failing the parse.
const md = createMarkdown({ preset: "commonmark", linkify: true, images: false }).enable(["strikethrough", "table", "linkify"]);
// Only what is written as an address (`https://…`) becomes a link; `example.com` and `a@b.co` stay the text they are.
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false, fuzzyIP: false });
// Links are found in text that is already read (the core rule). The inline rule reads the raw source and would take a backslash that escapes the next character into the address.
md.inline.ruler.disable("linkify");
/** Reads the one image an own-line `![title](path)` is; the main parser leaves images alone. */
const imageMd = createMarkdown({ preset: "commonmark" });

const BYTES = /^(\d{1,15}) bytes$/;
/** The title that marks an own-line web link as a link card. */
const CARD = "card";

/** Markdown-it percent-encodes link addresses; a workspace path is the decoded text. */
function decodePath(address: string | null): string | null {
	if (!address) return null;
	try {
		return address.split("/").map(decodeURIComponent).join("/");
	} catch {
		return null;
	}
}

/** Notes live in `canvas/`, so `../uploads/a.png` written from a note means `uploads/a.png`. Any other `..` stays refused. */
export function notePath(address: string | null): string | null {
	const path = decodePath(address);
	return path?.startsWith("../uploads/") ? path.slice(3) : path;
}

/** Everything that could end the address early, or read as markup, is percent-encoded. Other scripts stay readable. */
const encodePath = (path: string): string => path.replace(/[\u0000-\u007f]/g, (c) => (/[A-Za-z0-9._~/@+,=-]/.test(c) ? c : `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`));
/** A `code` target: the repository and path encoded as a path is, the lines (`#L10-40`) as written. */
const CODE_LINES = /#L\d+(?:-\d+)?$/;
function encodeCode(target: string): string {
	const lines = CODE_LINES.exec(target)?.[0] ?? "";
	return encodePath(target.slice(0, target.length - lines.length)) + lines;
}
function decodeCode(written: string): string | null {
	const lines = CODE_LINES.exec(written)?.[0] ?? "";
	const path = decodePath(written.slice(0, written.length - lines.length));
	return path === null ? null : path + lines;
}
const encodeUrl = (url: string): string => url.replace(/[\s()<>"\\]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

const percent = (c: string): string => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`;

// ── References: `[[kind:target]](label)`, see `schema.ts` ───────────────────

// The target ends at the `]](` that closes it, not at the first `]`: a path written as it is may hold brackets (`routes/(app)/[org]/+page.svelte`).
const REFERENCE_OPEN = /^\[\[([a-z]+(?:-[a-z]+)*):(\S+?)\]\]\(/;
/** The kinds whose target is a path: only those may hold a `]`. */
const PATH_KINDS: readonly string[] = ["image", "file", "code"];
/** What looks like the start of a reference, whatever is in it. */
const REFERENCE_SHAPE = /^\[\[[A-Za-z]+(?:-[A-Za-z]+)*:(?:[^\]\n]*\]\]|\S*?\]\](?=\())/;

/** The reference `source` starts with, and how many characters it takes; null when what is there is not one (it then stays text). */
export function readReference(source: string): { ref: Reference; length: number } | null {
	const open = REFERENCE_OPEN.exec(source);
	if (!open || !isReferenceKind(open[1])) return null;
	const kind = open[1];
	if (open[2]!.includes("]") && !PATH_KINDS.includes(kind)) return null;
	let label = "";
	let depth = 0;
	let at = open[0].length;
	for (; ; at++) {
		const c = source[at];
		if (c === undefined || c === "\n") return null;
		const next = source[at + 1];
		if (c === "\\" && (next === "\\" || next === "(" || next === ")")) {
			label += next;
			at++;
		} else if (c === "(") {
			depth++;
			label += c;
		} else if (c === ")") {
			if (depth === 0) break;
			depth--;
			label += c;
		} else label += c;
	}
	// A path is the decoded text, as for attachments; a web address is kept as written.
	const target = kind === "image" || kind === "file" ? decodePath(open[2]!) : kind === "code" ? decodeCode(open[2]!) : open[2]!;
	if (!isReferenceTarget(kind, target)) return null;
	return { ref: { kind, target, title: label.replace(/\s+/g, " ").trim() }, length: at + 1 };
}

/** Brackets that pair up are written as they are; any that would not are escaped, so the label always ends where it should. */
function escapeLabel(label: string): string {
	const text = label.replace(/\s+/g, " ").trim().replace(/\\/g, "\\\\");
	let depth = 0;
	let paired = true;
	for (const c of text) {
		if (c === "(") depth++;
		else if (c === ")" && --depth < 0) paired = false;
	}
	return paired && depth === 0 ? text : text.replace(/[()]/g, "\\$&");
}

/** The markdown form of a reference; null for one whose target is not allowed (it is then written as plain text). */
export function writeReference(ref: { kind?: unknown; target?: unknown; title?: unknown }): string | null {
	if (!isReferenceKind(ref.kind) || !isReferenceTarget(ref.kind, ref.target)) return null;
	const target = ref.kind === "image" || ref.kind === "file" ? encodePath(ref.target) : ref.kind === "code" ? encodeCode(ref.target) : ref.kind === "link" ? encodeUrl(ref.target).replace(/[[\]]/g, percent) : ref.target;
	return `[[${ref.kind}:${target}]](${escapeLabel(typeof ref.title === "string" ? ref.title : "")})`;
}

md.inline.ruler.before("link", "reference", (state, silent) => {
	if (state.src.charCodeAt(state.pos) !== 0x5b || state.src.charCodeAt(state.pos + 1) !== 0x5b) return false;
	const rest = state.src.slice(state.pos, state.posMax);
	const found = readReference(rest);
	if (found) {
		if (!silent) state.push("mention", "", 0).meta = found.ref;
		state.pos += found.length;
		return true;
	}
	// Something that has the shape but is not allowed stays the text it is: without this, markdown would read it as a link to its label.
	const shape = REFERENCE_SHAPE.exec(rest);
	if (!shape) return false;
	// `text_special` and not `text`: an address inside it is not picked up as a bare link either.
	if (!silent) state.push("text_special", "", 0).content = shape[0];
	state.pos += shape[0].length;
	return true;
});

/** Every reference in a line of markdown replaced by its label: for titles and previews, which are plain text. */
export function referencesAsText(line: string): string {
	let out = "";
	let from = 0;
	for (let at = line.indexOf("[["); at >= 0; at = line.indexOf("[[", at)) {
		const found = readReference(line.slice(at));
		if (!found) {
			at += 2;
			continue;
		}
		out += line.slice(from, at) + (found.ref.title || found.ref.target);
		at += found.length;
		from = at;
	}
	return out + line.slice(from);
}

const plainText = (tokens: Token[] | null): string => (tokens ?? []).map((token) => (token.type === "text" || token.type === "text_special" || token.type === "code_inline" ? token.content : token.type === "softbreak" || token.type === "hardbreak" ? " " : "")).join("");

/** The attachment a paragraph is, when its whole content is one of the forms described in `schema.ts`. */
function attachmentOf(inline: Token): { type: string; attrs: Record<string, unknown> } | null {
	const source = inline.content.trim();
	// A reference with nothing beside it is a card.
	if (inline.children?.length === 1 && inline.children[0]!.type === "mention") return { type: "reference", attrs: inline.children[0]!.meta as Record<string, unknown> };
	if (source.startsWith("![")) {
		const kids = imageMd.parseInline(source, {})[0]?.children ?? [];
		const image = kids.length === 1 && kids[0]!.type === "image" ? kids[0]! : null;
		const path = image && image.attrGet("title") === null ? notePath(image.attrGet("src")) : null;
		return image && isWorkspacePath(path) ? { type: "note_image", attrs: { path, title: plainText(image.children) } } : null;
	}
	const kids = inline.children ?? [];
	const open = kids[0];
	if (kids.length < 2 || open?.type !== "link_open" || kids[kids.length - 1]!.type !== "link_close" || kids.slice(1, -1).some((token) => token.type === "link_open" || token.type === "link_close")) return null;
	const address = open.attrGet("href");
	const mark = open.attrGet("title");
	const title = plainText(kids.slice(1, -1));
	if (mark === CARD) return isWebUrl(address) ? { type: "note_link", attrs: { url: address, title } } : null;
	const path = notePath(address);
	const bytes = mark === null ? null : BYTES.exec(mark);
	if (!isWorkspacePath(path) || (mark !== null && !bytes)) return null;
	return { type: "note_file", attrs: { path, title, size: bytes ? Number(bytes[1]) : null } };
}

const CALLOUT = /^\[!(note|tip|important|warning|caution)\][ \t]*/i;

/**
 * A callout is GitHub's alert: a quote whose first line is `[!NOTE]` (or TIP, IMPORTANT, WARNING, CAUTION).
 * The quote becomes the callout and the marker line goes; the rest of the quote is its content.
 */
md.core.ruler.push("callouts", (state) => {
	const tokens = state.tokens;
	for (let i = 0; i + 2 < tokens.length; i++) {
		const [open, para, inline] = [tokens[i]!, tokens[i + 1]!, tokens[i + 2]!];
		if (open.type !== "blockquote_open" || para.type !== "paragraph_open" || inline.type !== "inline") continue;
		const first = inline.children?.[0];
		const marker = first?.type === "text" ? CALLOUT.exec(first.content) : null;
		if (!first || !marker || !CALLOUT.test(inline.content)) continue;
		let close = i + 1;
		while (close < tokens.length && !(tokens[close]!.type === "blockquote_close" && tokens[close]!.level === open.level)) close++;
		if (close >= tokens.length) continue;
		open.type = "callout_open";
		open.meta = { tone: marker[1]!.toLowerCase() };
		tokens[close]!.type = "callout_close";
		const children = inline.children!;
		first.content = first.content.slice(marker[0].length);
		if (!first.content) {
			children.shift();
			if (children[0]?.type === "softbreak" || children[0]?.type === "hardbreak") children.shift();
		}
		inline.content = inline.content.replace(CALLOUT, "").replace(/^\n/, "");
		// The marker was the whole first paragraph: it goes, unless it was all the callout had.
		if (!children.length && tokens[i + 3]?.type === "paragraph_close" && i + 4 < close) tokens.splice(i + 1, 3);
	}
});

md.core.ruler.push("attachments", (state) => {
	const tokens = state.tokens;
	for (let i = 0; i + 2 < tokens.length; i++) {
		const [open, inline, close] = [tokens[i]!, tokens[i + 1]!, tokens[i + 2]!];
		// Only as a block of the document itself: the schema has no attachments inside lists or quotes.
		if (open.type !== "paragraph_open" || open.level !== 0 || inline.type !== "inline" || close.type !== "paragraph_close") continue;
		const found = attachmentOf(inline);
		if (!found) continue;
		const token = new state.Token(found.type, "", 0);
		token.block = true;
		token.map = open.map;
		token.meta = found.attrs;
		tokens.splice(i, 3, token);
	}
});

/** A fence named `cards` whose every line is a block reference is a Cards block (see `schema.ts`); anything else in it keeps it a code block. */
md.core.ruler.push("cards", (state) => {
	const tokens = state.tokens;
	for (let i = 0; i < tokens.length; i++) {
		const fence = tokens[i]!;
		if (fence.type !== "fence" || fence.level !== 0 || fence.info.trim() !== "cards") continue;
		const lines = fence.content.split("\n").filter((line) => line.trim() !== "");
		const refs = lines.map((line) => {
			const found = readReference(line.trim());
			return found && found.length === line.trim().length && found.ref.kind === "block" ? found.ref : null;
		});
		if (refs.some((ref) => ref === null)) continue;
		const open = new state.Token("cards_open", "div", 1);
		open.block = true;
		open.map = fence.map;
		const close = new state.Token("cards_close", "div", -1);
		close.block = true;
		const cards = refs.map((ref) => {
			const token = new state.Token("reference", "", 0);
			token.block = true;
			token.meta = ref;
			return token;
		});
		tokens.splice(i, 1, open, ...cards, close);
		i += cards.length + 1;
	}
});

/** A fence named `refs` whose every line is a reference (of any kind) is a group of them (`refgroup`, see `schema.ts`). */
md.core.ruler.push("refgroup", (state) => {
	const tokens = state.tokens;
	for (let i = 0; i < tokens.length; i++) {
		const fence = tokens[i]!;
		if (fence.type !== "fence" || fence.level !== 0 || fence.info.trim() !== "refs") continue;
		const lines = fence.content.split("\n").filter((line) => line.trim() !== "");
		const refs = lines.map((line) => {
			const found = readReference(line.trim());
			return found && found.length === line.trim().length ? found.ref : null;
		});
		if (!refs.length || refs.some((ref) => ref === null)) continue;
		const open = new state.Token("refgroup_open", "div", 1);
		open.block = true;
		open.map = fence.map;
		const close = new state.Token("refgroup_close", "div", -1);
		close.block = true;
		const rows = refs.map((ref) => {
			const token = new state.Token("reference", "", 0);
			token.block = true;
			token.meta = ref;
			return token;
		});
		tokens.splice(i, 1, open, ...rows, close);
		i += rows.length + 1;
	}
});

/**
 * A fence named `question` that reads as one (`question.ts`) is a Question block; one with an `answer:` line is the
 * paragraph of the pick, marked `answered`. Anything else in it keeps it a code block.
 */
md.core.ruler.push("questions", (state) => {
	const tokens = state.tokens;
	for (let i = 0; i < tokens.length; i++) {
		const fence = tokens[i]!;
		if (fence.type !== "fence" || fence.level !== 0 || fence.info.trim() !== "question") continue;
		const read = readQuestion(fence.content);
		if (!read) continue;
		const attrs = questionAttrs(read);
		if (read.answer === undefined) {
			const token = new state.Token("question", "", 0);
			token.block = true;
			token.map = fence.map;
			token.meta = attrs;
			tokens.splice(i, 1, token);
			continue;
		}
		const open = new state.Token("paragraph_open", "p", 1);
		open.block = true;
		open.map = fence.map;
		const inline = new state.Token("inline", "", 0);
		const mark = new state.Token("answered_open", "", 1);
		mark.meta = { ...attrs, at: read.at ?? "" };
		const words = new state.Token("text", "", 0);
		words.content = read.answer;
		inline.children = [mark, words, new state.Token("answered_close", "", -1)];
		const close = new state.Token("paragraph_close", "p", -1);
		close.block = true;
		tokens.splice(i, 1, open, inline, close);
		i += 2;
	}
});

/** A fence named `decisions` whose every line is a row (`decisions.ts`) is a Decisions block; anything else in it keeps it a code block. */
md.core.ruler.push("decisions", (state) => {
	const tokens = state.tokens;
	for (let i = 0; i < tokens.length; i++) {
		const fence = tokens[i]!;
		if (fence.type !== "fence" || fence.level !== 0 || fence.info.trim() !== "decisions") continue;
		const rows = readDecisions(fence.content);
		if (!rows) continue;
		const token = new state.Token("decisions", "", 0);
		token.block = true;
		token.map = fence.map;
		token.meta = decisionsAttrs(rows);
		tokens.splice(i, 1, token);
	}
});

/** A fence named `schema` whose every line is a table or a field (`schema-block.ts`) is a Schema block; anything else keeps it a code block. */
md.core.ruler.push("schema_block", (state) => {
	const tokens = state.tokens;
	for (let i = 0; i < tokens.length; i++) {
		const fence = tokens[i]!;
		if (fence.type !== "fence" || fence.level !== 0 || fence.info.trim() !== "schema") continue;
		const tables = readSchema(fence.content);
		if (!tables) continue;
		const token = new state.Token("schema_block", "", 0);
		token.block = true;
		token.map = fence.map;
		token.meta = schemaAttrs(tables);
		tokens.splice(i, 1, token);
	}
});

/** A fence named `view` that reads as a view block (`view-block.ts`) is one; anything else keeps it a code block. */
md.core.ruler.push("view_block", (state) => {
	const tokens = state.tokens;
	for (let i = 0; i < tokens.length; i++) {
		const fence = tokens[i]!;
		if (fence.type !== "fence" || fence.level !== 0 || fence.info.trim() !== "view") continue;
		const block = readViewBlock(fence.content);
		if (!block) continue;
		const token = new state.Token("view_block", "", 0);
		token.block = true;
		token.map = fence.map;
		token.meta = viewBlockAttrs(block);
		tokens.splice(i, 1, token);
	}
});

/** A table cell holds one paragraph; markdown-it puts the cell's text straight into it. */
md.core.ruler.push("table_cells", (state) => {
	const out: Token[] = [];
	for (const token of state.tokens) {
		if (token.type === "th_close" || token.type === "td_close") {
			const close = new state.Token("paragraph_close", "p", -1);
			close.level = token.level + 1;
			out.push(close);
		}
		out.push(token);
		if (token.type === "th_open" || token.type === "td_open") {
			const open = new state.Token("paragraph_open", "p", 1);
			open.level = token.level + 1;
			open.map = token.map;
			out.push(open);
		}
	}
	state.tokens = out;
});

const ALIGN = /text-align:\s*(left|center|right)/;
const cellAttrs = (tok: Token) => ({ align: ALIGN.exec(tok.attrGet("style") ?? "")?.[1] ?? null });

const parser = new MarkdownParser(docSchema, md, {
	blockquote: { block: "blockquote" },
	callout: { block: "callout", getAttrs: (tok) => tok.meta },
	paragraph: { block: "paragraph" },
	list_item: { block: "listItem" },
	bullet_list: { block: "bulletList" },
	ordered_list: { block: "orderedList", getAttrs: (tok) => ({ start: Number(tok.attrGet("start") ?? 1) }) },
	heading: { block: "heading", getAttrs: (tok) => ({ level: Number(tok.tag.slice(1)) }) },
	code_block: { block: "codeBlock", noCloseToken: true },
	fence: { block: "codeBlock", getAttrs: (tok) => ({ language: tok.info.trim() || null }), noCloseToken: true },
	hr: { node: "horizontalRule" },
	table: { block: "table" },
	thead: { ignore: true },
	tbody: { ignore: true },
	tr: { block: "tableRow" },
	th: { block: "tableHeader", getAttrs: cellAttrs },
	td: { block: "tableCell", getAttrs: cellAttrs },
	note_image: { node: "noteImage", getAttrs: (tok) => tok.meta },
	note_file: { node: "noteFile", getAttrs: (tok) => tok.meta },
	note_link: { node: "noteLink", getAttrs: (tok) => tok.meta },
	reference: { node: "reference", getAttrs: (tok) => tok.meta },
	cards: { block: "cards" },
	refgroup: { block: "refgroup" },
	question: { node: "question", getAttrs: (tok) => tok.meta },
	answered: { mark: "answered", getAttrs: (tok) => tok.meta },
	decisions: { node: "decisions", getAttrs: (tok) => tok.meta },
	schema_block: { node: "schemaBlock", getAttrs: (tok) => tok.meta },
	view_block: { node: "viewBlock", getAttrs: (tok) => tok.meta },
	mention: { node: "mention", getAttrs: (tok) => tok.meta },
	hardbreak: { node: "hardBreak" },
	em: { mark: "italic" },
	strong: { mark: "bold" },
	s: { mark: "strike" },
	link: { mark: "link", getAttrs: (tok) => ({ href: tok.attrGet("href") }) },
	code_inline: { mark: "code", noCloseToken: true },
});

type Json = { type: string; attrs?: Record<string, unknown>; content?: Json[]; text?: string; marks?: unknown[] };

const TASK = /^\[( |x|X)\] ?/;

/** `- [ ] item` parses as a bullet list; turn lists made only of such items into task lists. */
function liftTaskLists(node: Json): Json {
	const content = node.content?.map(liftTaskLists);
	if (node.type !== "bulletList" || !content?.length) return { ...node, ...(content ? { content } : {}) };
	const firstText = (item: Json) => item.content?.[0]?.type === "paragraph" ? item.content[0].content?.[0] : undefined;
	if (!content.every((item) => item.type === "listItem" && typeof firstText(item)?.text === "string" && TASK.test(firstText(item)!.text!))) return { ...node, content };
	return {
		type: "taskList",
		content: content.map((item) => {
			const text = firstText(item)!;
			const checked = TASK.exec(text.text!)![1] !== " ";
			const rest = text.text!.replace(TASK, "");
			const paragraph = item.content![0]!;
			const inline = rest ? [{ ...text, text: rest }, ...paragraph.content!.slice(1)] : paragraph.content!.slice(1);
			return { type: "taskItem", attrs: { checked }, content: [{ ...paragraph, ...(inline.length ? { content: inline } : { content: undefined }) }, ...item.content!.slice(1)] };
		}),
	};
}

const strip = (node: Json): Json => {
	const out: Json = { ...node };
	// A mention is never bold or a link: the collaborative document keeps marks on text only, so one written here would be gone there.
	if (out.type === "mention") delete out.marks;
	if (out.content === undefined) delete out.content;
	else out.content = out.content.map(strip);
	return out;
};

export function markdownToNode(markdown: string): PmNode {
	const parsed = parser.parse(markdown.replace(/\r\n/g, "\n"));
	return docSchema.nodeFromJSON(strip(liftTaskLists(parsed.toJSON() as Json)));
}

/** How many lists of one family stand directly before the child at `index`. */
function listsBefore(parent: PmNode, index: number, family: (name: string) => boolean): number {
	let count = 0;
	for (let i = index - 1; i >= 0 && family(parent.child(i).type.name); i--) count++;
	return count;
}

/**
 * Two lists in a row read as one list unless the marker changes, so a list
 * right after another takes the other marker (`*` after `-`, `1)` after
 * `1.`). That keeps a to-do list apart from the bullets above it.
 */
const bullet = (parent: PmNode, index: number): string => (listsBefore(parent, index, (name) => name === "bulletList" || name === "taskList") % 2 ? "*" : "-");

const oneLine = (value: unknown): string => String(value ?? "").replace(/\s+/g, " ").trim();

/** A reference whose target is not allowed (it can only come from a document someone tampered with) is written as its label, as text. */
function writeReferenceNode(state: MarkdownSerializerState, node: PmNode): void {
	const form = writeReference(node.attrs);
	if (form) state.write(form);
	else state.text(oneLine(node.attrs.title) || "reference");
}

/** The pick a top-level paragraph is: all of it text under one `answered` mark, and nothing else marked. */
function answerOf(node: PmNode): ReturnType<typeof readQuestion> | null {
	if (node.childCount === 0) return null;
	const mark = node.firstChild!.marks.find((m) => m.type.name === "answered");
	let whole = !!mark;
	node.forEach((child) => {
		if (!child.isText || child.marks.length !== 1 || !mark || !child.marks[0]!.eq(mark)) whole = false;
	});
	const question = whole ? questionOf(mark!.attrs) : null;
	const answer = oneLine(node.textContent);
	if (!question || !answer) return null;
	const at = typeof mark!.attrs.at === "string" ? mark!.attrs.at : "";
	// Read back exactly as written, or not written this way at all.
	const written = { ...question, answer, ...(at ? { at } : {}) };
	return readQuestion(writeQuestion(written).split("\n").slice(1, -1).join("\n")) ? written : null;
}

/** What the serializer has written so far. The field is there at run time and documented, but not in the published types. */
const outOf = (state: MarkdownSerializerState): { out: string } => state as unknown as { out: string };

/** One cell as it stands between two pipes: its text on one line, with every `|` escaped. */
function cellText(state: MarkdownSerializerState, cell: PmNode): string {
	const buffer = outOf(state);
	const held = buffer.out;
	// Not blank, so nothing is escaped or indented as the start of a line would be.
	buffer.out = "|";
	let first = true;
	cell.forEach((child) => {
		if (!first) buffer.out += " ";
		first = false;
		if (child.isTextblock) state.renderInline(child);
		else state.text(child.textContent);
	});
	const text = buffer.out.slice(1);
	buffer.out = held;
	return text.replace(/\\?\n/g, " ").replace(/\|/g, "\\|").trim();
}

const DELIMITER: Record<string, string> = { left: ":--", center: ":-:", right: "--:" };

/** Lines as a `text` code block, its fence longer than any run of backticks in them. */
function textFence(lines: string): string {
	const longest = Math.max(2, ...[...lines.matchAll(/`+/g)].map((m) => m[0].length));
	const fence = "`".repeat(longest + 1);
	return `${fence}text\n${lines.replace(/\n*$/, "\n")}${fence}`;
}

/**
 * A GFM pipe table. The first row is the header whatever its cells are, and
 * every row has as many cells as the widest: a merged cell is written once
 * and the cells it covered are empty.
 */
function writeTable(state: MarkdownSerializerState, node: PmNode): void {
	// What closes the block before goes out first: a cell is rendered into a buffer of its own.
	state.write("");
	const lead = outOf(state).out;
	const rows: string[][] = [];
	const aligns: (string | null)[] = [];
	node.forEach((row, _offset, index) => {
		const cells: string[] = [];
		row.forEach((cell) => {
			if (index === 0) aligns.push(typeof cell.attrs.align === "string" ? cell.attrs.align : null);
			cells.push(cellText(state, cell));
			for (let i = 1; i < (Number(cell.attrs.colspan) || 1); i++) {
				cells.push("");
				if (index === 0) aligns.push(null);
			}
		});
		rows.push(cells);
	});
	const width = Math.max(1, ...rows.map((cells) => cells.length));
	const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
	// `write("")` has already put the indent of the first line.
	outOf(state).out = lead;
	rows.forEach((cells, index) => {
		state.write(line(cells));
		state.ensureNewLine();
		if (index === 0) {
			state.write(line(Array.from({ length: width }, (_, i) => DELIMITER[aligns[i] ?? ""] ?? "---")));
			state.ensureNewLine();
		}
	});
	state.closeBlock(node);
}

/**
 * Whether a link can be written as the bare address it shows: its text is
 * the address and reading that text back, with what stands beside it, gives
 * exactly this link. Anything else is written `[text](address)`.
 */
function isBareLink(state: MarkdownSerializerState, href: unknown, parent: PmNode, index: number): boolean {
	const node = index < parent.childCount ? parent.child(index) : null;
	if (typeof href !== "string" || !node?.isText || node.text !== href || node.marks.length !== 1 || state.esc(href) !== href) return false;
	const before = index > 0 ? parent.child(index - 1) : null;
	const after = index + 1 < parent.childCount ? parent.child(index + 1) : null;
	// Text beside it without marks of its own is read together with it.
	const lead = before?.isText && before.marks.length === 0 ? before.text! : "";
	const tail = after?.isText && after.marks.length === 0 ? after.text! : "";
	if (state.esc(tail.slice(0, 1)) !== tail.slice(0, 1)) return false;
	return (md.linkify.match(lead + href + tail) ?? []).some((found) => found.index === lead.length && found.lastIndex === lead.length + href.length && found.url === href);
}
/**
 * Text is written so that it reads back as the same text with the same
 * links. An address that is not a link in the document (someone took the
 * link off, or it is part of something refused) gets one backslash, which
 * keeps it from being read as a bare link: `https:\//example.com`.
 */
function writeText(state: MarkdownSerializerState, node: PmNode): void {
	const text = node.text ?? "";
	const found = node.marks.some((mark) => mark.type.name === "link") ? null : md.linkify.match(text);
	let from = 0;
	for (const match of found ?? []) {
		const mark = match.schema === "mailto:" ? ":" : "/";
		const at = text.indexOf(mark, match.index);
		if (at < from || at >= match.lastIndex) continue;
		state.text(text.slice(from, at));
		state.write("\\");
		from = at;
	}
	state.text(text.slice(from));
}

/** Set between a link's opening and its closing. */
let bareLink = false;

const serializer = new MarkdownSerializer(
	{
		blockquote: (state, node) => state.wrapBlock("> ", null, node, () => state.renderContent(node)),
		callout: (state, node) =>
			state.wrapBlock("> ", `> [!${String(node.attrs.tone ?? "note").toUpperCase()}]\n`, node, () => state.renderContent(node)),
		codeBlock: (state, node) => {
			state.write(`\`\`\`${(node.attrs.language as string | null) ?? ""}\n`);
			state.text(node.textContent, false);
			state.ensureNewLine();
			state.write("```");
			state.closeBlock(node);
		},
		heading: (state, node) => {
			state.write(`${"#".repeat(node.attrs.level as number)} `);
			state.renderInline(node);
			state.closeBlock(node);
		},
		horizontalRule: (state, node) => {
			state.write("---");
			state.closeBlock(node);
		},
		table: writeTable,
		// Only ever written by `writeTable`; here for a row or a cell that is serialized on its own.
		tableRow: (state, node) => state.renderContent(node),
		tableHeader: (state, node) => state.renderContent(node),
		tableCell: (state, node) => state.renderContent(node),
		noteImage: (state, node) => {
			state.write(`![${state.esc(oneLine(node.attrs.title))}](${encodePath(String(node.attrs.path ?? ""))})`);
			state.closeBlock(node);
		},
		noteFile: (state, node) => {
			const size = node.attrs.size as unknown;
			state.write(`[${state.esc(oneLine(node.attrs.title))}](${encodePath(String(node.attrs.path ?? ""))}${typeof size === "number" && Number.isSafeInteger(size) && size >= 0 ? ` "${size} bytes"` : ""})`);
			state.closeBlock(node);
		},
		noteLink: (state, node) => {
			state.write(`[${state.esc(oneLine(node.attrs.title))}](${encodeUrl(String(node.attrs.url ?? ""))} "${CARD}")`);
			state.closeBlock(node);
		},
		reference: (state, node) => {
			writeReferenceNode(state, node);
			state.closeBlock(node);
		},
		mention: (state, node) => writeReferenceNode(state, node),
		cards: (state, node) => {
			state.write("```cards\n");
			node.forEach((child) => {
				const form = writeReference(child.attrs);
				if (form && child.attrs.kind === "block") state.write(`${form}\n`);
			});
			state.write("```");
			state.closeBlock(node);
		},
		refgroup: (state, node) => {
			state.write("```refs\n");
			node.forEach((child) => {
				const form = writeReference(child.attrs);
				if (form) state.write(`${form}\n`);
			});
			state.write("```");
			state.closeBlock(node);
		},
		bulletList: (state, node, parent, index) => {
			const mark = bullet(parent, index);
			state.renderList(node, "  ", () => `${mark} `);
		},
		orderedList: (state, node, parent, index) => {
			const start = (node.attrs.start as number) || 1;
			const dot = listsBefore(parent, index, (name) => name === "orderedList") % 2 ? ")" : ".";
			state.renderList(node, "   ", (i) => `${start + i}${dot} `);
		},
		listItem: (state, node) => state.renderContent(node),
		taskList: (state, node, parent, index) => {
			const mark = bullet(parent, index);
			state.renderList(node, "  ", (i) => `${mark} [${node.child(i).attrs.checked ? "x" : " "}] `);
		},
		taskItem: (state, node) => state.renderContent(node),
		paragraph: (state, node, parent) => {
			const answered = parent.type.name === "doc" ? answerOf(node) : null;
			if (answered) state.write(writeQuestion(answered));
			else state.renderInline(node);
			state.closeBlock(node);
		},
		question: (state, node) => {
			const question = questionOf(node.attrs);
			// A question someone tampered with is kept as its words.
			if (question) state.write(writeQuestion(question));
			else state.text(oneLine(node.attrs.question) || "question");
			state.closeBlock(node);
		},
		decisions: (state, node) => {
			const rows = decisionsOf(node.attrs);
			// Rows someone tampered with are kept, as a code block of their lines.
			state.write(rows ? decisionsFence(rows) : textFence(String(node.attrs.rows ?? "")));
			state.closeBlock(node);
		},
		schemaBlock: (state, node) => {
			const tables = schemaOf(node.attrs);
			// Tables someone tampered with are kept, as a code block of their lines.
			state.write(tables ? schemaFence(tables) : textFence(String(node.attrs.tables ?? "")));
			state.closeBlock(node);
		},
		viewBlock: (state, node) => {
			const block = viewBlockOf(node.attrs);
			// A block someone tampered with is kept, as a code block of its label.
			state.write(block ? viewBlockFence(block) : textFence(String(node.attrs.label || node.attrs.view || node.attrs.entity || "")));
			state.closeBlock(node);
		},
		hardBreak: (state: MarkdownSerializerState, node, parent, index) => {
			for (let i = index + 1; i < parent.childCount; i++) {
				if (parent.child(i).type !== node.type) {
					state.write("\\\n");
					return;
				}
			}
		},
		text: writeText,
	},
	{
		italic: { open: "*", close: "*", mixable: true, expelEnclosingWhitespace: true },
		bold: { open: "**", close: "**", mixable: true, expelEnclosingWhitespace: true },
		strike: { open: "~~", close: "~~", mixable: true, expelEnclosingWhitespace: true },
		// Markdown has no underline: see `schema.ts`.
		underline: { open: "", close: "" },
		// Written as its question fence when it marks a whole paragraph (`answerOf`); anywhere else the text is all there is.
		answered: { open: "", close: "" },
		code: { open: "`", close: "`", escape: false },
		link: {
			open: (state, mark, parent, index) => {
				bareLink = isBareLink(state, mark.attrs.href, parent, index);
				return bareLink ? "" : "[";
			},
			close: (_state, mark) => {
				const bare = bareLink;
				bareLink = false;
				return bare ? "" : `](${(mark.attrs.href as string).replace(/[()"]/g, "\\$&")})`;
			},
			mixable: true,
		},
	},
);

export function nodeToMarkdown(node: PmNode): string {
	const out = serializer.serialize(node, { tightLists: true }).trimEnd();
	return out ? `${out}\n` : "";
}

/** Whether two Markdown texts say the same once read: what a spec seeded from a text reads back as after the editor held it. */
export function sameMarkdown(a: string, b: string): boolean {
	const read = (text: string) => nodeToMarkdown(markdownToNode(text)).trim();
	return read(a) === read(b);
}

/** The document a collaborative fragment (a note or a spec) holds right now. A fragment nothing was written to yet reads as an empty document. */
export function fragmentToNode(fragment: Y.XmlFragment): PmNode {
	const node = yXmlFragmentToProseMirrorRootNode(fragment, docSchema);
	return node.childCount === 0 ? docSchema.topNodeType.createAndFill()! : node;
}

/** The markdown a collaborative fragment (a note or a spec) materialises to. */
export function fragmentToMarkdown(fragment: Y.XmlFragment): string {
	return nodeToMarkdown(yXmlFragmentToProseMirrorRootNode(fragment, docSchema));
}

/**
 * Makes a fragment hold `node`, changing only what differs so open editors
 * keep their cursors. Runs inside the caller's transaction when there is one.
 */
export function applyNodeToFragment(fragment: Y.XmlFragment, node: PmNode, origin: unknown = "file"): void {
	const doc = fragment.doc;
	if (!doc) throw new Error("fragment is not attached to a document");
	doc.transact(() => {
		updateYFragment(doc, fragment, node, { mapping: new Map(), isOMark: new Map() });
	}, origin);
}

/**
 * Makes a fragment say what `markdown` says, changing only what differs so
 * open editors keep their cursors. Used when a file was edited on disk (by
 * an agent, or by hand in a terminal).
 */
export function applyMarkdownToFragment(fragment: Y.XmlFragment, markdown: string, origin: unknown = "file"): void {
	applyNodeToFragment(fragment, markdownToNode(markdown), origin);
}

/** A new note before anything is written in it: an empty title (`# `) and an empty line under it, where the placeholders show. */
export function emptyNoteNode(): PmNode {
	return docSchema.nodeFromJSON({ type: "doc", content: [{ type: "heading", attrs: { level: 1 } }, { type: "paragraph" }] });
}

/** Nothing is written in a note: no text at all, or only an empty title. */
export const isEmptyNote = (markdown: string): boolean => markdown.replace(/^#{1,6}[ \t]*$/gm, "").trim() === "";

/** First heading or line of text, for block titles. An empty heading (`# `) is no title. */
export function titleFromMarkdown(markdown: string, fallback = "Note"): string {
	for (const line of markdown.split("\n")) {
		// A reference is called by its label.
		const text = referencesAsText(line)
			.replace(/^#{1,6}(?:\s+|$)/, "")
			.replace(/^(?:[-*]|\d+[.)])\s+(\[[ xX]\]\s+)?/, "")
			// An attachment on its own line is called by its title.
			.replace(/^!?\[([^\]]*)\]\([^)]*\)$/, "$1")
			.trim();
		if (text) return text.slice(0, 80);
	}
	return fallback;
}
