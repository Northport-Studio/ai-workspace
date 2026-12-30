/**
 * The tickets mod's actions as ⌘K commands (W24), now that it folds into Items: Add an item (the list's quick add),
 * Items from notes (Ask, with the notes to read) and Find an agent or rule (the project's Agents settings). The org
 * layout registers them while a project is open. Pure: the layout hands in where to go and how to ask.
 */
import type { Command } from "./registry.svelte.ts";

export interface ItemActionDeps {
	/** The open project's Items list; null with no project. */
	itemsHref: () => string | null;
	/** The open project's settings, at a section. */
	settingsHref: (section: string) => string | null;
	goto: (href: string) => void;
	/** Opens Ask with this draft. */
	ask: (draft: string) => void;
}

/** The query key the Items list opens its quick add for. */
export const NEW_PARAM = "new";
export const NOTES_DRAFT = "Make an item for each thing to do in these notes, and hand them to the agent I name:\n\n";

export function itemActionCommands(deps: ItemActionDeps): Command[] {
	if (!deps.itemsHref()) return [];
	const go = (href: string | null): void => {
		if (href) deps.goto(href);
	};
	return [
		{ id: "item.add", title: "Add an item…", group: "Items", icon: "plus", keywords: "new task ticket issue create", run: () => go(`${deps.itemsHref()}?${NEW_PARAM}=1`) },
		{ id: "item.from-notes", title: "Items from notes…", group: "Items", icon: "notebook-pen", keywords: "meeting notes list tickets tasks", run: () => deps.ask(NOTES_DRAFT) },
		{ id: "item.find-agent", title: "Find an agent or rule…", group: "Items", icon: "bot", keywords: "agent crew rule hand assign", run: () => go(deps.settingsHref("agents")) },
	];
}
