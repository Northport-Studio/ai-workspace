// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { renderMarkdown } from "#lib/chat/markdown.ts";
import { notePrintHtml, printDocument } from "./export-markdown.ts";

describe("a note printed as a PDF", () => {
	test("inline and block math are drawn as MathML, as a doc's PDF draws them", async () => {
		const html = await notePrintHtml("Euler: $e^{i\\pi}+1=0$.\n\n$$\n\\int_0^1 x\\,dx\n$$\n");
		expect(html).toContain(`<span class="math math-inline"><span class="katex"><math xmlns="http://www.w3.org/1998/Math/MathML">`);
		expect(html).toContain(`<div class="math math-block"><span class="katex"><math xmlns="http://www.w3.org/1998/Math/MathML" display="block">`);
		expect(html).toContain("<mo>∫</mo>");
		// MathML only: the page loads no KaTeX stylesheet or font.
		expect(html).not.toContain("katex-html");
		expect(html).not.toContain("$");
	});

	test("a price, an escaped dollar and code stay as they are; TeX that does not read shows its source", async () => {
		const html = await notePrintHtml("It costs $5 and $10.\n\n\\$x\\$ is text.\n\n`$y$` is code.\n\n$\\frac{1$ is broken.");
		expect(html).toContain("<p>It costs $5 and $10.</p>\n<p>$x$ is text.</p>\n<p><code>$y$</code> is code.</p>");
		expect(html).not.toContain("<math");
		expect(html).toContain(`<span class="math math-inline"><span class="katex-error"`);
		expect(html).toContain(">\\frac{1</span>");
	});

	test("without math the note renders as before, and chat's Markdown still leaves dollars as text", async () => {
		const text = "A **note** with a table.\n\n| a | b |\n| - | - |\n| 1 | 2 |";
		expect(await notePrintHtml(text)).toBe(renderMarkdown(text));
		expect(renderMarkdown("$x^2$")).toBe("<p>$x^2$</p>\n");
	});

	test("file prints draw math, retain workspace pictures and keep prices out of code spans", async () => {
		const html = await notePrintHtml("A price $5 then `$x$`. Math: $y^2$.\n\n![Plot](uploads/plot.png)", (path) => `https://api.test/file?path=${path}`);
		expect(html).toContain("A price $5 then <code>$x$</code>");
		expect(html).toContain("<math");
		expect(html).toContain("https://api.test/file?path=uploads/plot.png");
	});

	test("the printed page styles math for paper", () => {
		const page = printDocument(`<div class="math math-block"><math display="block"><mi>x</mi></math></div>`, "Note");
		expect(page).toContain(".math-block { margin: 0 0 0.75em; text-align: center;");
		expect(page).toContain("<math display=\"block\"><mi>x</mi></math>");
	});
});
