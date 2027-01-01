/**
 * The web menu bar (plan F41, shell spec §2): Yard, File, Edit, View, Go, Item, Agent, Run, Window and Help, read
 * from the command registry,
 * so a menu row and its key are the command the palette and the `?` sheet run. Only what can run now is listed: a
 * command nobody provides is left out, and a menu with nothing in it is not drawn.
 */
import type { MenuBarMenu } from "@yard/shared/ui";
import type { MenuName } from "#lib/commands/defaults.ts";
import type { Command } from "#lib/commands/registry.svelte.ts";

export const MENU_ORDER: MenuName[] = ["Yard", "File", "Edit", "View", "Go", "Item", "Agent", "Run", "Window", "Help"];

/** The bar's menus, given the runnable commands and how a key is written on this machine. */
export function menusFrom(runnable: readonly Command[], keysOf: (id: string) => string | undefined): MenuBarMenu[] {
	return MENU_ORDER.map((label) => ({
		label,
		items: runnable.filter((c) => c.menu === label).map((c) => ({ id: c.id, label: c.title, icon: c.icon, shortcut: keysOf(c.id) })),
	})).filter((m) => m.items.length > 0);
}
