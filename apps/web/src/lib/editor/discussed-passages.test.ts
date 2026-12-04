// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { findPassage } from "./discussed-passages.ts";

describe("findPassage", () => {
	const text = "Exports run  nightly. Old ones are kept for 30 days.";
	test("finds a quote whose white space was folded, mapping back to the text", () => {
		const at = findPassage(text, "run nightly.");
		expect(at).not.toBeNull();
		expect(text.slice(at!.from, at!.to)).toBe("run  nightly.");
	});
	test("a quote cut short or running past the block is found by its start", () => {
		const cut = findPassage(text, "Old ones are kept…");
		expect(text.slice(cut!.from, cut!.to)).toBe("Old ones are kept");
		const over = findPassage(text, "for 30 days. And the next paragraph too");
		expect(text.slice(over!.from, over!.to)).toBe("for 30 days.");
	});
	test("nothing for a quote not there, or too short", () => {
		expect(findPassage(text, "weekly")).toBeNull();
		expect(findPassage(text, "Ex")).toBeNull();
	});
});
