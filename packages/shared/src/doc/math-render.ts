/**
 * TeX drawn with KaTeX (`math.ts` says where it comes from). Its own entry, `@yard/shared/math`, so KaTeX is loaded
 * only where math is drawn: the doc editor imports it when a doc first shows math, the runner's PDF export when it
 * prints. TeX that does not read is drawn as its source with the error, never thrown.
 */
import katex from "katex";
import type MarkdownIt from "markdown-it";
import { mathPlugin } from "./math.ts";

export { mathPlugin };

export interface MathRenderOptions {
	/** A block (centred, on its own line) rather than math in a line of text. */
	display?: boolean;
	/** `html` needs KaTeX's stylesheet and fonts; `mathml` is drawn by the browser itself (a printed page that loads nothing). */
	output?: "html" | "mathml" | "htmlAndMathml";
}

/** The HTML for `latex`, and the error KaTeX found in it when there is one (the HTML then shows it). */
export function renderMath(latex: string, options: MathRenderOptions = {}): { html: string; error: string | null } {
	const settings = { displayMode: options.display ?? false, output: options.output ?? "htmlAndMathml", strict: false, trust: false, maxSize: 50, maxExpand: 1000 } as const;
	try {
		return { html: katex.renderToString(latex, { ...settings, throwOnError: true }), error: null };
	} catch (error) {
		const message = error instanceof Error ? error.message.replace(/^KaTeX parse error: /, "") : String(error);
		return { html: katex.renderToString(latex, { ...settings, throwOnError: false, errorColor: "currentColor" }), error: message };
	}
}

/** A markdown-it renderer that reads `$…$` and `$$…$$` and draws them with KaTeX (the export of a doc). */
export function mathMarkdown(md: MarkdownIt, output: MathRenderOptions["output"] = "htmlAndMathml"): MarkdownIt {
	mathPlugin(md);
	md.renderer.rules.math_inline = (tokens, idx) => `<span class="math math-inline">${renderMath(tokens[idx]!.content, { output }).html}</span>`;
	md.renderer.rules.math_block = (tokens, idx) => `<div class="math math-block">${renderMath(tokens[idx]!.content, { display: true, output }).html}</div>\n`;
	return md;
}
