import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { html, text, warnings } from "../testing/ssr.ts";
import { docTabAction, tabIndexFor } from "./keys.ts";

const dir = import.meta.dir;

describe("tabIndexFor (tablist keys)", () => {
	test("arrows wrap", () => {
		expect(tabIndexFor({ key: "ArrowRight" }, 2, 3)).toBe(0);
		expect(tabIndexFor({ key: "ArrowLeft" }, 0, 3)).toBe(2);
	});
	test("Home and End go to the ends", () => {
		expect(tabIndexFor({ key: "Home" }, 2, 4)).toBe(0);
		expect(tabIndexFor({ key: "End" }, 0, 4)).toBe(3);
	});
	test("disabled tabs are stepped over", () => {
		const off = (i: number) => i === 1 || i === 3;
		expect(tabIndexFor({ key: "ArrowRight" }, 0, 4, off)).toBe(2);
		expect(tabIndexFor({ key: "End" }, 0, 4, off)).toBe(2);
		expect(tabIndexFor({ key: "Home" }, 2, 4, (i) => i === 0)).toBe(1);
	});
	test("other keys and the cross axis do not move", () => {
		expect(tabIndexFor({ key: "a" }, 0, 3)).toBe(-1);
		expect(tabIndexFor({ key: "ArrowDown" }, 0, 3)).toBe(-1);
		expect(tabIndexFor({ key: "ArrowDown" }, 0, 3, undefined, "vertical")).toBe(1);
		expect(tabIndexFor({ key: "ArrowRight" }, 0, 0)).toBe(-1);
	});
});

describe("docTabAction (DocTabs keys)", () => {
	const ids = ["a", "b", "c"];
	test("Ctrl+Tab and Ctrl+Shift+Tab select the next and previous", () => {
		expect(docTabAction({ key: "Tab", ctrlKey: true }, ids, "c")).toEqual({ kind: "select", id: "a" });
		expect(docTabAction({ key: "Tab", ctrlKey: true, shiftKey: true }, ids, "a")).toEqual({ kind: "select", id: "c" });
	});
	test("Mod+W closes the active tab, Delete the focused one", () => {
		expect(docTabAction({ key: "w", metaKey: true }, ids, "b")).toEqual({ kind: "close", id: "b" });
		expect(docTabAction({ key: "Delete" }, ids, "b", "c")).toEqual({ kind: "close", id: "c" });
		expect(docTabAction({ key: "Delete" }, ids, "b", "c", false)).toBeNull();
	});
	test("Mod+Shift+P pins", () => {
		expect(docTabAction({ key: "P", ctrlKey: true, shiftKey: true }, ids, "a")).toEqual({ kind: "pin", id: "a" });
	});
	test("arrows move focus, not the selection", () => {
		expect(docTabAction({ key: "ArrowRight" }, ids, "a", "b")).toEqual({ kind: "focus", id: "c" });
		expect(docTabAction({ key: "End" }, ids, "a")).toEqual({ kind: "focus", id: "c" });
		expect(docTabAction({ key: "x" }, ids, "a")).toBeNull();
		expect(docTabAction({ key: "Tab" }, ids, "a")).toBeNull();
	});
});

describe("compile", () => {
	for (const file of readdirSync(dir).filter((f) => f.endsWith(".svelte"))) {
		test(`${file} has no warnings`, () => expect(warnings(join(dir, file))).toEqual([]));
	}
});

