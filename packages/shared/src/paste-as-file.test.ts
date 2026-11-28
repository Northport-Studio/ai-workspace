import { describe, expect, test } from "bun:test";
import { PASTE_AS_FILE_DEFAULT, lengthAfterPaste, pasteAsFile, pastedTextName, pasteThreshold } from "./paste-as-file.ts";

const text = (n: number) => "x".repeat(n);
const at = (value: string, start = value.length, end = start) => ({ value, selection: { start, end } });

describe("pasteAsFile", () => {
	test("a paste at or over the threshold becomes a file", () => {
		expect(pasteAsFile({ pasted: text(10_000), ...at(""), threshold: 10_000, limit: 20_000 })).toBe("file");
		expect(pasteAsFile({ pasted: text(9_999), ...at(""), threshold: 10_000, limit: 20_000 })).toBe("text");
	});

	test("a short paste that would pass the limit becomes a file", () => {
		expect(pasteAsFile({ pasted: text(5_000), ...at(text(16_000)), threshold: 10_000, limit: 20_000 })).toBe("file");
		expect(pasteAsFile({ pasted: text(4_000), ...at(text(16_000)), threshold: 10_000, limit: 20_000 })).toBe("text");
	});

	test("the selection the paste replaces does not count", () => {
		// 16,000 held, 6,000 of them selected: 10,000 + 5,000 stays within 20,000.
		expect(pasteAsFile({ pasted: text(5_000), ...at(text(16_000), 2_000, 8_000), threshold: 10_000, limit: 20_000 })).toBe("text");
		expect(lengthAfterPaste({ pasted: "abc", value: "hello", selection: { start: 1, end: 4 } })).toBe(5);
	});

	test("with the threshold off, only the limit converts", () => {
		expect(pasteAsFile({ pasted: text(15_000), ...at(""), threshold: null, limit: 20_000 })).toBe("text");
		expect(pasteAsFile({ pasted: text(15_000), ...at(text(6_000)), threshold: null, limit: 20_000 })).toBe("file");
	});

	test("with no limit, only the threshold converts", () => {
		expect(pasteAsFile({ pasted: text(50_000), ...at(""), threshold: null, limit: null })).toBe("text");
		expect(pasteAsFile({ pasted: text(12_000), ...at(""), threshold: 10_000, limit: null })).toBe("file");
	});

	test("an empty paste stays text", () => {
		expect(pasteAsFile({ pasted: "", ...at(text(30_000)), threshold: 1, limit: 20_000 })).toBe("text");
	});
});

describe("pastedTextName", () => {
	test("names the paste by its local date and time", () => {
		expect(pastedTextName(new Date(2026, 10, 3, 9, 5))).toBe("pasted-text-2026-11-03-0905.txt");
	});
});

describe("pasteThreshold", () => {
	test("the default when not set, null when off", () => {
		expect(pasteThreshold({})).toBe(PASTE_AS_FILE_DEFAULT);
		expect(pasteThreshold(undefined)).toBe(PASTE_AS_FILE_DEFAULT);
		expect(pasteThreshold({ composer: { pasteAsFileAt: null } })).toBeNull();
		expect(pasteThreshold({ composer: { pasteAsFileAt: 3_000 } })).toBe(3_000);
	});
});
