// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { ITEM_TABS } from "@yard/shared/redirects";
import { itemTabParam, legacyTab } from "./legacy-tabs.ts";
import { tabValue } from "./tabs.ts";

describe("old project tabs on the item page (W26)", () => {
	test("every old tab is an item tab, written back as it was mapped", () => {
		// The old project page's tabs.
		for (const view of ["overview", "changes", "context", "plan", "screens", "sheet", "files", "apps", "talk", "mods", "crew"]) expect(view in ITEM_TABS).toBe(true);
		for (const [old, value] of Object.entries(ITEM_TABS)) {
			const choice = legacyTab(old);
			expect(choice).not.toBeNull();
			// The table names only tabs the item page has: what it opens is what the table says.
			expect(tabValue(choice!)).toBe(value);
		}
	});

	test("the folded names", () => {
		expect(legacyTab("talk")).toEqual({ tab: "conversation", more: null, mod: null });
		expect(legacyTab("ports")?.tab).toBe("preview");
		expect(legacyTab("sheet")?.tab).toBe("conversation");
		expect(legacyTab("attached")).toEqual({ tab: "more", more: "context", mod: null });
		expect(legacyTab("mod:board/kanban")).toEqual({ tab: "more", more: "mods", mod: "board/kanban" });
		expect(legacyTab("nonsense")).toBeNull();
		expect(legacyTab(null)).toBeNull();
	});

	test("the page's ?tab=: today's tabs stay, old ones become theirs, unknown ones Conversation", () => {
		// The item's Canvas tab was removed: its address opens what the item has in its context.
		expect(itemTabParam("canvas")).toBe("context");
		expect(itemTabParam("changes")).toBe("changes");
		expect(itemTabParam("files")).toBe("files");
		expect(itemTabParam("mod:board/kanban")).toBe("mod:board/kanban");
		expect(itemTabParam("git")).toBe("changes");
		expect(itemTabParam("attached")).toBe("context");
		expect(itemTabParam("talk")).toBeNull();
		expect(itemTabParam("nonsense")).toBeNull();
		expect(itemTabParam(null)).toBeNull();
	});
});
