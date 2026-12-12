// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { factsOf, fileBadge, fileNote, pdfPages, stagedNote, tableRows } from "./file-facts.ts";

describe("file facts", () => {
	test("the badge: a PDF, a table, or anything else", () => {
		expect([fileBadge("Q3 report.pdf"), fileBadge("signups.csv"), fileBadge("budget.xlsx"), fileBadge("notes.md")]).toEqual(["pdf", "table", "table", "other"]);
	});
	test("a PDF's pages and a table's rows", () => {
		expect(pdfPages("<< /Type /Pages /Count 2 >> << /Type /Page >> << /Type/Page >>")).toBe(2);
		expect(pdfPages("no pages here")).toBeNull();
		expect(tableRows("name,email\na,b\n\nc,d\n")).toBe(2);
	});
	test("read from the bytes", async () => {
		expect(await factsOf("t.csv", new Blob(["h\n1\n2\n3"]))).toEqual({ size: 7, rows: 3 });
	});
	test("a sent file's line and a staged file's line", () => {
		expect(fileNote("deck.pdf", { pages: 12, size: 6.4 * 1024 * 1024 })).toBe("PDF · 12 pages · 6.4 MB");
		expect(fileNote("signups.csv", { rows: 1204, size: 84 * 1024 })).toBe("CSV · 1,204 rows · 84 KB");
		expect(stagedNote("image.png", { pasted: true, size: 412 * 1024 })).toBe("Pasted · 412 KB");
		expect(stagedNote("deck.pdf", { pages: 4, size: 1.8 * 1024 * 1024 })).toBe("4 pages · 1.8 MB");
		expect(stagedNote("deck.pdf", { progress: 0.62 })).toBe("Uploading · 62%");
	});
});
