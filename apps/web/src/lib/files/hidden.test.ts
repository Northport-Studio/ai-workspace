// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { INTERNAL, isHidden } from "./hidden.ts";

const WORK = [".yard/report.md", ".yard/screenshots/today.png", ".yard/sources/chart/draw.py", ".yard/scratch/out.json", ".yard/scratch/claude/scratchpad/notes.md"];
const BOOKKEEPING = [".yard", ".yard/progress.md", ".yard/canvas/blk_1.json", ".yard/context.json", ".yard/attachments/a.png", ".yard/run/canvas/x.json", ".yard/snapshot.json", ".yard/report.md.bak", ".yard/report.md/x", ".yard/screenshots", ".yard/scratchy/x", ".yard/sources"];

describe("hidden paths", () => {
	test("of .yard/, only the report and the agent's work folders are listed", () => {
		for (const path of WORK) expect(INTERNAL.test(path)).toBe(false);
		for (const path of BOOKKEEPING) expect(INTERNAL.test(path)).toBe(true);
		expect(INTERNAL.test("docs/.yard/x")).toBe(false);
	});

	test("the report and the work folders are never hidden files; other dotfiles are", () => {
		for (const path of WORK) expect(isHidden(path)).toBe(false);
		expect(isHidden(".gitignore")).toBe(true);
		expect(isHidden(".claude/settings.json")).toBe(true);
		expect(isHidden("a/.claude/x.json")).toBe(true);
		expect(isHidden("docs/.yard/scratch/x")).toBe(true);
		expect(isHidden("src/app.ts")).toBe(false);
	});
});
