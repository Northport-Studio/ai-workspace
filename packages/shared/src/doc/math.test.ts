import { describe, expect, test } from "bun:test";
import type { Node as PmNode } from "@tiptap/pm/model";
import * as Y from "yjs";
import { kindOf, turnInto } from "./blocks.ts";
import { applyMarkdownToFragment, fragmentToMarkdown, markdownToNode, nodeToMarkdown } from "./markdown.ts";
import { mathMarkdown, renderMath } from "./math-render.ts";
import { createMarkdown } from "../markdown.ts";
import { docSchema as s } from "./schema.ts";

const doc = (...blocks: PmNode[]) => s.nodes.doc!.create(null, blocks);
const p = (...content: (PmNode | string)[]) => s.nodes.paragraph!.create(null, content.map((c) => (typeof c === "string" ? s.text(c) : c)));
const inline = (latex: string) => s.nodes.mathInline!.create({ latex });
const block = (latex: string) => s.nodes.mathBlock!.create({ latex });

/** What the Markdown reads as, block by block: math as `{latex}`, text as text. */
const read = (markdown: string) =>
	markdownToNode(markdown)
		.toJSON()
		.content.map((node: { type: string; attrs?: { latex: string }; content?: { type: string; text?: string; attrs?: { latex: string } }[] }) =>
			node.type === "mathBlock" ? { block: node.attrs!.latex } : (node.content ?? []).map((c) => (c.type === "mathInline" ? { math: c.attrs!.latex } : (c.text ?? c.type))),
		);

/** Written, read back and written again: the same document and the same Markdown. */
const roundTrips = (node: PmNode): string => {
	const markdown = nodeToMarkdown(node);
	const back = markdownToNode(markdown);
	expect(back.toJSON()).toEqual(node.toJSON());
	expect(nodeToMarkdown(back)).toBe(markdown);
	return markdown;
};

describe("math in Markdown", () => {
	test("a price never consumes dollars inside a code span", () => {
		expect(read("A price $5 then `$x$`.")).toEqual([["A price $5 then ", "$x$", "."]]);
	});

	test("$…$ in a line and $$…$$ on lines of their own read as math", () => {
		expect(read("Euler: $e^{i\\pi}+1=0$.")).toEqual([["Euler: ", { math: "e^{i\\pi}+1=0" }, "."]]);
		expect(read("$$\n\\int_0^1 x^2\\,dx\n$$")).toEqual([{ block: "\\int_0^1 x^2\\,dx" }]);
		expect(read("$$ a+b $$")).toEqual([{ block: "a+b" }]);
		expect(read("$a$$b$")).toEqual([[{ math: "a" }, { math: "b" }]]);
	});

	test("money stays text: a space after the opening $, a space before or a digit after the closing one", () => {
		expect(read("It costs $5 and $10.")).toEqual([["It costs $5 and $10."]]);
		expect(read("From $5-$10 a seat")).toEqual([["From $5-$10 a seat"]]);
		expect(read("$ 5 and 6 $")).toEqual([["$ 5 and 6 $"]]);
		expect(read("a $$ b")).toEqual([["a $$ b"]]);
		// `$$` with no line to close it is text.
		expect(JSON.stringify(read("$$\nno closing line"))).not.toContain("block");
	});

	test("\\$ is always a dollar sign, and is written only where it is needed", () => {
		expect(read("costs \\$3, or \\$x\\$")).toEqual([["costs $3, or $x$"]]);
		expect(roundTrips(doc(p("It costs $5 and $10.")))).toBe("It costs $5 and $10.\n");
		expect(roundTrips(doc(p("$x$ is not math here")))).toBe("\\$x$ is not math here\n");
		expect(roundTrips(doc(p("a $$ b")))).toBe("a \\$$ b\n");
		roundTrips(doc(p("$a\\$")));
		roundTrips(doc(p("$$ not math $$")));
	});

	test("math and its neighbours round-trip: a digit after it, a price before it, links and code", () => {
		expect(roundTrips(doc(p("pay $", inline("x"), "2 then $5 x$y")))).toContain("&#50;");
		roundTrips(doc(p("a $b ", s.text("c$ d", [s.marks.link!.create({ href: "https://e.com/$x" })]))));
		expect(roundTrips(doc(p(s.text("$x$", [s.marks.code!.create()]))))).toBe("`$x$`\n");
		expect(roundTrips(doc(p("Area ", inline("\\pi r^2"), " of a circle")))).toBe("Area $\\pi r^2$ of a circle\n");
	});

	test("a block round-trips in a list, with blank lines and a line that is only $$", () => {
		roundTrips(doc(s.nodes.bulletList!.create(null, [s.nodes.listItem!.create(null, [p("i"), block("a\n\nb")])])));
		expect(roundTrips(doc(block("x^2")))).toBe("$$\nx^2\n$$\n");
		// A line of only `$$` would close the block: it is written as TeX's own dollar signs, and stays so.
		expect(nodeToMarkdown(doc(block("a\n$$\nb")))).toBe("$$\na\n\\$\\$\nb\n$$\n");
		roundTrips(doc(block("a\n\\$\\$\nb")));
	});

	test("math in a table cell keeps its | escaped", () => {
		const cell = (kind: "tableCell" | "tableHeader", ...content: (PmNode | string)[]) => s.nodes[kind]!.create(null, p(...content));
		const table = s.nodes.table!.create(null, [s.nodes.tableRow!.create(null, [cell("tableHeader", "a")]), s.nodes.tableRow!.create(null, [cell("tableCell", inline("\\|x\\|"))])]);
		roundTrips(doc(table));
	});

	test("an agent's Markdown edit keeps math through the live document", () => {
		const markdown = "Total: $\\sum_i x_i$ for $5.\n\n$$\nE = mc^2\n$$\n";
		const fragment = new Y.Doc().getXmlFragment("doc");
		applyMarkdownToFragment(fragment, markdown);
		expect(fragmentToMarkdown(fragment)).toBe(markdown);
	});

	test("a line turns into a math block and back into text", () => {
		const start = doc(p("x^2 + y^2"));
		const turned = turnInto(start, 0, "math");
		expect(turned).not.toBeNull();
		const math = turned!.tr.doc.firstChild!;
		expect(kindOf(turned!.tr.doc, 0)).toBe("math");
		expect(math.attrs.latex).toBe("x^2 + y^2");
		const back = turnInto(turned!.tr.doc, 0, "paragraph");
		expect(back!.tr.doc.firstChild!.textContent).toBe("x^2 + y^2");
	});
});

describe("math drawn", () => {
	test("KaTeX draws TeX; TeX that does not read is drawn with the error, never thrown", () => {
		expect(renderMath("x^2").html).toContain("katex");
		expect(renderMath("x^2", { display: true }).html).toContain("katex-display");
		const bad = renderMath("\\frac{1");
		expect(bad.error).not.toBeNull();
		expect(bad.html).toContain("\\frac{1");
		// Links and other commands that need trust are drawn as their names.
		expect(renderMath("\\href{javascript:alert(1)}{x}").html).not.toContain("href=");
	});

	test("a markdown-it renderer draws math and leaves prices alone", () => {
		const html = mathMarkdown(createMarkdown({}), "mathml").render("$x$ for $5 and $10");
		expect(html).toContain(`<span class="math math-inline">`);
		expect(html).toContain("for $5 and $10");
	});
});
