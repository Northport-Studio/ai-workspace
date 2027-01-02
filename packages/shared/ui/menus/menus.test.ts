import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { isTypeahead, menuMove, opensContextMenu, typeahead } from "../controls/menu-keys.ts";
import { isTopmost, registerDialog } from "../dialog-stack.ts";
import { platformKeys } from "../keys.ts";
import { html, text, warnings } from "../testing/ssr.ts";

const ui = join(import.meta.dir, "..");

describe("menu keys", () => {
	test("arrows wrap, Home and End jump", () => {
		expect(menuMove("ArrowDown", -1, 3)).toBe(0);
		expect(menuMove("ArrowDown", 2, 3)).toBe(0);
		expect(menuMove("ArrowUp", 0, 3)).toBe(2);
		expect(menuMove("ArrowUp", -1, 3)).toBe(2);
		expect(menuMove("Home", 2, 3)).toBe(0);
		expect(menuMove("End", 0, 3)).toBe(2);
		expect(menuMove("Enter", 0, 3)).toBe(-1);
		expect(menuMove("ArrowDown", -1, 0)).toBe(-1);
	});

	test("type to jump: next match after the focus, wrapping, a repeated letter cycles", () => {
		const labels = ["Rename", "Duplicate", "Delete", "Archive"];
		expect(typeahead(labels, -1, "d")).toBe(1);
		expect(typeahead(labels, 1, "d")).toBe(2);
		expect(typeahead(labels, 2, "d")).toBe(1);
		expect(typeahead(labels, 1, "dd")).toBe(2);
		expect(typeahead(labels, 1, "de")).toBe(2);
		expect(typeahead(labels, 0, "DU")).toBe(1);
		expect(typeahead(labels, 0, "z")).toBe(-1);
	});

	test("which keys type and which open a context menu", () => {
		expect(isTypeahead({ key: "a", ctrlKey: false, metaKey: false, altKey: false })).toBe(true);
		expect(isTypeahead({ key: "a", ctrlKey: false, metaKey: true, altKey: false })).toBe(false);
		expect(isTypeahead({ key: "ArrowDown", ctrlKey: false, metaKey: false, altKey: false })).toBe(false);
		expect(isTypeahead({ key: " ", ctrlKey: false, metaKey: false, altKey: false })).toBe(false);
		expect(opensContextMenu({ key: "F10", shiftKey: true })).toBe(true);
		expect(opensContextMenu({ key: "F10", shiftKey: false })).toBe(false);
		expect(opensContextMenu({ key: "ContextMenu", shiftKey: false })).toBe(true);
	});
});

describe("layer stack", () => {
	test("Escape belongs to the topmost layer: a menu over a popover over a dialog", () => {
		const dialog = registerDialog();
		const popover = registerDialog();
		const menu = registerDialog();
		expect(isTopmost(menu.id)).toBe(true);
		expect(isTopmost(popover.id)).toBe(false);
		menu.release();
		expect(isTopmost(popover.id)).toBe(true);
		popover.release();
		expect(isTopmost(dialog.id)).toBe(true);
		dialog.release();
	});
});

describe("markup", () => {
	test("MenuItem is a Pane menu row with its role, check slot and shortcut", async () => {
		const { default: MenuItem } = await import("../controls/MenuItem.svelte");
		const plain = html(MenuItem, { onselect: () => {}, children: text("Rename") });
		expect(plain).toContain('role="menuitem"');
		expect(plain).toMatch(/class="p-mi /);
		expect(plain).not.toContain("p-mcheck");
		const radio = html(MenuItem, { onselect: () => {}, checked: true, children: text("Newest") });
		expect(radio).toContain('role="menuitemradio"');
		expect(radio).toContain('aria-checked="true"');
		expect(radio).toContain("p-mcheck");
		const check = html(MenuItem, { onselect: () => {}, checked: false, toggle: true, shortcut: "⌘D", children: text("Wrap") });
		expect(check).toContain('role="menuitemcheckbox"');
		expect(check).toContain('aria-checked="false"');
		expect(check).toContain(`<span class="p-shortcut">${platformKeys("⌘D")}</span>`);
		const danger = html(MenuItem, { onselect: () => {}, tone: "danger", disabled: true, children: text("Delete") });
		expect(danger).toMatch(/class="p-mi [^"]*danger/);
		expect(danger).toContain('aria-disabled="true"');
	});

	test("MenuDivider is a separator", async () => {
		const { default: MenuDivider } = await import("../controls/MenuDivider.svelte");
		expect(html(MenuDivider)).toBe('<div role="separator" class="p-msep"></div>');
	});

	test("an inline Menu is a static Pane menu", async () => {
		const { default: Menu } = await import("../controls/Menu.svelte");
		const out = html(Menu, { anchor: null, inline: true, label: "Project", onclose: () => {}, children: text("x") });
		expect(out).toContain('role="menu"');
		expect(out).toContain('aria-label="Project"');
		expect(out).toMatch(/class="p-menu static/);
	});

	test("a floating Menu is open and a Popover names its side", async () => {
		const { default: Menu } = await import("../controls/Menu.svelte");
		expect(html(Menu, { anchor: null, onclose: () => {}, children: text("x") })).toMatch(/class="p-menu is-open/);
		const { default: Popover } = await import("../controls/Popover.svelte");
		const out = html(Popover, { anchor: null, label: "Save", title: "Save version", onclose: () => {}, children: text("x") });
		expect(out).toContain('role="dialog"');
		expect(out).toContain('data-side="top"');
		expect(out).toContain("p-popover is-open");
		expect(out).toContain("p-popover-head");
		expect(out).toContain('aria-label="Close"');
	});

	test("ContextMenu draws its target and no menu until opened", async () => {
		const { default: ContextMenu } = await import("./ContextMenu.svelte");
		const out = html(ContextMenu, { items: [{ id: "open", label: "Open" }], onselect: () => {}, children: text("Row") });
		expect(out).toContain("<span>Row</span>");
		expect(out).not.toContain('role="menu"');
		expect(out).not.toContain("is-context");
	});

	test("a trigger says what it opens and whether it is open", async () => {
		const { default: Button } = await import("../Button.svelte");
		const closed = html(Button, { haspopup: "menu", expanded: false, children: text("More") });
		expect(closed).toContain('aria-haspopup="menu"');
		expect(closed).toContain('aria-expanded="false"');
		expect(html(Button, { haspopup: "menu", expanded: true, children: text("More") })).toContain('aria-expanded="true"');
	});

	test("compile without warnings", () => {
		for (const file of ["controls/Menu.svelte", "controls/MenuItem.svelte", "controls/MenuDivider.svelte", "controls/Popover.svelte", "menus/ContextMenu.svelte"]) {
			expect(warnings(join(ui, file))).toEqual([]);
		}
	});
});
