// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { INTERNAL, isHidden } from "./hidden.ts";

describe("hidden paths", () => {
	test("of .yard/, only the report is listed", () => {
		expect(INTERNAL.test(".yard/report.md")).toBe(false);
		for (const path of [".yard", ".yard/progress.md", ".yard/canvas/blk_1.json", ".yard/report.md.bak", ".yard/report.md/x"]) expect(INTERNAL.test(path)).toBe(true);
		expect(INTERNAL.test("docs/.yard/x")).toBe(false);
	});

	test("the report is never a hidden file; other dotfiles are", () => {
		expect(isHidden(".yard/report.md")).toBe(false);
		expect(isHidden(".gitignore")).toBe(true);
		expect(isHidden("a/.claude/x.json")).toBe(true);
		expect(isHidden("src/app.ts")).toBe(false);
	});
});
