// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { fileDrop, onlyLocalFiles } from "./file-drop.ts";

const drag = (data: Record<string, string>) => ({ types: Object.keys(data), getData: (type: string) => data[type] ?? "" });

describe("onlyLocalFiles", () => {
	test("file addresses, comments ignored", () => {
		expect(onlyLocalFiles("# from Files\r\nfile:///home/a/report.pdf\r\nfile:///home/a/b.png")).toBe(true);
	});
	test("a web address among them", () => {
		expect(onlyLocalFiles("file:///home/a/report.pdf\nhttps://example.com/x")).toBe(false);
	});
	test("nothing", () => {
		expect(onlyLocalFiles("")).toBe(false);
		expect(onlyLocalFiles("# only a comment")).toBe(false);
	});
});

describe("fileDrop", () => {
	test("files from a file manager, with their addresses: uploaded, not typed", () => {
		expect(fileDrop(drag({ Files: "", "text/uri-list": "file:///home/a/report.pdf", "text/plain": "file:///home/a/report.pdf" }))).toBe("upload");
	});
	test("only a local address: refused", () => {
		expect(fileDrop(drag({ "text/uri-list": "file:///home/a/report.pdf", "text/plain": "file:///home/a/report.pdf" }))).toBe("refuse");
	});
	test("a web link or text: left to the editor", () => {
		expect(fileDrop(drag({ "text/uri-list": "https://example.com", "text/plain": "https://example.com" }))).toBe("text");
		expect(fileDrop(drag({ "text/plain": "hello" }))).toBe("text");
		expect(fileDrop(null)).toBe("text");
	});
});
