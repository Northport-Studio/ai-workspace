// What the layers of `CanvasState` (canvas-*.svelte.ts) share: its types, constants and small helpers.
import type * as Y from "yjs";
import type { Block, BlockOf } from "@yard/shared/canvas";
import { referencesAsText } from "@yard/shared/doc";
import type { DocProvider } from "@yard/shared/realtime";
import type { TakeFilesPlan } from "#lib/files/take-blocks.ts";
import type { Point, Rect } from "./geometry.ts";
import type { LinkPreviewInfo } from "./host.ts";
import type { TimelineCommit } from "./timeline.ts";

/** "Take into workspace" on a project's own canvas: the blocks go into the workspace once this is confirmed. */
export interface PendingTake {
	/** The blocks that were chosen. */
	ids: string[];
	/** They and, for a group, everything inside it, however deep. */
	memberIds: string[];
	/** The one block's title; empty when several were chosen. */
	title: string;
	/** How many of the chosen blocks are groups. */
	groups: number;
	/** The files they point at: those of blocks made here move into the workspace, those of linked blocks are left alone. */
	files?: TakeFilesPlan;
	/** Selected blocks that are linked from the workspace: not taken, their files are there already. */
	linked?: number;
}

/** Delete on blocks: they go once this is confirmed. */
export interface PendingDelete {
	ids: string[];
	/** The one block's title; empty when several were chosen. */
	title: string;
	/** Blocks inside the chosen groups, however deep: they go too. */
	inside: number;
	/** The monitors the chosen monitor blocks stand for: the dialog asks whether they go too, or only their blocks. */
	monitors: { type: "flow" | "cron" | "insight" | "environment"; id: string; title: string }[];
}

/** The projects menu of the workspace canvas ("Link to project ▾", or a block's `IN N PROJECTS` badge). */
export interface ProjectMenu {
	/** The workspace blocks it links or unlinks. */
	ids: string[];
	/** The button it hangs from. */
	anchor: HTMLElement;
	/** Where it was opened: the action stays lit while it is. */
	from: "block" | "badge";
}


/** What Undo and Redo would take back or do again, named for their tooltips ("Undo move"); null when there is nothing. */
export interface CanvasHistory {
	undo: string | null;
	redo: string | null;
}

/** A saved change (a commit) Undo takes back by putting the canvas back to the commit before it, `to`. */
export interface SavedStep {
	commit: TimelineCommit;
	to: TimelineCommit;
}

export const savedLabel = (commit: TimelineCommit) => `${commit.short}: ${commit.message}`;

/** What `CanvasHost.toast` says when an edit is refused because nothing would save it. */
export const OFFLINE_TEXT = "The computer is offline — changes cannot be saved right now";
/** The same while only the connection lags: the runner is there, the canvas waits for a healthy reply. */
export const LAGGING_TEXT = "The connection is lagging — the canvas is read-only until it recovers";

export interface RemotePerson {
	key: string;
	name: string;
	/** `bg-avatar-N`, for `PresenceCursor`. */
	color: string;
	/** The same colour as a CSS value, for selection outlines. */
	tint: string;
	/** Screen position of their cursor, or null when it is not on the canvas. */
	cursor: Point | null;
	/** Screen rects of the blocks they have selected. */
	outlines: (Rect & { id: string })[];
}

/** How far outside the viewport (canvas px) blocks stay mounted. */
export const CULL_MARGIN = 400;
/** Room along the edges of the view kept for the controls (screen px): the mode switch above, the toolbars below. */
export const CLEAR = { side: 24, top: 64, bottom: 84 };
/** Cursor and selection go out at most this often while the pointer moves; the last position always follows. */
export const PRESENCE_MS = 50;
/** How often an unavailable document is tried again once editing should be possible. */
export const RETRY_MS = 2500;
/** How long the first sync may take before the document is opened again; doubles each time, up to the maximum. */
export const STALL_MS = 3000;
export const STALL_MAX_MS = 20_000;
/** The offline toast is said once per burst of refused edits, not once per key press. */
export const REFUSAL_QUIET_MS = 4000;
/** Below this width the top controls take the whole edge. */
export const NARROW_PX = 640;
/** The view is remembered this long after it last moved. */
export const VIEW_SAVE_MS = 300;
/** A note with nothing in it yet: label, its empty title and empty line, padding. */
export const EMPTY_NOTE_HEIGHT = 92;
/** Room kept for a new link block: its page's preview adds a line for the site and two of description once it has been read. */
export const LINK_PREVIEW_HEIGHT = 128;
/** What a linked item of the workspace opens as in the expanded panel. */
export const LINKED_EXPANDABLE: ReadonlySet<Block["type"]> = new Set(["note", "image", "file", "link"]);
/** Block kinds that can be copied and pasted. Setup cards, chat logs and project frames belong to their place. */
export const COPYABLE = new Set<Block["type"]>(["note", "image", "file", "link", "repo", "code", "context"]);
/** How far pasted blocks land from the ones they were copied from. */
export const PASTE_OFFSET = 24;
export const URL_ONLY = /^https?:\/\/\S+$/i;