describe("render", () => {
	test("TabBar is a tablist with one Tab stop on the chosen tab", async () => {
		const { default: TabBar } = await import("./TabBar.svelte");
		const out = html(TabBar, { items: [{ value: "a", label: "Overview" }, { value: "b", label: "Runs", count: 3 }, { value: "c", label: "Off", disabled: true }], value: "b", label: "Sections", class: "extra" });
		expect(out).toMatch(/class="p-tabs extra[ "]/);
		expect(out).toContain('role="tablist"');
		expect(out).toContain('aria-label="Sections"');
		expect(out.match(/role="tab"/g)?.length).toBe(3);
		expect(out).toMatch(/aria-selected="true" tabindex="0"[^>]*>Runs/);
		expect(out.match(/tabindex="0"/g)?.length).toBe(1);
		expect(out).toContain('<span class="p-count">3</span>');
		expect(out).toContain('aria-disabled="true"');
	});

	test("Breadcrumbs: links before, the page last", async () => {
		const { default: Breadcrumbs } = await import("./Breadcrumbs.svelte");
		const out = html(Breadcrumbs, { items: [{ label: "Acme", href: "/acme" }, { label: "Web", href: "/acme/web", hue: 2 }, { label: "Issues" }] });
		expect(out).toContain('<nav aria-label="Location" class="p-crumbs">');
		expect(out).toContain('href="/acme"');
		expect(out).toContain("p-pdot p-hue2");
		expect(out).toMatch(/<span[^>]*aria-current="page">Issues<\/span>/);
		expect(out.match(/<svg/g)?.length).toBe(2);
	});

	test("SidebarGroup labels its nav; SidebarItem marks the current place", async () => {
		const { default: SidebarGroup } = await import("./SidebarGroup.svelte");
		const { default: SidebarItem } = await import("./SidebarItem.svelte");
		expect(html(SidebarGroup, { label: "Projects", children: text("x") })).toContain('<nav aria-label="Projects" class="p-nav">');
		const link = html(SidebarItem, { label: "Inbox", icon: "inbox", count: 4, strong: true, active: true, href: "/inbox" });
		expect(link).toMatch(/<a href="\/inbox" class="p-nav-item"[^>]*aria-current="page"/);
		expect(link).toContain('class="p-nav-count strong"');
		const button = html(SidebarItem, { label: "Web", dot: 3, sub: true });
		expect(button).toMatch(/<button type="button" class="p-nav-item sub[ "]/);
		expect(button).toContain("p-pdot p-hue3");
		expect(button).not.toContain("aria-current");
	});

	test("DocTabs: tabs with pointer-only close buttons, dirty and pinned", async () => {
		const { default: DocTabs } = await import("./DocTabs.svelte");
		const out = html(DocTabs, {
			tabs: [
				{ id: "a", title: "README.md", icon: "file-text", dirty: true },
				{ id: "b", title: "app.ts", pinned: true },
				{ id: "c", title: "Plan", agent: { label: "Cl", bg: "var(--provider-claude)", name: "Claude" } },
			],
			active: "a",
		});
		expect(out).toMatch(/class="p-doctabs[^"]*"><div class="p-doctabs-list[^"]*" role="tablist"/);
		expect(out).toContain('aria-label="README.md, unsaved"');
		expect(out).toContain('class="p-moddot"');
		expect(out).toContain('title="Close README.md"');
		expect(out).toContain('title="Unpin app.ts"');
		expect(out).toContain("--ag-bg: var(--provider-claude)");
		expect(out.match(/tabindex="0"/g)?.length).toBe(1);
		// The close and unpin controls are for the pointer, and not controls inside the tab (nested-interactive).
		expect(out).not.toContain("<button");
		// Three to close and the pin.
		expect(out.match(/<span class="p-ib[^"]*" aria-hidden="true"/g)?.length).toBe(4);
		expect(out).toContain('title="Close app.ts"');
		expect(out).toContain('aria-label="app.ts, pinned"');
	});

	test("StatusBar and StatusItem", async () => {
		const { default: StatusBar } = await import("./StatusBar.svelte");
		const { default: StatusItem } = await import("./StatusItem.svelte");
		expect(html(StatusBar, { children: text("main"), right: text("Ln 4") })).toMatch(/<footer class="p-statusbar">.*<span class="p-right">/);
		expect(html(StatusItem, { icon: "git-branch", label: "main" })).toMatch(/^<span class="p-status-item">/);
		expect(html(StatusItem, { icon: "triangle-alert", label: "2 problems", tone: "warn", onpress: () => {} })).toMatch(/^<button type="button" class="p-status-item warn">/);
	});

	test("TopBar: title or crumbs, actions at the end", async () => {
		const { default: TopBar } = await import("./TopBar.svelte");
		expect(html(TopBar, { title: "Issues", actions: text("Ask") })).toMatch(/class="p-main-head".*<h1 class="p-main-title[^"]*">Issues<\/h1>.*class="p-main-actions/);
		expect(html(TopBar, { crumbs: [{ label: "Acme", href: "/" }, { label: "Issues" }] })).toContain("p-crumbs");
	});

	test("AppRail: named buttons, the current app, counts", async () => {
		const { default: AppRail } = await import("./AppRail.svelte");
		const out = html(AppRail, {
			items: [
				{ id: "inbox", label: "Inbox", icon: "inbox", count: 4 },
				{ id: "board", label: "Board", icon: "square-kanban", href: "/board" },
			],
			footItems: [{ id: "settings", label: "Settings", icon: "settings", dot: true }],
			active: "board",
			home: "/",
		});
		expect(out).toMatch(/<nav class="p-rail[^"]*" aria-label="Apps">/);
		expect(out).toMatch(/<a class="p-rail-btn" href="\/board" aria-label="Board" data-tip="Board" aria-current="page"/);
		expect(out).toContain('<span class="p-count">4</span>');
		expect(out).toContain("p-rail-foot");
		expect(out).toContain('aria-label="Yard home"');
	});
});
