// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { docSlugs, type DocMeta } from "@yard/shared/canvas";
import { viewOfPath } from "./file-views.ts";

const hrefs = { doc: (id: string, sheet: string | null) => `/d/${id}${sheet ? `?sheet=${sheet}` : ""}`, prototype: (id: string, sheet: string | null) => `/p/${id}${sheet ? `?sheet=${sheet}` : ""}` };
const docs = [
	{ id: "doc_abcd1234zz", title: "Launch plan", sheetId: null },
	{ id: "doc_efgh5678zz", title: "Notes", sheetId: "sht_1x" },
];
const prototypes = [{ id: "blk_proto", title: "Login", image: "prototypes/login/round-2/shots/form.png", sheetId: null }];
const library = { docs, prototypes };
const slug = (id: string) => docSlugs(docs.filter((doc) => doc.sheetId === docs.find((d) => d.id === id)!.sheetId) as unknown as DocMeta[]).get(id)!;

describe("viewOfPath", () => {
	test("a doc's Markdown opens as the doc", () => {
		expect(viewOfPath(`docs/${slug("doc_abcd1234zz")}.md`, library, hrefs)).toEqual({ kind: "doc", href: "/d/doc_abcd1234zz", label: "Doc “Launch plan”" });
	});

	test("a doc kept in another document is found under its folder", () => {
		expect(viewOfPath(`sheets/sht_1x/docs/${slug("doc_efgh5678zz")}.md`, library, hrefs)?.href).toBe("/d/doc_efgh5678zz?sheet=sht_1x");
	});

	test("a doc renamed since its file was named is still found by its id's prefix", () => {
		expect(viewOfPath("docs/abcd1234-old-name.md", library, hrefs)?.href).toBe("/d/doc_abcd1234zz");
	});

	test("any file of a prototype's folder opens the prototype", () => {
		expect(viewOfPath("prototypes/login/round-1/form.html", library, hrefs)).toEqual({ kind: "prototype", href: "/p/blk_proto", label: "Prototype “Login”" });
	});

	test("uploads, unknown docs and other files stay files", () => {
		expect(viewOfPath("uploads/photo.png", library, hrefs)).toBeNull();
		expect(viewOfPath("docs/zzzz9999-gone.md", library, hrefs)).toBeNull();
		expect(viewOfPath("prototypes/other/prototype.json", library, hrefs)).toBeNull();
		expect(viewOfPath("notes/todo.md", library, hrefs)).toBeNull();
	});
});
