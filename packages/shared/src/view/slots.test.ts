import { describe, expect, test } from "bun:test";
import { deprecatedSlots, fitsSlot, normalizeView, resolveSlot, SLOT_ALIASES, VIEW_SLOTS } from "./schema.ts";

/* F47: the shell's slots, and the old names that keep meaning the same slot. */

describe("view slots", () => {
	test("the shell's new slots are accepted", () => {
		for (const slot of ["rail.app", "statusbar.item", "topbar.action", "panel.tab", "files.view"] as const) {
			expect(VIEW_SLOTS).toContain(slot);
			expect(normalizeView({ title: "x", slot, body: [] }).slots).toEqual([slot]);
		}
	});

	test("old names still parse and resolve to the new ones", () => {
		expect(normalizeView({ title: "x", slot: "pane.tab", body: [] }).slots).toEqual(["pane.tab"]);
		expect(resolveSlot("pane.tab")).toBe("panel.tab");
		expect(resolveSlot("everything.view")).toBe("files.view");
		expect(resolveSlot("doc.block")).toBe("doc.block");
		for (const [from, to] of Object.entries(SLOT_ALIASES)) expect(VIEW_SLOTS as readonly string[]).toContain(to), expect(VIEW_SLOTS as readonly string[]).toContain(from);
	});

	test("either name of a renamed slot fits", () => {
		expect(fitsSlot(["pane.tab"], "panel.tab")).toBe(true);
		expect(fitsSlot(["panel.tab"], "pane.tab")).toBe(true);
		expect(fitsSlot(["everything.view"], "files.view")).toBe(true);
		expect(fitsSlot(["doc.block"], "panel.tab")).toBe(false);
		// W18: a mod's item tab, under either name, is drawn by the item page's slot.
		expect(fitsSlot(["item.tab"], "project.tab")).toBe(true);
		expect(fitsSlot(["project.tab"], "item.tab")).toBe(true);
		expect(fitsSlot(["project.overview.card"], "item.overview.card")).toBe(true);
	});

	test("a research example viewer says what it draws", () => {
		const view = normalizeView({ title: "Point cloud", slot: "research.example", for: ["pointcloud", ".las", "*.laz"], body: [] });
		expect(view.slots).toEqual(["research.example"]);
		expect(view.for).toEqual(["pointcloud", ".las", "*.laz"]);
		expect(normalizeView({ title: "x", slot: "doc.block", body: [] }).for).toEqual([]);
		expect(() => normalizeView({ title: "x", slot: "research.example", for: ["not a kind"], body: [] })).toThrow();
	});

	test("the old names are reported for a note", () => {
		expect(deprecatedSlots(["pane.tab", "doc.block", "everything.view"])).toEqual(["pane.tab", "everything.view"]);
		expect(deprecatedSlots(["panel.tab"])).toEqual([]);
	});
});
