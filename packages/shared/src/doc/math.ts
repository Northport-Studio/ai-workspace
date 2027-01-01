/**
 * Math in docs: TeX between dollar signs, drawn with KaTeX by the editor (`math-render.ts`, loaded only when a doc
 * has math). Two nodes hold it, each with its TeX in `latex`:
 *
 *   mathInline  `$e^{i\pi} + 1 = 0$` inside a line of text.
 *   mathBlock   A block of its own: `$$` alone on a line, the TeX, `$$` alone on a line. `$$ x^2 $$` on one line
 *               reads as one too.
 *
 * Reading follows Pandoc's rule, so a dollar that is money stays text: an opening `$` has no space after it, a
 * closing `$` has no space before it and no digit after it. `$5 and $10`, `$5-$10` and `costs $3` are text;
 * `\$` is always a dollar sign. `$$` inside a line is text. Writing escapes a `$` of the text only when reading it
 * back could take it for math, so prices are written as they are and the file reads as typed.
 */
import { mergeAttributes, Node } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import type MarkdownIt from "markdown-it";

/** What attribute parsers need of an element; the API and the runner build this schema without DOM types. */
type Attributed = { getAttribute(name: string): string | null };

const latexAttribute = {
	latex: {
		default: "",
		parseHTML: (element: Attributed) => element.getAttribute("data-latex") ?? "",
		renderHTML: (attrs: Record<string, unknown>) => ({ "data-latex": String(attrs.latex ?? "") }),
	},
};

