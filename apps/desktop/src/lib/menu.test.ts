import { describe, expect, test } from "bun:test";
import { DESKTOP_MENU, MENU_GROUPS, menuItemIds } from "@yard/shared/commands";
import type { DesktopState } from "@yard/shared/desktop";
import { goPath, menuAction, menuContext, webBase } from "./menu.ts";

const ctx = { web: "https://useyard.app", org: "northport" };

describe("the menu bar", () => {
	test("has the eight groups, in order", () => {
		expect(DESKTOP_MENU.map((g) => g.name)).toEqual(MENU_GROUPS);
		expect(MENU_GROUPS).toEqual(["Yard", "File", "Edit", "View", "Item", "Agent", "Window", "Help"]);
	});

	test("ids are unique, and every one maps to an action", () => {
		const ids = menuItemIds();
		expect(new Set(ids).size).toBe(ids.length);
		for (const id of ids) expect(menuAction(id, ctx)).not.toBeNull();
	});

	test("Help holds Send feedback, Shortcuts, Docs and What's new", () => {
		const help = DESKTOP_MENU.find((g) => g.name === "Help")!;
		expect(help.entries.flatMap((e) => (e.type === "item" ? [e.id] : []))).toEqual(["help.feedback", "shortcuts", "help.docs", "help.whatsNew"]);
	});

	test("keys: ⌘, settings, ⌘R run last, ⌘Q quit", () => {
		const accel = Object.fromEntries(DESKTOP_MENU.flatMap((g) => g.entries.flatMap((e) => (e.type === "item" && e.accel ? [[e.id, e.accel]] : []))));
		expect(accel["yard.settings"]).toBe("CmdOrCtrl+,");
		expect(accel["run.last"]).toBe("CmdOrCtrl+R");
		expect(accel["yard.quit"]).toBe("CmdOrCtrl+Q");
		// No two items share an accelerator.
		const keys = Object.values(accel);
		expect(new Set(keys).size).toBe(keys.length);
	});
});

describe("menuAction", () => {
	test("the window's own items", () => {
		expect(menuAction("yard.settings", ctx)).toEqual({ kind: "page", page: "settings" });
		expect(menuAction("run.last", ctx)).toEqual({ kind: "run-last" });
		expect(menuAction("run.page", ctx)).toEqual({ kind: "page", page: "run" });
		expect(menuAction("yard.quit", ctx)).toEqual({ kind: "quit" });
		expect(menuAction("yard.updates", ctx)).toEqual({ kind: "updates" });
	});

	test("Go items open the web app at their place", () => {
		expect(menuAction("go.inbox", ctx)).toEqual({ kind: "web", url: "https://useyard.app/northport/inbox" });
		expect(menuAction("go.items", ctx)).toEqual({ kind: "web", url: "https://useyard.app/northport/all/items" });
		expect(menuAction("help.docs", ctx)).toEqual({ kind: "web", url: "https://useyard.app/docs" });
		expect(menuAction("help.whatsNew", ctx)).toEqual({ kind: "web", url: "https://useyard.app/#whats-new" });
		expect(menuAction("window.web", ctx)).toEqual({ kind: "web", url: "https://useyard.app/northport", window: true });
	});

	test("web commands keep their registry id, with the org home as the browser fallback", () => {
		expect(menuAction("palette.search", ctx)).toEqual({ kind: "command", id: "palette.search", fallback: "https://useyard.app/northport" });
		expect(menuAction("ask", { ...ctx, org: null })).toEqual({ kind: "command", id: "ask", fallback: "https://useyard.app/app" });
	});

	test("an id the menu does not carry does nothing", () => {
		expect(menuAction("rm -rf", ctx)).toBeNull();
	});

	test("goPath", () => {
		expect(goPath("go.home", "a")).toBe("/a");
		expect(goPath("go.settings", "a")).toBe("/a/settings");
		expect(goPath("go.chat", null)).toBe("/app");
		expect(goPath("palette.search", "a")).toBeNull();
	});
});

describe("menuContext", () => {
	test("the server's web address, else the hosted one", () => {
		expect(webBase(null)).toBe("https://useyard.app");
		const s = { server: { webUrl: "https://yard.example.com/" }, account: { apiUrl: "https://api.example.com", orgs: [{ id: "1", slug: "acme", name: "Acme" }] } } as unknown as DesktopState;
		expect(menuContext(s)).toEqual({ web: "https://yard.example.com", org: "acme" });
	});
});
