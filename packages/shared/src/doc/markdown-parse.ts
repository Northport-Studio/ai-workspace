/** Markdown to a doc node: the parser and the shapes it lifts (callouts, attachments, task lists, cards). */
import type { Node as PmNode } from "@tiptap/pm/model";
import type Token from "markdown-it/lib/token.mjs";
import { MarkdownParser } from "prosemirror-markdown";
import { decisionsAttrs, readDecisions } from "./decisions.ts";
import { readSchema, schemaAttrs } from "./schema-block.ts";
import { readViewBlock, viewBlockAttrs } from "./view-block.ts";
import { questionAttrs, readQuestion } from "./question.ts";
import { docSchema, isWebUrl, isWorkspacePath } from "./schema.ts";
import { BYTES, CARD, imageMd, md, notePath, readReference } from "./markdown-references.ts";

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
	math_inline: { node: "mathInline", getAttrs: (tok) => ({ latex: tok.content }) },
	math_block: { node: "mathBlock", getAttrs: (tok) => ({ latex: tok.content }) },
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
	if (out.type === "mention" || out.type === "mathInline") delete out.marks;
	if (out.content === undefined) delete out.content;
	else out.content = out.content.map(strip);
	return out;
};

export function markdownToNode(markdown: string): PmNode {
	const parsed = parser.parse(markdown.replace(/\r\n/g, "\n"));
	return docSchema.nodeFromJSON(strip(liftTaskLists(parsed.toJSON() as Json)));
}
