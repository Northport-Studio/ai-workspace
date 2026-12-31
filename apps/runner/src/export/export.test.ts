import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Owner } from "../fs/ops.ts";
import { markdownToDocx, markdownToWordBody } from "./docx.ts";
import { docMarkdown, exportName } from "./markdown.ts";
import { chromiumArgv, markdownToPdf, printPage } from "./pdf.ts";

const owner: Owner = { uid: 0, gid: 0, chown: false };

const PAGE = [
	"Intro with **bold**, *italic*, ~~gone~~, `code` and a [link](https://example.com/a?b=1&c=2).",
	"",
	"## Plan",
	"",
	"- one",
	"- two",
	"  1. nested",
	"",
	"> quoted",
	"",
	"```ts",
	"const x = 1 < 2;",
	"```",
	"",
	"| Name | Value |",
	"| ---- | ----- |",
	"| a    | 1     |",
	"",
	"---",
	"",
	"See [[doc:doc_abc123]](Other doc) and ![chart](uploads/c.png).",
].join("\n");

const which = (tool: string) => Bun.which(tool);

describe("export to Markdown", () => {
	test("the title as the heading, references as their labels", () => {
		const text = docMarkdown("Q3 plan", PAGE);
		expect(text.startsWith("# Q3 plan\n\nIntro with")).toBe(true);
		expect(text).not.toContain("[[doc:");
		expect(text).toContain("Other doc");
		expect(text.endsWith("\n")).toBe(true);
		expect(exportName('A/B: "plan"', "md")).toBe("A B plan .md".replace(" .", "."));
		expect(exportName("  ", "pdf")).toBe("Untitled.pdf");
	});
});

describe("export to Word", () => {
	test("headings, marks, lists, code, tables and links become WordprocessingML", () => {
		const { body, links } = markdownToWordBody(docMarkdown("Q3 plan", PAGE));
		expect(body).toContain(`<w:pStyle w:val="Title"/>`);
		expect(body).toContain(`<w:pStyle w:val="Heading2"/>`);
		expect(body).toContain("<w:b/>");
		expect(body).toContain("<w:i/>");
		expect(body).toContain("<w:strike/>");
		expect(body).toContain(`<w:pStyle w:val="Code"/>`);
		expect(body).toContain("const x = 1 &lt; 2;");
		expect(body).toContain("<w:tbl>");
		expect(body).toContain("• ");
		expect(body).toContain("1. ");
		expect(body).toContain(`<w:hyperlink r:id="rId2">`);
		expect(links).toEqual(["https://example.com/a?b=1&c=2"]);
	});

	test("math is written as its TeX in the code face; a price stays text", () => {
		const { body } = markdownToWordBody(docMarkdown("M", "Euler: $e^{i\\pi}+1=0$ for $5 and $10.\n\n$$\n\\int_0^1 x\\,dx\n$$"));
		expect(body).toContain(`<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/></w:rPr><w:t xml:space="preserve">e^{i\\pi}+1=0</w:t>`);
		expect(body).toContain("for $5 and $10.");
		expect(body).toContain("\\int_0^1 x\\,dx");
		expect(body).not.toContain("$$");
	});

	test("the same doc makes the same bytes, and the file is a zip whose parts are well-formed XML", async () => {
		const a = markdownToDocx(docMarkdown("Q3 plan", PAGE), "Q3 plan");
		const b = markdownToDocx(docMarkdown("Q3 plan", PAGE), "Q3 plan");
		expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
		expect(Buffer.from(a).subarray(0, 4).toString("hex")).toBe("504b0304");
		if (!which("unzip")) return;
		const dir = mkdtempSync(join(tmpdir(), "docx-"));
		try {
			writeFileSync(join(dir, "doc.docx"), a);
			const unzip = Bun.spawnSync(["unzip", "-q", "doc.docx", "-d", "out"], { cwd: dir });
			expect(unzip.exitCode).toBe(0);
			expect(readdirSync(join(dir, "out/word")).sort()).toEqual(["_rels", "document.xml", "styles.xml"]);
			if (!which("xmllint")) return;
			for (const part of ["[Content_Types].xml", "_rels/.rels", "docProps/core.xml", "word/document.xml", "word/styles.xml", "word/_rels/document.xml.rels"]) {
				const lint = Bun.spawnSync(["xmllint", "--noout", join(dir, "out", part)]);
				expect({ part, code: lint.exitCode, err: lint.stderr.toString() }).toEqual({ part, code: 0, err: "" });
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("export to PDF", () => {
	test("the print page loads nothing and keeps raw HTML as text", () => {
		const page = printPage("# T\n\n<script>alert(1)</script>\n\n![x](https://evil.example/x.png)", "T");
		expect(page).toContain("default-src 'none'");
		expect(page).not.toContain("<script>");
		expect(page).not.toContain("<img");
		expect(chromiumArgv("/h/p.html", "/h/p.pdf", "/h/prof")).toContain("--print-to-pdf=/h/p.pdf");
	});

	test("math is drawn as MathML, which needs no stylesheet or font; a price and \\$ stay text", () => {
		const page = printPage("# T\n\nArea $\\pi r^2$, costs $5 and $10, or \\$3.\n\n$$\nx^2\n$$\n", "T");
		expect(page).toContain(`<span class="math math-inline"><span class="katex"><math`);
		expect(page).toContain(`<div class="math math-block"><span class="katex"><math`);
		expect(page).toContain(`display="block"`);
		expect(page).toContain("costs $5 and $10, or $3.");
		expect(page).not.toContain("katex-html");
		expect(page).not.toMatch(/<link|@font-face|src=/);
	});

	test("a missing Chromium is tool_missing, and the temporary files go", async () => {
		const home = mkdtempSync(join(tmpdir(), "pdf-"));
		try {
			await expect(markdownToPdf(home, owner, "# T\n", "T", { run: async () => null, boxPath: (rel) => join(home, rel) })).rejects.toMatchObject({ code: "tool_missing" });
			expect(readdirSync(join(home, ".yard/export"))).toEqual([]);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	});

	// The real thing where Chromium is installed (it is in the box image); the box is not needed to check the printing.
	test.skipIf(!which("chromium"))(
		"Chromium prints the page to a PDF",
		async () => {
			const home = mkdtempSync(join(tmpdir(), "pdf-"));
			try {
				const pdf = await markdownToPdf(home, owner, docMarkdown("Q3 plan", PAGE), "Q3 plan", {
					run: async (argv) => {
						const proc = Bun.spawn(argv, { stdout: "ignore", stderr: "ignore" });
						return await proc.exited;
					},
					boxPath: (rel) => join(home, rel),
				});
				expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
				expect(pdf.byteLength).toBeGreaterThan(1000);
				expect(readdirSync(join(home, ".yard/export"))).toEqual([]);
			} finally {
				rmSync(home, { recursive: true, force: true });
			}
		},
		60_000,
	);
});
