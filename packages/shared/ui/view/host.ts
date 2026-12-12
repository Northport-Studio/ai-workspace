import type { Component } from "svelte";
import type { ComponentDef, FrameCompose, FrameComposed, FrameDrop, FrameKvScope, FrameMe, FramePick, FrameProject, FrameQuery, FrameRect, FrameReply, FrameStart, Scope, ViewAction } from "../../src/view/index.ts";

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

/** Where a frame's doc editor goes (`yard.doc`), in the app's viewport, and the frame's box it is clipped to. */
export interface FrameDocAt {
	rect: FrameRect;
	clip: FrameRect;
}

/** What the app draws over a frame's element (a doc editor, a reply box): moved as the element moves, gone on `close`. */
export interface FrameOverlay {
	/** Where the element is now; null hides it (the element is out of the page). */
	place: (at: FrameDocAt | null) => void;
	close: () => void;
}

/** A doc editor drawn over a frame's element. */
export interface FrameDocPlaced extends FrameOverlay {
	docId: string;
}

/**
 * The frame SDK as the host answers it (`window.yard` in a frame): every call is checked against the view's mod's
 * `needs` by the host, and again by the API. A promise that rejects tells the frame why.
 */
export interface FrameApi {
	/** Runs an action as the person and resolves with its result, or `{ needs_approval: true }` when it waits for a person. */
	call: (action: string, args: Record<string, unknown>) => Promise<unknown>;
	/** Entities of a kind: the mod's own, or one it lists as `read: <kind>`. */
	query: (kind: string, opts: FrameQuery) => Promise<unknown[]>;
	/** Changes to a kind as they happen; returns the function that stops listening. */
	watch: (kind: string, onchange: (change: unknown) => void) => () => void;
	/** Opens a page of the app (`/c/x`). */
	open: (href: string) => void;
	/**
	 * Opens the app's sidebar to write in (`yard.compose`). On submit it awaits `submit(values)`: null closes it, a
	 * message is shown there. Resolves with the values once it closed after a submit, or null when it was cancelled or
	 * `signal` aborted (the frame went away). Without it, a frame's compose is refused.
	 */
	compose?: (spec: FrameCompose, submit: (values: FrameComposed) => Promise<string | null>, signal: AbortSignal) => Promise<FrameComposed | null>;
	/** Where a project stands: progress, report, attachments, screenshots (`yard.project`). Only with `read: project`. */
	project?: (id: string) => Promise<FrameProject>;
	/** One of a project's pictures as a `data:` URL (`yard.image`); a frame cannot load the app's files itself. */
	image?: (project: string, path: string) => Promise<string>;
	/** The start box on the frame's draft (`yard.start`): the project made, or null when it was closed unsent. */
	start?: (draft: FrameStart) => Promise<{ id: string; slug: string } | null>;
	/** The app's context picker (`yard.pick`): what was picked (entity key, kind, name), none when it was closed. */
	pick?: (opts: FramePick) => Promise<{ ref: string; kind: string; label: string }[]>;
	/** What was dropped on the frame from the app (`yard.dropped`), as `pick` answers it. */
	dropped?: (drop: FrameDrop) => Promise<{ ref: string; kind: string; label: string }[]>;
	/** Uploads a file dropped in the frame (`yard.attachFile`): its entity key, `file:<path>`. */
	attachFile?: (file: Blob, name: string) => Promise<string>;
	/**
	 * The task's description doc in the Docs editor, drawn by the app at `at` (`yard.doc`); made and linked first when
	 * the task has none. `onheight` hears the editor's height, for the frame's element.
	 */
	doc?: (task: string, at: FrameDocAt, onheight: (height: number) => void) => Promise<FrameDocPlaced>;
	/** The app's reply box to the project's agent, drawn at `at` (`yard.reply`); `onheight` hears its height. */
	reply?: (project: string, opts: FrameReply, at: FrameDocAt, onheight: (height: number) => void) => Promise<FrameOverlay>;
	/** Who looks at it. */
	me: FrameMe | null;
	/** The app's design tokens as they are now (`FRAME_TOKENS`), for the frame's CSS. */
	tokens: () => Record<string, string>;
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
	/** A row dragged out of a list (onto a ticket, a chat): puts it on the drag. Without it, rows do not drag. */
	ondragrow?: (row: unknown, data: DataTransfer | null) => void;
	/** Ids of selected rows, by the data name they come from. */
	selection?: Record<string, string[]>;
	onselect?: (source: string, ids: string[]) => void;
	/** An input, filter or toggle changed a bound value (`prefs.status`). */
	onbind?: (name: string, value: unknown) => void;
	/** Markdown as safe HTML (the app's own renderer, which sanitizes). Without one, markdown shows as text. */
	markdown?: (text: string) => string;
	/** The URL a custom element's script loads from (`frame`), or null when the mod has no such file. */
	frameScript?: (src: string) => { url: string; origin: string | null } | null;
	/** A mod frame file (`frame: { src }`) inlined into HTML from the mod's files (`inlineFrameFile`), or null. Wins over `frameScript`. */
	frameHtml?: (src: string) => string | null;
	/** The frame SDK: results, queries, watches, open, me and tokens. Without it a frame only sends actions. */
	frameApi?: FrameApi;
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
