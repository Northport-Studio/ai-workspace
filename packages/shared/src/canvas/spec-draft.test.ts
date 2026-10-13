import { describe, expect, test } from "bun:test";
import { PrototypeScreen } from "./model.ts";
import { specDraftMarkdown, specDraftMessage, specFileName, specScreens, specTitle } from "./spec-draft.ts";

const screen = (id: string, kept?: boolean, capture?: boolean) => PrototypeScreen.parse({ id, name: id.toUpperCase(), page: `prototypes/x/round-2/${id}.html`, image: `prototypes/x/round-2/shots/${id}.png`, ...(kept === false ? { kept } : {}), ...(capture ? { capture } : {}) });

describe("spec draft", () => {
	test("reads several prototypes, only their kept screens, with their open comments", () => {
		const a = { title: "Board rethink", dir: "prototypes/x", round: 2, screens: specScreens([screen("page"), screen("grid", false), screen("today", undefined, true)]), comments: [{ id: "c1", screen: "page", text: "Docs pinned", author: "Alex", at: "2026-10-01T00:00:00Z" }, { id: "c2", screen: "page", text: "old", author: "Sam", at: "2026-10-01T00:00:00Z", usedInRound: 2 }] };
		const b = { title: "Hero", dir: "prototypes/h", round: 5, screens: specScreens([screen("hero")]), comments: [] };
		const md = specDraftMarkdown({ ask: "A board is docs and files. It opens on a doc.", docs: [{ title: "Launch" }, { title: "Pricing", sections: ["Tiers"] }], prototypes: [a, b], files: ["content.ts"] });
		expect(md).toStartWith("# A board is docs and files\n");
		expect(md).toContain("Written from Launch (whole doc), Pricing (Tiers), Board rethink (round 2, 1 screen), Hero (round 5, 1 screen), content.ts.");
		expect(md).toContain("### Board rethink › PAGE");
		expect(md).not.toContain("GRID");
		expect(md).not.toContain("TODAY");
		expect(md).toContain("- Docs pinned (Alex)");
		expect(md).not.toContain("old");
		expect(md).toContain("- [ ] Hero › HERO works as its screen shows");
		const message = specDraftMessage({ ask: "A board is docs", docs: [{ title: "Launch" }], prototypes: [a], files: [], file: "canvas/blk_x.md" });
		expect(message).toContain("`canvas/blk_x.md`");
		expect(message).toContain("its 1 kept screen as pictures");
	});

	test("titles and file names", () => {
		expect(specTitle("")).toBe("Spec");
		expect(specFileName("A board is docs and files")).toBe("a-board-is-docs-and-files.md");
	});
});