export const MathInline = Node.create({
	name: "mathInline",
	group: "inline",
	inline: true,
	atom: true,
	selectable: true,
	draggable: false,
	addAttributes: () => latexAttribute,
	parseHTML: () => [{ tag: "span[data-math-inline]" }],
	renderHTML: ({ node, HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-math-inline": "" }), String(node.attrs.latex ?? "")],
	renderText: ({ node }) => inlineMathSource(String(node.attrs.latex ?? "")),
});

export const MathBlock = Node.create({
	name: "mathBlock",
	group: "block",
	atom: true,
	selectable: true,
	draggable: false,
	addAttributes: () => latexAttribute,
	parseHTML: () => [{ tag: "div[data-math-block]" }],
	renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-math-block": "" }), String(node.attrs.latex ?? "")],
	renderText: ({ node }) => String(node.attrs.latex ?? ""),
});

const DOLLAR = 0x24;
const isSpace = (c: string | undefined): boolean => c === undefined || /\s/.test(c);
const isDigit = (c: string | undefined): boolean => c !== undefined && c >= "0" && c <= "9";

/** Whether the character at `at` has an odd run of backslashes before it. */
function escaped(src: string, at: number, from = 0): boolean {
	let count = 0;
	for (let i = at - 1; i >= from && src[i] === "\\"; i--) count++;
	return count % 2 === 1;
}

/**
 * Where the `$` that closes the math opened at `open` is, before `max`; -1 when nothing closes it. `raw`: `src` is
 * text, not Markdown, so a backslash in it escapes nothing (it is written doubled) and every `$` may close.
 */
export function closingDollar(src: string, open: number, max = src.length, raw = false): number {
	if (src.charCodeAt(open) !== DOLLAR || isSpace(src[open + 1]) || src[open + 1] === "$") return -1;
	for (let at = open + 2; at < max; at++) {
		// A currency amount cannot consume a dollar inside a Markdown code span.
		if (!raw && src[at] === "`" && !escaped(src, at, open + 1)) return -1;
		if (src.charCodeAt(at) !== DOLLAR || (!raw && escaped(src, at, open + 1))) continue;
		if (!isSpace(src[at - 1]) && !isDigit(src[at + 1])) return at;
	}
	return -1;
}

/** `$…$` and `$$…$$` for a markdown-it reader: tokens `math_inline` and `math_block`, the TeX in `content`. */
export function mathPlugin(md: MarkdownIt): void {
	md.inline.ruler.after("escape", "math_inline", (state, silent) => {
		const { src, pos, posMax } = state;
		if (src.charCodeAt(pos) !== DOLLAR) return false;
		// `$$` inside a line is text: only a block is written that way.
		if (src.charCodeAt(pos + 1) === DOLLAR) {
			if (!silent) state.push("text", "", 0).content = "$$";
			state.pos += 2;
			return true;
		}
		const close = closingDollar(src, pos, posMax);
		if (close < 0) return false;
		if (!silent) {
			const token = state.push("math_inline", "math", 0);
			token.content = src.slice(pos + 1, close);
			token.markup = "$";
		}
		state.pos = close + 1;
		return true;
	});

	md.block.ruler.before(
		"fence",
		"math_block",
		(state, startLine, endLine, silent) => {
			const start = state.bMarks[startLine]! + state.tShift[startLine]!;
			const end = state.eMarks[startLine]!;
			if (state.sCount[startLine]! - state.blkIndent >= 4 || state.src.slice(start, start + 2) !== "$$") return false;
			const rest = state.src.slice(start + 2, end).trim();
			let close = startLine;
			let latex: string;
			if (rest !== "") {
				// One line: `$$ x^2 $$`.
				if (!rest.endsWith("$$")) return false;
				latex = rest.slice(0, -2).trim();
			} else {
				close = -1;
				for (let line = startLine + 1; line < endLine; line++) {
					const from = state.bMarks[line]! + state.tShift[line]!;
					const to = state.eMarks[line]!;
					// Text that leaves the block it is in (a list item, a quote) ends it without a closing `$$`: not math.
					if (from < to && state.sCount[line]! < state.blkIndent) break;
					if (state.src.slice(from, to).trim() === "$$") {
						close = line;
						break;
					}
				}
				if (close < 0) return false;
				latex = state.getLines(startLine + 1, close, state.sCount[startLine]!, false).replace(/\n$/, "");
			}
			if (silent) return true;
			const token = state.push("math_block", "math", 0);
			token.block = true;
			token.content = latex;
			token.markup = "$$";
			token.map = [startLine, close + 1];
			state.line = close + 1;
			return true;
		},
		{ alt: ["paragraph", "reference", "blockquote", "list"] },
	);
}

/** Inline TeX as it is written: on one line, without the spaces at its ends (they would undo the dollars), every `$` of it escaped. */
export function inlineMathSource(latex: string): string {
	let tex = latex.replace(/\s+/g, " ").trim();
	// A trailing lone backslash would escape the closing dollar.
	if (escaped(tex, tex.length)) tex = tex.slice(0, -1).trimEnd();
	tex = tex.replace(/\$/g, (dollar, at: number) => (escaped(tex, at) ? dollar : `\\${dollar}`));
	return tex ? `$${tex}$` : "";
}

/** A block's TeX as it is written: a line that is only `$$` would end it early, so its dollars are escaped. */
export function blockMathSource(latex: string): string {
	const body = latex.replace(/\r\n/g, "\n").replace(/^\n+|\n+$/g, "");
	const lines = body.split("\n").map((line) => (line.trim() === "$$" ? line.replace("$$", "\\$\\$") : line));
	return `$$\n${body ? `${lines.join("\n")}\n` : ""}$$`;
}

/** What follows a text node in its line, as the Markdown it is written as, for the dollars that could close math. */
export function mathLookahead(parent: PmNode, index: number, write: (node: PmNode) => string): string {
	let out = "";
	for (let i = index + 1; i < parent.childCount; i++) {
		const child = parent.child(i);
		if (child.isText) out += child.text! + hrefs(child);
		else if (child.type.name === "mathInline") out += inlineMathSource(String(child.attrs.latex ?? ""));
		else out += write(child) || " ";
	}
	return out;
}

/** The addresses of a text node's links: they are written after its text, and may hold a dollar. */
export const hrefs = (node: PmNode): string => node.marks.map((mark) => (mark.type.name === "link" ? ` ${String(mark.attrs.href ?? "")}` : "")).join("");

/**
 * The places in `text` (a text node, not code) where a `$` must be written `\$` so it reads back as a dollar: one
 * before another `$`, and one that could open math that something later in the line (`after`) could close.
 */
export function dollarEscapes(text: string, after: string): number[] {
	const all = text + after;
	const out: number[] = [];
	for (let at = text.indexOf("$"); at >= 0; at = text.indexOf("$", at + 1)) {
		if (all[at + 1] === "$" || closingDollar(all, at, all.length, true) >= 0) out.push(at);
	}
	return out;
}
