import type { Component } from "svelte";
import type { ComponentDef, FrameKvScope, Scope, ViewAction } from "../../src/view/index.ts";

/** One of Yard's own modules (`module: { src: "yard:plan" }`): how to load it, and what it is drawn with. */
export interface ViewModuleRef {
	/** A dynamic import: the module's code loads when it is first drawn. The same promise each time it is asked. */
	load: () => Promise<Component<any>>;
	props: Record<string, unknown>;
}

/** A mod's key–value cache, as the person: what a frame reads and writes with `yard.kv`. */
export interface ViewKv {
	get: (key: string, scope: FrameKvScope) => Promise<unknown>;
	set: (key: string, value: unknown, scope: FrameKvScope) => Promise<void>;
}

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
	/** One of Yard's own modules by name (`yard:plan`), with the arguments the view gave it; null when the app has none. */
	module?: (src: string, args: Record<string, unknown>) => ViewModuleRef | null;
	/** The view's mod's key–value cache, for its frames (`yard.kv`). Without it a frame's `kv` calls fail. */
	kv?: ViewKv;
	/** Hosted pages and other entities in a frame (`embed`), drawn by the app. */
	theme?: "light" | "dark";
	/** Actions that are running, by action id: their buttons show a spinner. */
	busy?: ReadonlySet<string>;
}

export type { Scope };
