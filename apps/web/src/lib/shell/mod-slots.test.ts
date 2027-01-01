// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { NavRow } from "#lib/workspace/mod-nav.ts";
import { chromeEntries, ModSlots, viewEntries, viewOfTab } from "./mod-slots.svelte.ts";

/* F47: registering mods' entries in the shell's slots, and taking them back. */

const row = (over: Partial<NavRow>): NavRow => ({ key: "notes/list", mod: "notes", id: "list", label: "Notes", icon: "file-text", href: "/o/w/x/notes", where: "more", defaultWhere: "more", group: 0, order: 100, phone: false, keywords: [], current: false, ...over });

describe("mod slots", () => {
	test("nav rows: top on the rail, the rest a section per mod, phone rows in More too", () => {
		const slots = new ModSlots();
		slots.setRows("p1", [row({ key: "notes/list", where: "top", phone: true }), row({ key: "notes/tags", label: "Tags" }), row({ key: "jira/board", mod: "jira", label: "Board", phone: true })]);
		expect(slots.railApps.map((a) => a.key)).toEqual(["notes/list"]);
		expect(slots.sections.map((s) => [s.mod, s.rows.map((r) => r.key)])).toEqual([
			["notes", ["notes/tags"]],
			["jira", ["jira/board"]],
		]);
		expect(slots.phoneRows.map((r) => r.key)).toEqual(["notes/list", "jira/board"]);
	});

	test("sections are headed by the mod's name; a folded mod adds nothing anywhere", () => {
		const slots = new ModSlots();
		const rows = [row({ key: "health-checks/monitors", mod: "health-checks", label: "Monitors" }), row({ key: "calendar/cal", mod: "calendar", label: "Calendar" }), row({ key: "plan/board", mod: "plan", label: "Plan", where: "top", phone: true }), row({ key: "tickets/list", mod: "tickets", label: "Tickets" })];
		slots.setRows("p1", rows, [
			{ id: "calendar", name: "Calendar" },
			{ id: "plan", name: "Plan", foldedInto: "items" },
			{ id: "tickets", name: "Tickets", foldedInto: "items" },
		]);
		expect(slots.sections.map((s) => [s.mod, s.label])).toEqual([
			["health-checks", "Health checks"],
			["calendar", "Calendar"],
		]);
		expect(slots.railApps).toEqual([]);
		expect(slots.phoneRows).toEqual([]);
	});

	test("set replaces what a source gave before, and the take-back removes it", () => {
		const slots = new ModSlots();
		slots.set("a", { rail: [{ key: "x", mod: "m", label: "X", icon: "puzzle", href: "/x" }] });
		const off = slots.set("a", { "topbar.action": [{ key: "t", mod: "m", label: "T", icon: "puzzle", view: "m/t" }] });
		expect(slots.railApps).toEqual([]);
		expect(slots.entries("topbar.action").map((e) => e.key)).toEqual(["t"]);
		off();
		expect(slots.entries("topbar.action")).toEqual([]);
	});

	test("add puts entries in one slot beside the others; sources keep their own", () => {
		const slots = new ModSlots();
		slots.set("a", { "statusbar.item": [{ key: "s1", mod: "m1", label: "S1", icon: "puzzle" }] });
		const off = slots.add("b", "statusbar.item", [{ key: "s2", mod: "m2", label: "S2", icon: "puzzle" }]);
		slots.add("b", "panel.tab", [{ key: "p", mod: "m2", label: "P", icon: "puzzle", view: "m2/p" }]);
		expect(slots.entries("statusbar.item").map((e) => e.key)).toEqual(["s1", "s2"]);
		expect(slots.modsIn("statusbar.item")).toEqual(["m1", "m2"]);
		off();
		expect(slots.entries("statusbar.item").map((e) => e.key)).toEqual(["s1"]);
		expect(slots.entries("panel.tab").map((e) => e.key)).toEqual(["p"]);
	});

	/* O34: mods' views in the top bar, the status bar and the right panel. */
	const view = (key: string, slots: string[], mod = key.split("/")[0]!) => ({ key, mod, view: { title: key.toUpperCase(), slots } });

	test("views fill the chrome slots they name by their new names; pane.tab pages, core and folded mods do not", () => {
		const given = viewEntries(
			[view("notes/side", ["panel.tab"]), view("notes/count", ["statusbar.item", "home.card"]), view("jira/go", ["topbar.action", "panel.tab"]), view("plan/page", ["pane.tab"]), view("core/x", ["panel.tab"]), view("tickets/t", ["panel.tab"])],
			[{ id: "tickets", foldedInto: "items" }],
		);
		expect(given["panel.tab"]!.map((e) => e.key)).toEqual(["notes/side", "jira/go"]);
		expect(given["statusbar.item"]!.map((e) => [e.key, e.label, e.view])).toEqual([["notes/count", "NOTES/COUNT", "notes/count"]]);
		expect(given["topbar.action"]!.map((e) => e.key)).toEqual(["jira/go"]);
	});

	test("chrome entries: a view opens its panel tab, a link goes to its href; each view gets one tab", () => {
		const slots = new ModSlots();
		slots.setViews("p", [view("jira/go", ["topbar.action", "panel.tab"]), view("notes/count", ["statusbar.item"])]);
		slots.add("links", "topbar.action", [{ key: "docs", mod: "help", label: "Docs", icon: "book-open", href: "/help" }]);
		const shown: string[] = [];
		const went: string[] = [];
		const out = chromeEntries(slots, { show: (t) => shown.push(t), go: (h) => went.push(h) });
		expect(out.tabs.map((t) => [t.key, t.view])).toEqual([
			["mod:jira/go", "jira/go"],
			["mod:notes/count", "notes/count"],
		]);
		expect(out.actions.map((a) => a.label)).toEqual(["JIRA/GO", "Docs"]);
		for (const a of [...out.actions, ...out.items]) a.onpress();
		expect(shown).toEqual(["mod:jira/go", "mod:notes/count"]);
		expect(went).toEqual(["/help"]);
		expect(viewOfTab("slot:mod:jira/go")).toBe("jira/go");
		expect(viewOfTab("slot:other")).toBeNull();
		expect(viewOfTab("ask")).toBeNull();
	});
});
