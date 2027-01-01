// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { cellFileName, NOTEBOOK_MAX_CELLS, parseNotebook, stripAnsi } from "./notebook.ts";

const nb = (cells: unknown[], metadata: unknown = { language_info: { name: "python" } }) => JSON.stringify({ nbformat: 4, metadata, cells });

describe("parseNotebook", () => {
	test("cells and their saved outputs", () => {
		const r = parseNotebook(
			nb([
				{ cell_type: "markdown", source: ["# Title\n", "Some *text*"] },
				{
					cell_type: "code",
					execution_count: 3,
					source: "print(1)\n1+1",
					outputs: [
						{ output_type: "stream", name: "stdout", text: ["1\n"] },
						{ output_type: "execute_result", data: { "text/plain": "2" } },
						{ output_type: "display_data", data: { "image/png": "iVBORw0KGgo=\n", "text/plain": "<Figure>" } },
						{ output_type: "display_data", data: { "text/html": "<b>hi</b>", "text/plain": "hi" } },
						{ output_type: "display_data", data: { "image/svg+xml": ["<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"] } },
						{ output_type: "error", ename: "ValueError", evalue: "bad", traceback: ["\u001b[31mValueError\u001b[0m: bad"] },
					],
				},
				{ cell_type: "raw", source: "raw" },
				{ cell_type: "unknown", source: "x" },
			]),
		);
		if (!r.ok) throw new Error(r.error);
		const { cells, language } = r.notebook;
		expect(language).toBe("python");
		expect(cells.map((c) => c.type)).toEqual(["markdown", "code", "raw"]);
		expect(cells[0]!.source).toBe("# Title\nSome *text*");
		expect(cells[1]!.count).toBe(3);
		const out = cells[1]!.outputs;
		expect(out[0]).toEqual({ kind: "text", text: "1\n", stream: "stdout" });
		expect(out[1]).toEqual({ kind: "text", text: "2" });
		expect(out[2]).toEqual({ kind: "image", src: "data:image/png;base64,iVBORw0KGgo=", alt: "<Figure>" });
		expect(out[3]).toEqual({ kind: "html", html: "<b>hi</b>" });
		// An SVG is only ever an image, never markup in the page.
		expect(out[4]!.kind).toBe("image");
		expect((out[4] as { src: string }).src.startsWith("data:image/svg+xml")).toBe(true);
		// The traceback's last line repeats the name, so it is dropped.
		expect(out[5]).toEqual({ kind: "error", name: "ValueError: bad", text: "" });
	});
	test("not a notebook", () => {
		expect(parseNotebook("{").ok).toBe(false);
		expect(parseNotebook("{\"a\":1}").ok).toBe(false);
	});
	test("a bad image and too many cells", () => {
		const bad = parseNotebook(nb([{ cell_type: "code", source: "", outputs: [{ output_type: "display_data", data: { "image/png": "<script>" } }] }]));
		if (!bad.ok) throw new Error(bad.error);
		expect(bad.notebook.cells[0]!.outputs[0]!.kind).toBe("skipped");
		const many = parseNotebook(nb(Array.from({ length: NOTEBOOK_MAX_CELLS + 3 }, () => ({ cell_type: "markdown", source: "x" }))));
		if (!many.ok) throw new Error(many.error);
		expect(many.notebook.cells.length).toBe(NOTEBOOK_MAX_CELLS);
		expect(many.notebook.more).toBe(3);
	});
	test("language from the kernel", () => {
		const r = parseNotebook(nb([], { kernelspec: { language: "julia" } }));
		if (!r.ok) throw new Error(r.error);
		expect(cellFileName(r.notebook.language)).toBe("cell.jl");
		expect(stripAnsi("\u001b[1;32mok\u001b[0m")).toBe("ok");
	});
});
