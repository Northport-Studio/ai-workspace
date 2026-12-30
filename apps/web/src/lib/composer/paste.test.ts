// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { isLink, linkTitle, linksOnly, readPaste } from "./paste.ts";
import { complete, triggerAt } from "./triggers.ts";

const file = (name: string, type: string) => new File(["x"], name, { type });

describe("paste", () => {
	test("images are uploaded first, then other files; the text is not inserted", () => {
		const read = readPaste({ files: [file("notes.txt", "text/plain"), file("shot.png", "image/png")], text: "notes.txt" });
		expect(read.uploads.map((f) => f.name)).toEqual(["shot.png", "notes.txt"]);
		expect(read.links).toEqual([]);
		expect(read.text).toBeNull();
	});

	test("a pasted screenshot without a name gets one", () => {
		const read = readPaste({ files: [file("image.png", "image/png")], text: "" });
		expect(read.uploads[0]!.name).toMatch(/^pasted-\d{4}-\d\d-\d\d-\d\d-\d\d-\d\d\.png$/);
		expect(read.uploads[0]!.type).toBe("image/png");
	});

	test("a paste of only links becomes link chips, once each", () => {
		const read = readPaste({ files: [], text: "https://github.com/acme/web/pull/482\n https://example.com/a  https://github.com/acme/web/pull/482" });
		expect(read.links).toEqual(["https://github.com/acme/web/pull/482", "https://example.com/a"]);
		expect(read.text).toBeNull();
	});

	test("text with a link in it stays text", () => {
		const read = readPaste({ files: [], text: "see https://example.com for more" });
		expect(read).toEqual({ uploads: [], links: [], text: "see https://example.com for more" });
	});

	test("what counts as a link", () => {
		expect(isLink("https://example.com/x?y=1")).toBe(true);
		expect(isLink("http://localhost:5173")).toBe(true);
		expect(isLink("ftp://example.com")).toBe(false);
		expect(isLink("example.com")).toBe(false);
		expect(linksOnly("   ")).toBeNull();
	});

	test("a link chip's title", () => {
		expect(linkTitle("https://www.github.com/acme/web/pull/482")).toBe("github.com › pull/482");
		expect(linkTitle("https://example.com/")).toBe("example.com");
	});
});

describe("triggers", () => {
	test("@ and # start a word; / only the message", () => {
		expect(triggerAt("hi @an", 6)).toEqual({ char: "@", query: "an", start: 3 });
		expect(triggerAt("see #NORTH-1", 12)).toEqual({ char: "#", query: "NORTH-1", start: 4 });
		expect(triggerAt("/pla", 4)).toEqual({ char: "/", query: "pla", start: 0 });
		expect(triggerAt("a/b", 3)).toBeNull();
		expect(triggerAt("go /plan", 8)).toBeNull();
		expect(triggerAt("mail a@b", 8)).toBeNull();
		expect(triggerAt("hi @ana done", 12)).toBeNull();
	});

	test("a pick replaces the trigger and puts the caret after it", () => {
		const t = triggerAt("ask @an about it", 7)!;
		expect(complete("ask @an about it", t, "@ana")).toEqual({ value: "ask @ana about it", caret: 9 });
	});
});
