// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` runs this file.
import { describe, expect, test } from "bun:test";
import { isQuestion, modeFromText } from "./intent.ts";

describe("what a draft starts, from its words", () => {
	test("a question is one that ends in a question mark", () => {
		expect(isQuestion("Where are assets deleted?")).toBe(true);
		expect(isQuestion("Why “this”?” ")).toBe(true);
		expect(isQuestion("Add bulk select")).toBe(false);
		expect(isQuestion("?")).toBe(false);
	});

	test("a question switches Project to Ask, and back once it is not one", () => {
		const asked = modeFromText("Does it handle SSO?", "work", false, false);
		expect(asked).toEqual({ mode: "ask", auto: true });
		expect(modeFromText("Does it handle SSO", asked.mode, false, asked.auto)).toEqual({ mode: "work", auto: false });
	});

	test("a mode picked by hand stays", () => {
		expect(modeFromText("Does it handle SSO?", "work", true, false)).toEqual({ mode: "work", auto: false });
		expect(modeFromText("Make a login screen?", "prototype", false, false)).toEqual({ mode: "prototype", auto: false });
		expect(modeFromText("plain words", "ask", false, false)).toEqual({ mode: "ask", auto: false });
	});
});
