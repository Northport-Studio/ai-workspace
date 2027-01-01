// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { nameParts, planMove, renamed, renameHint, renameRefusal, untitledName } from "./rename.ts";

/* Rename keeps a bundle's suffix whatever is typed, and a file's extension unless a new one is typed (A8). */

describe("the suffix lock", () => {
	test("a bundle's suffix is locked and always put back", () => {
		const parts = nameParts("plan.ydoc", true);
		expect(parts).toEqual({ stem: "plan", suffix: ".ydoc", locked: true });
		expect(renamed(parts, "pricing")).toBe("pricing.ydoc");
		expect(renamed(parts, "pricing.ydoc")).toBe("pricing.ydoc");
		expect(renamed(parts, "pricing.md")).toBe("pricing.md.ydoc");
		expect(renamed(nameParts("ENG-12.item", true), "ENG-13")).toBe("ENG-13.item");
	});

	test("a file's extension stays, whatever is typed", () => {
		const parts = nameParts("notes.md", false);
		expect(parts).toEqual({ stem: "notes", suffix: ".md", locked: false });
		expect(renamed(parts, "draft")).toBe("draft.md");
		expect(renamed(parts, "draft.md")).toBe("draft.md");
		expect(renamed(parts, "v1.2 draft")).toBe("v1.2 draft.md");
		expect(renameHint(parts)).toBe("Enter to rename · the .md extension stays");
		expect(renameHint(nameParts("plan.ydoc", true))).toBe("Enter to rename · the .ydoc ending stays");
		expect(renameHint(nameParts("src", true))).toBe("Enter to rename · Esc to cancel");
	});

	test("a folder, a dotfile and a name with no dot are edited whole", () => {
		expect(nameParts("src", true)).toEqual({ stem: "src", suffix: "", locked: false });
		expect(nameParts("plans.v2", true).locked).toBe(false);
		expect(nameParts(".env", false)).toEqual({ stem: ".env", suffix: "", locked: false });
		expect(renamed(nameParts("Makefile", false), " Rakefile ")).toBe("Rakefile");
	});
});

describe("renameRefusal", () => {
	const doc = nameParts("plan.ydoc", true);
	test("a taken name is refused, whatever its case, but not the entry's own", () => {
		expect(renameRefusal(doc, "Notes.ydoc", ["plan.ydoc", "notes.ydoc"], "plan.ydoc")).toContain("already called");
		expect(renameRefusal(doc, "plan.ydoc", ["plan.ydoc"], "plan.ydoc")).toBeNull();
	});
	test("a bundle's stem stays plain; a slash is never a name", () => {
		expect(renameRefusal(doc, "my plan.ydoc", [], "plan.ydoc")).toContain("Letters, digits");
		expect(renameRefusal(nameParts("a.md", false), "a/b.md", [], "a.md")).not.toBeNull();
		expect(renameRefusal(nameParts("a.md", false), "my notes.md", [], "a.md")).toBeNull();
	});
});

test("a new folder takes the next free untitled name", () => {
	expect(untitledName([])).toBe("untitled folder");
	expect(untitledName(["Untitled Folder", "untitled folder 2"])).toBe("untitled folder 3");
});

describe("planMove", () => {
	test("each path lands under its own name; those already there are left out", () => {
		expect(planMove(["a/x.md", "y.md"], "a", ["x.md"])).toEqual({ moves: [{ from: "y.md", to: "a/y.md" }], refused: [] });
	});
	test("a folder into itself, a name taken there and two of one name are refused", () => {
		const plan = planMove(["docs", "b/notes.md", "c/notes.md", "d/taken.md"], "docs/sub", ["taken.md"]);
		expect(plan.moves).toEqual([{ from: "b/notes.md", to: "docs/sub/notes.md" }]);
		expect(plan.refused.map((r) => r.from)).toEqual(["docs", "c/notes.md", "d/taken.md"]);
	});
});
