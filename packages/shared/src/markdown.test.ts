import { expect, test } from "bun:test";
import { createMarkdown } from "./markdown.ts";

test("raw HTML is never rendered", () => {
	expect(createMarkdown().render("<b>x</b>")).toBe("<p>&lt;b&gt;x&lt;/b&gt;</p>\n");
});

test("linkify and images are options", () => {
	expect(createMarkdown().render("https://a.dev")).toBe("<p>https://a.dev</p>\n");
	expect(createMarkdown({ linkify: true }).render("https://a.dev")).toContain('<a href="https://a.dev">');
	expect(createMarkdown().render("![a](b.png)")).toContain('<img src="b.png" alt="a">');
	expect(createMarkdown({ images: false }).render("![a](b.png)")).not.toContain("<img");
});

test("the commonmark preset has no tables", () => {
	const table = "| a |\n| - |\n| b |";
	expect(createMarkdown().render(table)).toContain("<table>");
	expect(createMarkdown({ preset: "commonmark" }).render(table)).not.toContain("<table>");
});

test("heading ids", () => {
	expect(createMarkdown({ headingIds: true }).render("## Keep {#retention}")).toBe('<h2 id="retention">Keep</h2>\n');
	expect(createMarkdown().render("## Keep {#retention}")).toBe("<h2>Keep {#retention}</h2>\n");
});
