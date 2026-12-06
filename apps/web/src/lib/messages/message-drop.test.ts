// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { isEmptyDrop, messageOfDrop } from "./message-drop.ts";

describe("messageOfDrop", () => {
	test("a file from the computer is uploaded", () => {
		const file = new File(["a"], "photo.png", { type: "image/png" });
		const drop = messageOfDrop([{ type: "image", id: "photo.png", label: "photo.png", source: {}, file }]);
		expect(drop.files).toEqual([file]);
		expect(drop.text).toBe("");
	});

	test("a workspace file is attached as a copy; a repository's file is not", () => {
		const drop = messageOfDrop([
			{ type: "file", id: "uploads/export-report.csv", label: "export-report.csv", source: { path: "uploads/export-report.csv" } },
			{ type: "file", id: "uploads/export-report.csv", label: "export-report.csv", source: { path: "uploads/export-report.csv" } },
			{ type: "file", id: "src/a.ts", label: "a.ts", source: { path: "src/a.ts", repoId: "repo_atlas" }, data: { href: "https://x.test/a" } },
		]);
		expect(drop.paths).toEqual([{ path: "uploads/export-report.csv", name: "export-report.csv" }]);
		expect(drop.text).toBe("[[file:src/a.ts]](a.ts)");
	});

	test("a doc, a task or a project is written as its reference", () => {
		const drop = messageOfDrop([
			{ type: "doc", id: "doc_abc123", label: "Launch plan", source: { sheetId: null } },
			{ type: "task", id: "tsk_demo42", label: "T-42 Export queue stalls", source: {} },
			{ type: "project", id: "ctr_1", label: "Export to CSV", source: {} },
		]);
		expect(drop.text.split("\n")).toEqual(["[[doc:doc_abc123]](Launch plan)", "[[task:tsk_demo42]](T-42 Export queue stalls)", "[[project:ctr_1]](Export to CSV)"]);
		expect(drop.paths).toEqual([]);
	});

	test("addresses and text go into the text; nothing is an empty drop", () => {
		const drop = messageOfDrop([
			{ type: "url", id: "https://example.com", label: "https://example.com", source: {}, data: { url: "https://example.com" } },
			{ type: "text", id: "text", label: "hello", source: {}, data: { text: " hello " } },
		]);
		expect(drop.text).toBe("https://example.com\nhello");
		expect(isEmptyDrop(messageOfDrop([]))).toBe(true);
	});
});
