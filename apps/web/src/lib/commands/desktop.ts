/**
 * The desktop app's menu in the web app (O52): an item of its native menu (`@yard/shared/commands`) that the web has
 * arrives in an open Yard window as `window.dispatchEvent(new CustomEvent("yard-command", { detail: { id } }))`, and
 * runs the registry's command of that id. Only ids the menu lists are taken, and none of the desktop app's own
 * (`yard.`, `run.`, `window.web`): a page cannot be made to run an arbitrary command by a stray event.
 */
import { menuItemIds } from "@yard/shared/commands";

const MENU_IDS: ReadonlySet<string> = new Set(menuItemIds());

/** The registry command a `yard-command` event names, or null when it names nothing the web runs. */
export function desktopCommandOf(event: Event): string | null {
	const id = (event as CustomEvent<{ id?: unknown } | null>).detail?.id;
	if (typeof id !== "string" || !MENU_IDS.has(id)) return null;
	if (id.startsWith("yard.") || id.startsWith("run.") || id === "window.web") return null;
	return id;
}
