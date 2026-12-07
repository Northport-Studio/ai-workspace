import type { ComponentDef, Scope, ViewAction } from "../../src/view/index.ts";

/**
 * What a rendered view hands back to whoever hosts it (the web app's view system). The renderer draws and calls
 * these; it never fetches, stores or runs an action itself.
 */
export interface ViewHost {
	/** A button, a menu item, a row action or a form: the action and its arguments, already bound. */
	onaction: (action: ViewAction, args: Record<string, unknown>) => void;
	/** A row or an entity link clicked: open it (a pane, its page). */
	onopen?: (row: unknown) => void;
	/** Ids of selected rows, by the data name they come from. */
	selection?: Record<string, string[]>;
	onselect?: (source: string, ids: string[]) => void;
	/** An input, filter or toggle changed a bound value (`prefs.status`). */
	onbind?: (name: string, value: unknown) => void;
	/** Markdown as safe HTML (the app's own renderer, which sanitizes). Without one, markdown shows as text. */
	markdown?: (text: string) => string;
	/** The URL a custom element's script loads from (`frame`), or null when the mod has no such file. */
	frameScript?: (src: string) => { url: string; origin: string | null } | null;
	/** The hosts a frame may reach: the `network:` needs of the view's mod. None: no network at all. */
	frameNetwork?: readonly string[];
	/** A view component by name (`name` the view's own mod's, `mod/name` another's), or null when there is none. */
	component?: (name: string) => ComponentDef | null;
	/** Hosted pages and other entities in a frame (`embed`), drawn by the app. */
	theme?: "light" | "dark";
	/** Actions that are running, by action id: their buttons show a spinner. */
	busy?: ReadonlySet<string>;
}

export type { Scope };