export const byCreation = (a: Block, b: Block) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id);

/** `https://` is assumed when no scheme is typed. Returns null for anything that is not a web address. */
export function normalizeUrl(input: string): string | null {
	const text = input.trim();
	if (!text || /\s/.test(text)) return null;
	const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
	try {
		const url = new URL(withScheme);
		if (url.protocol !== "http:" && url.protocol !== "https:") return null;
		if (!url.hostname.includes(".") && url.hostname !== "localhost") return null;
		return url.href;
	} catch {
		return null;
	}
}

/** The address as shown on a link block: without the scheme or a trailing slash. */
export const displayUrl = (url: string): string => url.replace(/^https?:\/\//i, "").replace(/\/$/, "");

/**
 * What a page's preview changes on a link block, or null when it changes nothing (an empty preview, or one the
 * block already shows). A title the person typed stays: only the address standing in for a title is replaced.
 * The values come from a web page by way of the runner, so they are cut to what the block schema takes.
 */
export function previewPatch(block: BlockOf<"link">, preview: LinkPreviewInfo): Partial<BlockOf<"link">> | null {
	const text = (value: string | null, max: number): string | undefined => value?.replace(/\s+/g, " ").trim().slice(0, max) || undefined;
	const title = text(preview.title, 200);
	const description = text(preview.description, 400);
	const site = text(preview.site, 80);
	const image = preview.image && preview.image.length <= 2000 && /^https?:\/\//.test(preview.image) ? preview.image : undefined;
	// What the page's headers say about frames is kept even from a page with nothing else to show; an older runner says nothing.
	const frameable = typeof preview.frameable === "boolean" ? preview.frameable : block.frameable;
	if (!title && !description && !site && !image) return frameable === block.frameable ? null : { frameable };
	const untitled = !block.title.trim() || block.title === displayUrl(block.url);
	const next = { title: untitled && title ? title : block.title, description, image, site, frameable };
	if (next.title === block.title && description === block.description && image === block.image && site === block.site && frameable === block.frameable) return null;
	return next;
}

export const plainLine = (line: string): string =>
	// A reference reads as its label.
	referencesAsText(line)
		.replace(/^\s*(#{1,6}\s+|>\s+|[-*]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, "")
		.replace(/(\*\*|__|~~|`)/g, "")
		// Links, and the images and files a note holds, read as their text.
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.trim();

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || "You";

const OWNERS_KEY = "yard:canvas-owners.v1";

/** This person's "Show who made what" choice on this browser; null when they never chose (or storage is unavailable). */
export function loadOwnersChoice(userId: string): boolean | null {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(OWNERS_KEY) ?? "{}")?.[userId];
		return typeof saved === "boolean" ? saved : null;
	} catch {
		return null;
	}
}

export function saveOwnersChoice(userId: string, on: boolean): void {
	try {
		const all: unknown = JSON.parse(localStorage.getItem(OWNERS_KEY) ?? "{}");
		localStorage.setItem(OWNERS_KEY, JSON.stringify({ ...(all && typeof all === "object" ? all : {}), [userId]: on }));
	} catch {
		// Not remembered; the choice still holds for this page.
	}
}

/** Short type label of an uploaded file: its extension, or the end of its media type. */
export function fileKind(name: string, mime?: string): string {
	const extension = name.includes(".") ? name.split(".").pop() : "";
	return (extension || mime?.split("/").pop() || "file").toUpperCase().slice(0, 8);
}

/** A document and what must be undone when it goes. */
export interface Opened {
	doc: Y.Doc;
	provider: DocProvider | null;
	docId: string;
	snapshot: boolean;
	/** The live document arrived at least once: it holds the canvas, and maybe edits the server has not taken yet. */
	synced: boolean;
	stop: (() => void)[];
}
