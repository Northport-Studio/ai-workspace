import { goto } from "$app/navigation";
import { untrack } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import * as Y from "yjs";
import { newId } from "@yard/shared";
import {
	addBlock,
	ancestorsOf,
	archivedIds,
	Block,
	blocksMap,
	blockTitle,
	titleOfBlock,
	deleteBlocks,
	edgesFor,
	edgesMap,
	emptySpot,
	freeSpot,
	placeNew,
	readEdges,
	readSettings,
	settingsMap,
	treeNodes,
	type CanvasLayout,
	type Edge,
	type TreeNode,
	getBlock,
	contextual,
	isGroupable,
	isMonitorBlock,
	isOnCanvas,
	isThinEdge,
	moveBlocks,
	noteFragmentName,
	organize,
	ORGANIZE_DISTANCE,
	parseDocId,
	readBlocks,
	recordTakeBack,
	updateBlock,
	AUTO_HEIGHT_CAPPED,
	DEFAULT_HEIGHT,
	MAX_AUTO_HEIGHT,
	DEFAULT_WIDTH,
	NEW_HEIGHT,
	isWebView,
	MIN_SIZE,
	WEB_VIEW_SIZE,
	type BlockOf,
	type CanvasSnapshot,
	type NewBlock,
	type OrganizeItem,
	type OrganizeMode,
	type OrganizePlan,
} from "@yard/shared/canvas";
import { applyMarkdownToFragment, applyNodeToFragment, docLines, docText, emptyNoteNode, fragmentToMarkdown, fragmentToNode, isEmptyNote, referencesAsText, titleFromMarkdown } from "@yard/shared/doc";
import { DocProvider, type DocSyncState } from "@yard/shared/realtime";
import { avatarColor, canvasBlockOf, linkEdgePath, sourceEdgePath, type DragItem, type NotePreviewLine, type BlockAction, type CanvasEdge, type CanvasMode, type ResizeGrip, type WorkRef } from "@yard/shared/ui";
import { rangeText } from "#lib/code/roots.ts";
import { API_URL } from "#lib/env.ts";
import { CommentsState } from "#lib/comments/comments.svelte.ts";
import { FRAME_NOTICE, frameTarget } from "./frame.ts";
import { boundsOf, FRAME_PAD, frameAt, frameFixes, framesAround, growToHold, layoutFrames, type Box, type FrameLayout } from "./frames.ts";
import { personColor } from "#lib/editor/caret.ts";
import { saveFile } from "#lib/files/download.ts";
import { planTakeFiles, type TakeFilesPlan } from "#lib/files/take-blocks.ts";
import { clampZoom, ESTIMATED_HEIGHT, intersects, nearestRect, toCanvas, toScreen, zoomAbout, ZOOM_STEPS, type Point, type Rect, type Viewport } from "./geometry.ts";
import { authorsOf, blockAuthor, needsMembers, type Member } from "./ownership.ts";
import { remoteDragTargets } from "./remote-drag.ts";
import { Smoother } from "./smooth.svelte.ts";
import type { CanvasHost, CanvasPerson, CanvasProject, CanvasSheet, LinkPreviewInfo, MountOptions, MountedRepoInfo, RepoOption } from "./host.ts";
import { projectBadge, truncate } from "./project-badge.ts";
import { MirrorSources, type MirrorView } from "./mirrors.svelte.ts";
import { MonitorBlocks } from "./monitor-blocks.svelte.ts";
import { SpecBlocks } from "./spec-blocks.svelte.ts";
import { BlockChats } from "./block-chats.svelte.ts";
import { StatBlocks } from "./stat-blocks.svelte.ts";
import { PrototypeBlocks } from "./prototype-blocks.svelte.ts";
import type { NoteDropHook } from "./note-dnd.ts";
import { nextUndo, type TimelineCommit } from "./timeline.ts";
import { loadViewport, saveViewport } from "./viewport-memory.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import { baselineHint } from "#lib/code/baseline-line.ts";
import { menuOrder, repoMenuActions } from "./repo-block-menu.ts";
import { testBaselines } from "#lib/code/test-baselines.svelte.ts";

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

/** "Organize…" is open: how it would lay the canvas out, before it is applied. */
export interface PendingOrganize {
	mode: OrganizeMode;
	/** By proximity: how far apart (canvas px) blocks may be and still be one island. */
	distance: number;
}

/** What Undo and Redo would take back or do again, named for their tooltips ("Undo move"); null when there is nothing. */
export interface CanvasHistory {
	undo: string | null;
	redo: string | null;
}

/** A saved change (a commit) Undo takes back by putting the canvas back to the commit before it, `to`. */
interface SavedStep {
	commit: TimelineCommit;
	to: TimelineCommit;
}

const savedLabel = (commit: TimelineCommit) => `${commit.short}: ${commit.message}`;

/** What `CanvasHost.toast` says when an edit is refused because nothing would save it. */
export const OFFLINE_TEXT = "The runner is offline — changes cannot be saved right now";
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
const CULL_MARGIN = 400;
/** Room along the edges of the view kept for the controls (screen px): the mode switch above, the toolbars below. */
const CLEAR = { side: 24, top: 64, bottom: 84 };
/** Cursor and selection go out at most this often while the pointer moves; the last position always follows. */
const PRESENCE_MS = 50;
/** How often an unavailable document is tried again once editing should be possible. */
const RETRY_MS = 2500;
/** How long the first sync may take before the document is opened again; doubles each time, up to the maximum. */
const STALL_MS = 3000;
const STALL_MAX_MS = 20_000;
/** The offline toast is said once per burst of refused edits, not once per key press. */
const REFUSAL_QUIET_MS = 4000;
/** Below this width the top controls take the whole edge. */
const NARROW_PX = 640;
/** The view is remembered this long after it last moved. */
const VIEW_SAVE_MS = 300;
/** A note with nothing in it yet: label, its empty title and empty line, padding. */
const EMPTY_NOTE_HEIGHT = 92;
/** Room kept for a new link block: its page's preview adds a line for the site and two of description once it has been read. */
const LINK_PREVIEW_HEIGHT = 128;
/** What a linked item of the workspace opens as in the expanded panel. */
const LINKED_EXPANDABLE: ReadonlySet<Block["type"]> = new Set(["note", "image", "file", "link"]);
/** Block kinds that can be copied and pasted. Setup cards, chat logs and project frames belong to their place. */
const COPYABLE = new Set<Block["type"]>(["note", "image", "file", "link", "repo", "code", "context"]);
/** How far pasted blocks land from the ones they were copied from. */
const PASTE_OFFSET = 24;
const URL_ONLY = /^https?:\/\/\S+$/i;

const byCreation = (a: Block, b: Block) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id);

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

export function formatBytes(bytes: number | undefined): string {
	if (bytes === undefined) return "—";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const plainLine = (line: string): string =>
	// A reference reads as its label.
	referencesAsText(line)
		.replace(/^\s*(#{1,6}\s+|>\s+|[-*]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, "")
		.replace(/(\*\*|__|~~|`)/g, "")
		// Links, and the images and files a note holds, read as their text.
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.trim();

const firstName = (name: string): string => name.trim().split(/\s+/)[0] || "You";

const OWNERS_KEY = "yard:canvas-owners.v1";

/** This person's "Show who made what" choice on this browser; null when they never chose (or storage is unavailable). */
function loadOwnersChoice(userId: string): boolean | null {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(OWNERS_KEY) ?? "{}")?.[userId];
		return typeof saved === "boolean" ? saved : null;
	} catch {
		return null;
	}
}

function saveOwnersChoice(userId: string, on: boolean): void {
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

/**
 * One canvas: its collaborative document, what is selected, where the
 * viewport is, and every action a person can take. Created per canvas view
 * with the host it lives in; call `destroy()` when the view goes away.
 */
/** A document and what must be undone when it goes. */
interface Opened {
	doc: Y.Doc;
	provider: DocProvider | null;
	docId: string;
	snapshot: boolean;
	/** The live document arrived at least once: it holds the canvas, and maybe edits the server has not taken yet. */
	synced: boolean;
	stop: (() => void)[];
}

export class CanvasState {
	readonly host: CanvasHost;

	sync = $state<DocSyncState>("connecting");
	/** The document on screen: the live one, or a local copy of the snapshot while the runner is offline. */
	doc = $state.raw<Y.Doc>(new Y.Doc());
	provider = $state.raw<DocProvider | null>(null);
	/** The document on screen is the stored copy, not the live one. */
	showingSnapshot = $state(false);
	/** The document is being read from the server again while the one on screen stays up; nothing is editable until it has arrived. */
	refreshing = $state(false);
	blocks = $state.raw<Block[]>([]);
	/** The connectors stored in the document (`edges`), between blocks it has. */
	connectors = $state.raw<Edge[]>([]);
	/** How new blocks are placed on this canvas (its `layout` setting). */
	layout = $state<CanvasLayout>("free");

	selection = $state.raw<ReadonlySet<string>>(new Set());
	mode = $state<CanvasMode>("select");
	viewport = $state.raw<Viewport>({ x: 0, y: 0, zoom: 1 });
	/** Size of the canvas area in px. */
	size = $state.raw({ w: 0, h: 0 });

	expandedId = $state<string | null>(null);
	
	/** Zoom of an expanded image; 1 = 100%. */
	expandZoom = $state(1);
	/** Where the repository explorer starts when it was opened from a code block. */
	expandedFocus = $state.raw<{ path: string; from?: number; to?: number } | null>(null);
	/** A note just added empty: its editor puts the caret in its title once it is open, then clears this. */
	focusTitle = $state<string | null>(null);
	/** This session's own steps: what the newest of each stack is called, and when the newest undo step was made. */
	#local = $state.raw<{ undo: string | null; redo: string | null; undoAt: number | null }>({ undo: null, redo: null, undoAt: null });
	/** When this session's undo stack began: commits this person made since are its steps, saved (`timeline.ts`). */
	#since = $state(Date.now());
	/** Saved changes Undo took back in this session, oldest first. */
	#undone = $state.raw<SavedStep[]>([]);
	/** What Redo does again, newest last: one of this session's steps, or a saved change Undo took back. */
	#redoOrder = $state.raw<("local" | SavedStep)[]>([]);
	/** A saved change is being taken back or put back: Undo and Redo wait for it. */
	historyBusy = $state(false);
	/** What Undo takes back next: this session's newest step, or a newer saved change. */
	readonly #undoNext = $derived.by(() => {
		const saved = this.host.savedHistory;
		const localAt = this.#local.undo ? this.#local.undoAt ?? 0 : null;
		if (!saved) return localAt === null ? null : ({ kind: "local" } as const);
		return nextUndo({ localAt, commits: saved.commits, me: this.host.user.name, since: this.#since, undone: new Set(this.#undone.map((step) => step.commit.sha)) });
	});
	/** What Undo and Redo would do, for the toolbar's buttons. */
	readonly history = $derived.by<CanvasHistory>(() => {
		const next = this.#undoNext;
		const redo = this.#redoOrder.at(-1);
		return {
			undo: next === null ? null : next.kind === "local" ? this.#local.undo : savedLabel(next.commit),
			redo: redo === undefined ? null : redo === "local" ? this.#local.redo : savedLabel(redo.commit),
		};
	});
	/** "Organize…" is open with these settings. */
	pendingOrganize = $state.raw<PendingOrganize | null>(null);
	/** The canvas menu (a right-click on the canvas), where it was opened: screen px relative to the canvas area. */
	canvasMenu = $state.raw<Point | null>(null);
	/**
	 * Where the canvas menu was opened, in canvas px: what its Add entries put there. Kept while the link dialog, the
	 * repository picker or the file chooser it opened is up (a pan or a zoom meanwhile does not move it), cleared when
	 * that ends. The toolbar clears it, so its blocks go to a free place in view.
	 */
	addAt = $state.raw<Point | null>(null);

	/** Selection rectangle being drawn, in screen px relative to the canvas area. */
	marquee = $state.raw<Rect | null>(null);
	/** Blocks being dragged and how far (canvas px). Written to the document on release. */
	/** `pointer`: where it was last held (canvas px); `into`: Alt is held, so letting go over a note puts the blocks into it. */
	drag = $state.raw<{ ids: ReadonlySet<string>; dx: number; dy: number; pointer: Point | null; into: boolean; projectId: string | null } | null>(null);
	/** A block being resized and its box so far. `auto`: only its width is changing and its height still follows its content. */
	resizing = $state.raw<(Rect & { id: string; auto: boolean }) | null>(null);
	/** The frame the dragged blocks would be dropped into: it shows a dashed border. */
	dropTargetId = $state<string | null>(null);
	/** What letting go of the dragged blocks would do to a frame ("Drop to add to …", "Drop to take it out of …"), said on that frame. */
	dropHint = $state.raw<{ frameId: string; text: string } | null>(null);
	/** The project (a container id) whose sidebar row the dragged blocks are over: letting go links them into it. */
	projectDropId = $state<string | null>(null);
	/**
	 * The block standing for a project (its spec, its report) the dragged blocks are over: letting go links them into
	 * that project, as its sidebar row does; with ⌥ (`attach`) they are attached to its chat's next message instead.
	 */
	projectBlockDrop = $state.raw<{ blockId: string; containerId: string; title: string; attach: boolean; count: number; fresh: number } | null>(null);
	/** The projects menu, while it is open. */
	projectMenu = $state.raw<ProjectMenu | null>(null);
	/** A link or an unlink is on its way to the runner. */
	linkBusy = $state(false);
	pendingTake = $state.raw<PendingTake | null>(null);
	/** Blocks a Delete was asked for, waiting to be confirmed. */
	pendingDelete = $state.raw<PendingDelete | null>(null);
	/** The confirmed take is on its way to the runner. */
	takeBusy = $state(false);
	/** The group whose name is being typed. */
	renamingId = $state<string | null>(null);
	/** Files are being dragged over the canvas. */
	filesOver = $state(false);
	/** Space is held: dragging pans. */
	spaceHeld = $state(false);
	/**
	 * A press on the canvas is under way (a drag, a pan, a lasso, a pinch): pages shown in link blocks stay covered
	 * until it ends, so the pointer keeps reaching the canvas even when the press selected one of them.
	 */
	pressing = $state(false);
	linkDialogOpen = $state(false);
	/** "From the workspace" is open: the library's items to link here. */
	gatherOpen = $state(false);

	/** Upload progress (0–1) by block id, for uploads started here. */
	readonly uploads = new SvelteMap<string, number>();
	/** Link blocks whose page is being read right now. */
	readonly previewing = new SvelteSet<string>();
	/** Measured heights of mounted blocks that size to their content. */
	readonly heights = new SvelteMap<string, number>();
	/** Bumped when any note text changes, so previews of note text recompute. */
	#textRevision = $state(0);

	/** Bumped to open the document again after it could not be reached. */
	#attempt = $state(0);
	/** First syncs in a row that timed out. */
	#stalls = 0;
	readonly #origin = { canvas: true };
	#undo: Y.UndoManager | null = null;
	/** What the change being made is called, for the undo step it becomes ("move", "organize"). */
	#label: string | null = null;
	/** Uploads that finished (or failed) while their block was undone: settled when the block comes back. */
	readonly #uploaded = new Map<string, { path: string; size: number } | "failed">();
	#scoped = new Set<string>();
	#blocksDirty = false;
	#frame = 0;
	/** The document on screen and the one being read to replace it. */
	#shown: Opened | null = null;
	#next: Opened | null = null;
	#wasOffline = false;
	/** The canvas whose view has been placed (restored or fitted) since it opened; its view is remembered from then on. */
	#placed: string | null = null;
	#refusedAt = -Infinity;
	readonly #stopEffects: () => void;

	/** The resize in progress: the box it started from and the grip that is held. */
	#resize: { origin: Rect; handle: ResizeGrip; moved: boolean } | null = null;
	#cursor: Point | null = null;
	#presenceAt = 0;
	#presenceTimer: ReturnType<typeof setTimeout> | null = null;
	/** Ends what `host.attach` started. */
	#detach: (() => void) | null = null;

	/** Comment threads on this canvas's blocks. */
	readonly comments: CommentsState;
	#stopComments: () => void;
	/** The documents the mirrors on this canvas show blocks of. */
	readonly mirrors: MirrorSources;
	/** The flow, cron, insight and environment blocks: adding them, what they show, their connectors. */
	readonly monitors: MonitorBlocks = new MonitorBlocks(this);
	/** The spec blocks: adding them, the blocks they are about, the panel one opens in, the project one mirrors. */
	readonly specs: SpecBlocks;
	/** The chats of blocks an agent works on (stats, prototypes): whether it works, what it is doing, its log. */
	readonly blockChats: BlockChats;
	/** The stat blocks: their queries and answers, the form that adds one, what their menu does. */
	readonly stats: StatBlocks;
	/** The prototypes of this canvas: their galleries, the review, comments, and their screens as chat context. */
	readonly prototypes: PrototypeBlocks;
	/** Asked of the toolbar from outside the canvas (a step of Quick start): the repository picker opens. The canvas page clears it. */
	toolRequest = $state<"repo" | null>(null);
	/** "Show on sheet…": the sheets menu, for these blocks, hanging from `anchor`. */
	sheetMenu = $state.raw<{ ids: string[]; anchor: HTMLElement } | null>(null);

	constructor(host: CanvasHost) {
		this.host = host;
		this.mirrors = new MirrorSources(host.socket, () => host.sheets);
		this.specs = new SpecBlocks(this);
		this.blockChats = new BlockChats(this);
		this.stats = new StatBlocks(this);
		this.prototypes = new PrototypeBlocks(this);
		this.comments = new CommentsState(host.workspaceId, host.container, { toast: (text) => host.toast(text), sheetId: () => this.blockChats.sheetId });
		this.#stopComments = this.comments.start();
		this.#detach = host.attach?.(this) ?? null;
		this.ownersChoice = loadOwnersChoice(host.user.id);
		this.#stopEffects = $effect.root(() => {
			this.#wasOffline = host.runnerOffline === true;
			// Blocks from before `byId` was kept go by a first name: the members tell whose it is.
			$effect(() => {
				if (this.members || !host.loadMembers || !needsMembers(this.topLevel)) return;
				untrack(() => {
					this.members = [];
					host.loadMembers?.().then(
						(members) => (this.members = members),
						() => {},
					);
				});
			});
			$effect(() => {
				const snapshot = host.snapshot;
				const docId = host.docId;
				void this.#attempt;
				untrack(() => this.#open(snapshot, docId));
			});
			// The runner went away or came back. Nothing on screen is thrown away: the document and whatever was typed
			// into it just before stay (the server keeps edits that arrive while the runner is away and applies them when
			// it is back). The canvas is read-only meanwhile; when the runner is back, everything this tab has is offered
			// to the server again, in case some of it did not get through.
			$effect(() => {
				const offline = host.runnerOffline === true;
				untrack(() => {
					if (offline === this.#wasOffline) return;
					this.#wasOffline = offline;
					if (offline && (this.drag || this.resizing)) this.refused();
					if (!offline && this.#shown && !this.#shown.snapshot) this.#shown.provider?.resync();
				});
			});
			// The moment the canvas is read-only, whatever was in progress stops: a drag or a resize would not be saved.
			$effect(() => {
				const readOnly = this.readOnly;
				untrack(() => {
					if (readOnly) this.#halt();
				});
			});
			// Each sheet a mirror here comes from is followed while the mirror is here.
			$effect(() => {
				const own = host.docId;
				const wanted = new Set(this.#allBlocks.flatMap((block) => (block.type === "mirror" && block.source.doc !== own ? [block.source.doc] : [])));
				// The library this canvas gathers into is followed from the start: what is added here is made there.
				const library = host.gathersInto?.(host.docId) ?? null;
				if (library && library !== own) wanted.add(library);
				void host.sheets;
				untrack(() => this.mirrors.follow(wanted));
			});
			// "Show hidden": mirrors turned off on this sheet come and go.
			$effect(() => {
				void host.showHidden;
				untrack(() => {
					this.#blocksDirty = true;
					this.#flush();
				});
			});
			// The view is remembered a moment after the person stops moving around, once it has been placed.
			$effect(() => {
				const viewport = this.viewport;
				const size = this.size;
				const docId = untrack(() => this.#placed);
				if (!docId) return;
				const timer = setTimeout(() => saveViewport(docId, viewport, size), VIEW_SAVE_MS);
				return () => clearTimeout(timer);
			});
			// A document that does not open is tried again.
			$effect(() => {
				if (host.snapshot) return;
				const state = this.sync;
				void this.#attempt;
				if (this.refreshing) return;
				if (state === "synced") {
					this.#stalls = 0;
					return;
				}
				let wait = RETRY_MS;
				if (state === "unavailable") {
					// The runner was offline, or the document did not load. Worth another go once the runner is reachable again.
					const code = untrack(() => this.provider?.errorCode);
					if (this.offline || code === "forbidden" || code === "too_many") return;
				} else {
					// Still waiting for the first sync. The server can miss the opening message while it fetches
					// the document from the runner, and then never answers it; opening again gets through.
					wait = Math.min(STALL_MAX_MS, STALL_MS * 2 ** this.#stalls);
				}
				const timer = setTimeout(() => {
					if (state === "connecting" && host.socket.status === "open") this.#stalls++;
					this.#attempt++;
				}, wait);
				return () => clearTimeout(timer);
			});
		});
	}

	// ── Document ───────────────────────────────────────────────────────────

	/** Builds a document without putting it on screen: the stored copy, or the live one behind a provider. */
	#build(snapshot: CanvasSnapshot | null, docId: string): Opened {
		const doc = new Y.Doc();
		let provider: DocProvider | null = null;
		if (snapshot) {
			doc.transact(() => {
				for (const raw of snapshot.blocks) {
					const parsed = Block.safeParse(raw);
					if (parsed.success) blocksMap(doc).set(parsed.data.id, parsed.data);
				}
			}, "snapshot");
			for (const [id, markdown] of Object.entries(snapshot.notes)) applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(id)), markdown, "snapshot");
		} else {
			provider = new DocProvider(this.host.socket, docId, doc);
		}
		return { doc, provider, docId, snapshot: snapshot !== null, synced: false, stop: [] };
	}

	#dispose(opened: Opened | null): void {
		if (!opened) return;
		for (const stop of opened.stop.splice(0)) stop();
		opened.provider?.destroy();
		opened.doc.destroy();
	}

	/**
	 * Opens the document. One that is already on screen stays there until the
	 * new one has arrived, so reading it again (the runner went away, or came
	 * back) never shows an empty canvas in between.
	 */
	#open(snapshot: CanvasSnapshot | null, docId: string): void {
		this.#dispose(this.#next);
		this.#next = null;
		this.refreshing = false;
		const shown = this.#shown;
		const sameCanvas = shown !== null && shown.docId === docId && this.sync === "synced";
		// The live document of this canvas, which has arrived before: it may hold edits the server has not taken yet.
		const live = shown !== null && shown.docId === docId && !shown.snapshot && shown.synced;

		if (snapshot) {
			// The live document stays when the runner goes: it is newer than the stored copy, and what was typed into it
			// just before is kept. Staying subscribed also keeps the server's copy alive until the runner is back.
			if (live) return;
			return this.#show(this.#build(snapshot, docId));
		}
		// Still in step with the server: the provider keeps it so, nothing has to be read again.
		if (live && this.sync === "synced") return;
		const next = this.#build(null, docId);
		if (!sameCanvas && !live) return this.#show(next);

		// Behind what is on screen. Nothing can be edited meanwhile: an edit would go into a document about to be replaced.
		this.#next = next;
		this.refreshing = true;
		const settle = (state: DocSyncState) => {
			if (this.#next !== next || state === "connecting") return;
			this.#next = null;
			this.refreshing = false;
			if (state === "synced") {
				this.#stalls = 0;
				return this.#show(next);
			}
			// The server cannot hand it out (the runner is offline and the server holds no copy): what is on screen
			// stays, and so does a live document with edits in it (it is tried again). Anything else is shown as it is.
			if (this.host.runnerOffline || live) this.#dispose(next);
			else this.#show(next);
		};
		const provider = next.provider!;
		next.stop.push(provider.onState(settle));
		const timer = setTimeout(() => {
			if (this.#next !== next) return;
			if (this.host.runnerOffline) return settle("unavailable");
			// Still no answer: ask again, with what is on screen left where it is.
			this.#stalls++;
			this.#attempt++;
		}, Math.min(STALL_MAX_MS, STALL_MS * 2 ** this.#stalls));
		next.stop.push(() => clearTimeout(timer));
		settle(provider.state);
	}

	/** Puts a built document on screen in place of the one that was there. */
	#show(opened: Opened): void {
		const { doc, provider } = opened;
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#carryOver(this.#shown, opened);
		this.#dispose(this.#shown);
		this.#scoped = new Set();

		this.sync = provider ? provider.state : "synced";
		opened.synced ||= provider?.state === "synced";
		if (provider)
			opened.stop.push(
				provider.onState((state) => {
					this.sync = state;
					if (state === "synced") {
						opened.synced = true;
						this.#placeInitial();
					}
				}),
			);

		const undo = new Y.UndoManager([blocksMap(doc), edgesMap(doc)], { trackedOrigins: new Set([this.#origin]), captureTimeout: 400 });
		// Every step is named for the toolbar ("Undo move"). A step that is undone keeps its name on the redo stack, and back.
		const named = ({ stackItem }: { stackItem: Y.UndoManager["undoStack"][number] }) => {
			if (!undo.undoing && !undo.redoing) {
				if (!stackItem.meta.has("label")) stackItem.meta.set("label", this.#label ?? "change");
				// When it was last added to: Undo weighs it against saved changes by this (`timeline.ts`).
				stackItem.meta.set("at", Date.now());
				// A new step: what was undone, here or in the saved history, can no longer be done again.
				if (this.#redoOrder.length) this.#redoOrder = [];
			}
			this.#syncHistory();
		};
		const moved = ({ stackItem, type }: { stackItem: Y.UndoManager["undoStack"][number]; type: "undo" | "redo" }) => {
			const into = (type === "undo" ? undo.redoStack : undo.undoStack).at(-1);
			if (into && into !== stackItem) for (const [key, value] of stackItem.meta) into.meta.set(key, value);
			// A step done again is the newest thing that happened: the next Undo takes it back first.
			if (type === "redo" && into) into.meta.set("at", Date.now());
			this.#syncHistory();
		};
		const cleared = () => this.#syncHistory();
		undo.on("stack-item-added", named);
		undo.on("stack-item-updated", named);
		undo.on("stack-item-popped", moved);
		undo.on("stack-cleared", cleared);
		const onBlocks = () => {
			this.#blocksDirty = true;
		};
		const onUpdate = () => this.#schedule();
		blocksMap(doc).observe(onBlocks);
		edgesMap(doc).observe(onBlocks);
		settingsMap(doc).observe(onBlocks);
		doc.on("update", onUpdate);
		opened.stop.push(() => {
			blocksMap(doc).unobserve(onBlocks);
			edgesMap(doc).unobserve(onBlocks);
			settingsMap(doc).unobserve(onBlocks);
			doc.off("update", onUpdate);
			undo.off("stack-item-added", named);
			undo.off("stack-item-updated", named);
			undo.off("stack-item-popped", moved);
			undo.off("stack-cleared", cleared);
			undo.destroy();
		});

		this.#shown = opened;
		this.#undo = undo;
		this.#since = Date.now();
		this.#syncHistory();
		this.doc = doc;
		this.provider = provider;
		this.showingSnapshot = opened.snapshot;
		this.#blocksDirty = true;
		this.#flush();
	}

	/**
	 * The live document is being replaced by a fresh copy of the same one (the connection to it was lost and it was
	 * read again). Edits made in the old one that the server never took are moved into the new one, which sends them,
	 * so nothing typed or moved is lost. Only when the two share their history: a document the runner rebuilt from
	 * files is a different one, and merging it would duplicate everything.
	 */
	#carryOver(from: Opened | null, to: Opened): void {
		if (!from || from.snapshot || !from.synced || to.snapshot || from.docId !== to.docId) return;
		const theirs = Y.decodeStateVector(Y.encodeStateVector(to.doc));
		for (const [client, clock] of Y.decodeStateVector(Y.encodeStateVector(from.doc))) {
			if (client !== from.doc.clientID && (theirs.get(client) ?? 0) < clock) return;
		}
		const missing = Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc));
		// An update with nothing in it is two bytes (no structs, no deletions).
		if (missing.length > 2) Y.applyUpdate(to.doc, missing, "carried");
	}

	#close(): void {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#dispose(this.#next);
		this.#next = null;
		this.#dispose(this.#shown);
		this.#shown = null;
		this.#undo = null;
		this.#syncHistory();
		this.provider = null;
	}

	/** One refresh per animation frame, however many changes arrive. */
	/**
	 * A block that sizes itself to its content was measured on the canvas. A frame's member makes the frames be laid out
	 * again: a frame holds its blocks at their real size, and an older one lays them out by it.
	 */
	measured(id: string, height: number): void {
		if (this.heights.get(id) === height) return;
		this.heights.set(id, height);
		if (!this.#stored.get(id)?.parent) return;
		this.#blocksDirty = true;
		this.#schedule();
	}

	#schedule(): void {
		if (this.#frame) return;
		this.#frame = requestAnimationFrame(() => {
			this.#frame = 0;
			this.#flush();
		});
	}

	#flush(): void {
		this.#textRevision++;
		if (!this.#blocksDirty) return;
		this.#blocksDirty = false;
		// A project's frame, which older documents may still hold, is not part of the canvas: it is never drawn,
		// selected, counted or measured. (A group placeholder of that age is read as an empty group, see `upgradeBlock`.)
		const all = readBlocks(this.doc).filter(isOnCanvas).sort(byCreation);
		this.#allBlocks = all;
		// An archived block, and what is inside an archived group, is not drawn: the "Archived" list brings it back.
		// A mirror turned off on this sheet is not drawn either, unless "Show hidden" is on.
		const archived = archivedIds(all);
		const blocks = all.filter((block) => !archived.has(block.id) && (this.host.showHidden || !(block.type === "mirror" && block.hidden)));
		// Members of a frame are drawn on the canvas, at the frame's place plus their own: the blocks hold where they are drawn.
		const frames = layoutFrames(blocks, this.heightOf);
		this.#frames = frames;
		this.#stored = new Map(blocks.map((block) => [block.id, block]));
		this.blocks = blocks.map((block) => {
			const box = frames.abs.get(block.id);
			if (!box || (!block.parent && block.type !== "context")) return block;
			return { ...block, x: box.x, y: box.y, ...(block.type === "context" ? { w: box.w, h: box.h } : {}) } as Block;
		});
		this.connectors = readEdges(this.doc);
		this.monitors.connectorsChanged(this.#shown?.docId ?? this.host.docId, this.connectors, this.#stored);
		this.layout = readSettings(this.doc).layout;
		const ids = new Set<string>();
		for (const block of blocks) ids.add(block.id);
		// Archived notes too: undoing a change to one, or restoring it, needs its text in the history's scope.
		for (const block of all) if (block.type === "note") this.#scope(block.id);
		// Things that pointed at a block someone removed, or moved into a context (it is no longer on the canvas to be selected).
		const selectable = (id: string) => ids.has(id);
		if ([...this.selection].some((id) => !selectable(id))) this.select([...this.selection].filter(selectable));
		if (this.expandedId && !ids.has(this.expandedId)) this.collapse();
		for (const id of this.heights.keys()) if (!ids.has(id)) this.heights.delete(id);
		if (this.#uploaded.size) this.#settleUploads(blocks);
		this.#placeInitial();
	}

	/**
	 * Places the view once per canvas, the first moment its size and its blocks are both known: back where it was
	 * left when that still shows a block, else the view it starts with when that shows one, otherwise fitted around
	 * every block (or, when they are too far apart for that, on the block nearest the middle). An empty canvas keeps
	 * the view it starts with. A live document that replaces the snapshot shown first does not move the view again.
	 */
	#placeInitial(): void {
		const shown = this.#shown;
		if (!shown || this.#placed === shown.docId || this.#blocksDirty || this.size.w === 0 || this.size.h === 0) return;
		// A live document that has not arrived yet holds nothing to place the view by.
		if (!shown.snapshot && !shown.synced) return;
		this.#placed = shown.docId;
		const rects = this.topLevel.map((block) => this.rectOf(block));
		if (rects.length === 0) return;
		const shows = ({ x, y, zoom }: Viewport) => {
			const view = { x: -x / zoom, y: -y / zoom, w: this.size.w / zoom, h: this.size.h / zoom };
			return rects.some((rect) => intersects(rect, view));
		};
		const saved = loadViewport(shown.docId, this.size);
		if (saved && shows(saved)) this.viewport = saved;
		// Nothing remembered (or nothing left in it): the view it starts with, when that shows a block.
		else if (!shows(this.viewport)) {
			this.fit();
			// Blocks too far apart to fit at the smallest zoom can leave only the empty middle in view: the block nearest it then.
			if (!shows(this.viewport)) {
				const { x, y, w, h } = this.view;
				const mid = { x: x + w / 2, y: y + h / 2 };
				const distance = (rect: Rect) => Math.hypot(rect.x + rect.w / 2 - mid.x, rect.y + rect.h / 2 - mid.y);
				this.#reveal(rects.reduce((best, rect) => (distance(rect) < distance(best) ? rect : best)));
			}
		}
	}

	/**
	 * A block of an upload made here that is back to waiting for its file (it was undone before the upload finished
	 * and then redone, or an undo put an older copy of it back): it gets the file it ended with, or goes when that failed.
	 */
	#settleUploads(blocks: Block[]): void {
		if (this.readOnly) return;
		for (const block of blocks) {
			if ((block.type !== "image" && block.type !== "file") || !block.uploading || this.uploads.has(block.id)) continue;
			const result = this.#uploaded.get(block.id);
			if (result) queueMicrotask(() => this.#finishUpload(this.doc, block.id, result));
		}
	}

	/**
	 * Writes what an upload ended with onto its block. It becomes part of the step that added the block, so Undo of
	 * the add still takes the block away (Yjs would not delete a value that a change of another origin replaced), and
	 * Redo brings it back with its file. The result is remembered for as long as the canvas is open, see `#settleUploads`.
	 */
	#finishUpload(doc: Y.Doc, blockId: string, result: { path: string; size: number } | "failed"): void {
		if (doc !== this.doc) return;
		this.#uploaded.set(blockId, result);
		const block = getBlock(doc, blockId);
		// Undone meanwhile (the file stays where it was uploaded), or already settled.
		if ((block?.type !== "image" && block?.type !== "file") || !block.uploading) return;
		const change = () => (result === "failed" ? void deleteBlocks(doc, [blockId], this.#origin) : void updateBlock(doc, blockId, { file: result.path, size: result.size, uploading: undefined } as Partial<Block>, this.#origin));
		const undo = this.#undo;
		const into = undo?.undoStack.findLast((item) => (item.meta.get("uploads") as string[] | undefined)?.includes(blockId)) ?? null;
		if (!undo || !into || this.readOnly) {
			// Not among this person's steps (any more): an edit of its own, which Undo does not see.
			doc.transact(change, "upload");
		} else {
			// Captured as if it were a redo (that neither merges with the last step nor empties the redo stack: a
			// finished upload is not something the person did), then folded into the step that made the block.
			const before = undo.undoStack.length;
			undo.redoing = true;
			try {
				doc.transact(change, this.#origin);
			} finally {
				undo.redoing = false;
			}
			const extra = undo.undoStack.length > before ? undo.undoStack.pop()! : null;
			if (extra) {
				into.insertions = Y.mergeDeleteSets([into.insertions, extra.insertions]);
				into.deletions = Y.mergeDeleteSets([into.deletions, extra.deletions]);
			}
			this.#syncHistory();
		}
		if (result === "failed") this.#uploaded.delete(blockId);
		this.#blocksDirty = true;
		this.#flush();
	}

	/** Puts a note's text under undo. Done before the note is first written so its creation is one step. */
	#scope(noteId: string): Y.XmlFragment {
		const fragment = this.doc.getXmlFragment(noteFragmentName(noteId));
		if (!this.#scoped.has(noteId)) {
			this.#scoped.add(noteId);
			this.#undo?.addToScope(fragment);
		}
		return fragment;
	}

	/** Who a block made here is by: the first name it shows, and the user id its ownership marker goes by. */
	get #author(): { by: string; byId: string } {
		return { by: firstName(this.host.user.name), byId: this.host.user.id };
	}

	/** This person, as editors announce them to others. */
	get user(): { name: string; color: string } {
		return { name: firstName(this.host.user.name), color: personColor(this.host.user.id) };
	}

	/** View-only: the person may not edit, the runner is offline (or the connection lagging), or the document has not arrived yet. */
	get readOnly(): boolean {
		return this.host.readOnly || this.offline || this.host.snapshot !== null || this.sync !== "synced" || this.refreshing;
	}

	/**
	 * The runner is gone, or the connection to it is judged to be lagging (an absent flag is false): the canvas shows
	 * what the server last had, nothing can be changed, and the pill at the top of the canvas says so.
	 */
	get offline(): boolean {
		return this.host.runnerOffline === true || this.host.lagging === true;
	}

	/** Read-only only because the connection lags: the runner itself is there. */
	get lagging(): boolean {
		return this.host.runnerOffline !== true && this.host.lagging === true;
	}

	/** What a refused edit says while `offline`. */
	get offlineText(): string {
		return this.lagging ? LAGGING_TEXT : OFFLINE_TEXT;
	}

	/**
	 * An edit was just refused. While the runner is offline that is said, once
	 * for a burst of attempts: a block that silently will not move looks broken.
	 */
	refused(): void {
		if (!this.offline) return;
		const now = Date.now();
		if (now - this.#refusedAt < REFUSAL_QUIET_MS) return;
		this.#refusedAt = now;
		this.host.toast(this.offlineText, "error");
	}

	/** Stops whatever was in progress: the canvas just became read-only and none of it would be saved. */
	#halt(): void {
		if (this.drag) this.endDrag(false);
		if (this.resizing) this.endResize(false);
		this.dropTargetId = null;
		this.dropHint = null;
		this.projectDropId = null;
		this.projectMenu = null;
		this.pendingOrganize = null;
		this.canvasMenu = null;
		this.addAt = null;
		this.renamingId = null;
		if (!this.takeBusy) this.pendingTake = null;
		this.pendingDelete = null;
		this.linkDialogOpen = false;
		this.gatherOpen = false;
		this.filesOver = false;
	}

	/**
	 * Runs one user action against the document as a single undo step, called `label` in the toolbar's tooltips
	 * ("Undo move"). Returns false when the canvas is read-only.
	 */
	#edit(change: (doc: Y.Doc) => void, label = "change"): boolean {
		if (this.readOnly) {
			this.refused();
			return false;
		}
		this.#undo?.stopCapturing();
		this.#label = label;
		try {
			this.doc.transact(() => change(this.doc), this.#origin);
		} finally {
			this.#label = null;
		}
		this.#undo?.stopCapturing();
		this.#flush();
		return true;
	}

	#syncHistory(): void {
		const undo = this.#undo;
		const name = (item: Y.UndoManager["undoStack"][number] | undefined) => (item ? String(item.meta.get("label") ?? "change") : null);
		const top = undo?.undoStack.at(-1);
		const next = { undo: name(top), redo: name(undo?.redoStack.at(-1)), undoAt: (top?.meta.get("at") as number | undefined) ?? null };
		if (next.undo !== this.#local.undo || next.redo !== this.#local.redo || next.undoAt !== this.#local.undoAt) this.#local = next;
		// Steps that cannot be done again any more (the canvas was opened afresh, or the stack was cleared) leave Redo.
		const local = this.#redoOrder.filter((step) => step === "local").length;
		if (local > (undo?.redoStack.length ?? 0)) this.#redoOrder = this.#redoOrder.filter((step) => step !== "local");
	}

	/**
	 * Takes back this person's last canvas step: a move, a resize, an add (an upload too: the file stays where it was
	 * uploaded), a delete, a group, an organize, a pin. Text typed in a note is the note editor's own (Ctrl/Cmd+Z while
	 * the caret is in it). Someone else's later change to the same block is not overwritten. The runner commits the
	 * result with its next batch, like any other edit.
	 */
	undo(): void {
		if (this.readOnly) return this.refused();
		if (this.historyBusy) return;
		const next = this.#undoNext;
		if (next?.kind === "git") return void this.#restoreSaved(next, "undo");
		if (!this.#undo?.undoStack.length) return;
		if (this.#undo.undo()) this.#redoOrder = [...this.#redoOrder, "local"];
		this.#blocksDirty = true;
		this.#flush();
		this.#syncHistory();
	}

	/** Does again what Undo last took back: this session's step, or a saved change (the canvas goes to that commit again). */
	redo(): void {
		if (this.readOnly) return this.refused();
		if (this.historyBusy) return;
		const last = this.#redoOrder.at(-1);
		if (last === undefined) return;
		if (last !== "local") return void this.#restoreSaved(last, "redo");
		this.#redoOrder = this.#redoOrder.slice(0, -1);
		this.#undo?.redo();
		this.#blocksDirty = true;
		this.#flush();
		this.#syncHistory();
	}

	/**
	 * Undo of a saved change: the canvas goes back to the commit before it, as a new commit (nothing in the history is
	 * lost). Redo goes to that change's commit again. The runner saves what is not saved yet first.
	 */
	async #restoreSaved(step: SavedStep, way: "undo" | "redo"): Promise<void> {
		const saved = this.host.savedHistory;
		if (!saved) return;
		this.historyBusy = true;
		// What is typed after this is a step of its own, not part of the last one.
		this.#undo?.stopCapturing();
		const { commit } = step;
		const whose = commit.author === this.host.user.name ? "your" : `${commit.author}'s`;
		try {
			await saved.restore(way === "undo" ? step.to.sha : commit.sha);
			if (way === "undo") {
				this.#undone = [...this.#undone, step];
				this.#redoOrder = [...this.#redoOrder, step];
				this.host.toast(`Undid ${whose} saved change "${commit.message}" (${commit.short}). Redo puts it back.`);
			} else {
				this.#undone = this.#undone.filter((done) => done.commit.sha !== commit.sha);
				this.#redoOrder = this.#redoOrder.slice(0, -1);
				this.host.toast(`Put back ${whose} saved change "${commit.message}" (${commit.short}).`);
			}
		} catch (err) {
			this.host.toast(`Could not ${way} "${commit.message}". ${(err as Error)?.message ?? ""}`.trim(), "error");
		} finally {
			this.historyBusy = false;
		}
	}

	noteFragment(blockId: string): Y.XmlFragment {
		return this.doc.getXmlFragment(noteFragmentName(blockId));
	}

	/** The text of a note or a draft spec as Markdown, read again whenever the document changes. */
	noteMarkdown(blockId: string): string {
		void this.#textRevision;
		try {
			return fragmentToMarkdown(this.noteFragment(blockId));
		} catch {
			// An empty or half-synced text.
			return "";
		}
	}

	/** Lets a block drag end inside a note instead of on the canvas. Set by `note-dnd.ts`, which has the rest of it. */
	noteDrop: NoteDropHook | null = null;

	/**
	 * One undo step that changes note text as well as blocks (a block moved
	 * between a note and the canvas). `fragment` gives the text of a note that
	 * is about to be created, already under undo. False when the canvas is read-only.
	 */
	editNotes(change: (edit: { doc: Y.Doc; origin: unknown; by: string; byId: string; fragment: (noteId: string) => Y.XmlFragment }) => void, label = "note change"): boolean {
		return this.#edit((doc) => change({ doc, origin: this.#origin, ...this.#author, fragment: (noteId) => this.#scope(noteId) }), label);
	}

	/** A note's first lines as plain text, for tiles and titles: `title` is the first, `text` the second, `lines` all of the first few. */
	notePreview(blockId: string): { title: string; text: string; lines: string[] } {
		void this.#textRevision;
		let lines: string[] = [];
		try {
			lines = docText(fragmentToNode(this.noteFragment(blockId)));
		} catch {
			// An empty or half-synced note has no text yet.
		}
		return { title: lines[0] ?? "", text: lines[1] ?? "", lines: lines.slice(0, 6) };
	}

	/**
	 * A note's text as lines of a static card, for a canvas copy of a note that is being written in the pane: read from
	 * the note's document, so a numbered item keeps its number and its depth, and quotes, code, dividers and table rows stay what they are.
	 */
	noteLines(blockId: string): NotePreviewLine[] {
		void this.#textRevision;
		try {
			return docLines(fragmentToNode(this.noteFragment(blockId)));
		} catch {
			// An empty or half-synced note has no text yet.
			return [];
		}
	}

	// ── Derived views of the document ──────────────────────────────────────

	readonly byId = $derived(new Map(this.blocks.map((block) => [block.id, block])));
	/** Every block of the document, also mirrors turned off on this sheet that are not drawn. */
	#allBlocks = $state.raw<Block[]>([]);
	/** Some mirror here is turned off: the toolbar offers "Show hidden". */
	readonly hasHidden = $derived(this.#allBlocks.some((block) => block.type === "mirror" && block.hidden));
	/** Blocks on the canvas itself, not in a frame. A frame's members are drawn too, inside it (`visible`). */
	readonly topLevel = $derived(this.blocks.filter((block) => !block.parent));
	/** Where frames and their members are drawn, as the document was last read. */
	#frames: FrameLayout = { abs: new Map(), rel: new Map(), legacy: new Set() };
	/** The blocks as the document holds them: a member's place is relative to its frame there. */
	#stored = new Map<string, Block>();
	/** How many frames a block sits in. */
	depthOf(block: Block): number {
		return framesAround(this.byId, block.id).length;
	}

	/** The workspace's members, read once some block only has a first name to tell whose it is (see `blockAuthor`). */
	members = $state.raw<Member[] | null>(null);
	/** The people who made the blocks on the canvas itself; the agent does not count. */
	readonly authors = $derived(authorsOf(this.topLevel, this.members));
	/** "Show who made what", as this person last left it; null until they choose. */
	ownersChoice = $state<boolean | null>(null);
	/** Ownership markers are drawn: two or more people made blocks here, and the toggle is not off. */
	readonly showOwners = $derived(this.authors.size >= 2 && this.ownersChoice !== false);

	/** Who made `block`, in their cursor and avatar colour; null when markers are off or nobody (but an agent) is known. */
	ownerOf(block: Block): { name: string; color: string } | null {
		if (!this.showOwners || block.parent) return null;
		const id = blockAuthor(block, this.members);
		if (!id) return null;
		const name = block.by || firstName(this.members?.find((member) => member.id === id)?.name ?? "");
		return { name, color: personColor(id) };
	}

	/** Turns "Show who made what" on or off, remembered for this person on this browser. */
	toggleOwners(): void {
		this.ownersChoice = !this.showOwners;
		saveOwnersChoice(this.host.user.id, this.ownersChoice);
	}
	/** The projects of the workspace this canvas belongs to, open and closed. None on a project's own canvas. */
	readonly projects = $derived.by((): readonly CanvasProject[] => (this.host.container ? [] : (this.host.projects ?? [])));
	/** The archived blocks on the canvas itself, most recently archived first. */
	readonly archived = $derived(this.#allBlocks.filter((block) => block.archived && !block.parent).sort((a, b) => (b.archived?.at ?? "").localeCompare(a.archived?.at ?? "")));
	readonly selectedBlocks = $derived(this.blocks.filter((block) => this.selection.has(block.id)));
	/** The selected blocks that can become context for a spec or a chat message. */
	readonly contextualSelection = $derived(this.selectedBlocks.filter(contextual));
	readonly singleSelection = $derived(this.selection.size === 1 ? (this.byId.get([...this.selection][0]!) ?? null) : null);
	readonly expanded = $derived(this.expandedId ? (this.byId.get(this.expandedId) ?? null) : null);
	/**
	 * What the expanded panel shows: the expanded block itself, or for a linked item the item in the workspace's
	 * library, with the document its note text is in and whether it may be written in.
	 */
	readonly expandedItem = $derived.by((): { block: Block; doc: Y.Doc; provider: DocProvider | null; linked: boolean; editable: boolean } | null => {
		const block = this.expanded;
		if (!block) return null;
		if (block.type !== "mirror") return { block, doc: this.doc, provider: this.provider, linked: false, editable: !this.readOnly };
		const view = block.type === "mirror" && this.isLinkedItem(block) ? this.mirrors.view(block) : null;
		return view?.status === "ok" ? { block: view.block, doc: view.doc, provider: view.provider, linked: true, editable: !this.readOnly && view.canEdit } : null;
	});

	readonly #children = $derived.by(() => {
		const map = new Map<string, Block[]>();
		for (const block of this.blocks) {
			if (!block.parent) continue;
			const list = map.get(block.parent);
			if (list) list.push(block);
			else map.set(block.parent, [block]);
		}
		return map;
	});

	childrenOf(contextId: string): Block[] {
		return this.#children.get(contextId) ?? [];
	}

	titleOf(block: Block): string {
		// The note's own first line; the title stored on the block is only what it was when the note was created.
		if (block.type === "note") return this.notePreview(block.id).title || plainLine(block.title) || "Note";
		if (block.type === "mirror") return this.mirrors.titleOf(block);
		if (block.type === "spec") return this.specs.titleOf(block);
		if (block.type === "stat") return this.stats.titleOf(block);
		if (block.type === "prototype") return this.prototypes.titleOf(block);
		if (isMonitorBlock(block)) return this.monitors.titleOf(block) ?? titleOfBlock(block);
		return titleOfBlock(block);
	}

	/** A block's box in canvas coordinates, including a drag or resize in progress. */
	rectOf(block: Block): Rect {
		const resizing = this.resizing;
		if (resizing?.id === block.id) return resizing.auto ? { ...resizing, h: this.heights.get(block.id) ?? resizing.h } : resizing;
		const drag = this.drag;
		// A member moves with its frame.
		const moved = drag && (drag.ids.has(block.id) || (block.parent && framesAround(this.byId, block.id).some((id) => drag.ids.has(id)))) ? drag : null;
		// Someone else is dragging it, or the frame it is in (and it is not in this person's own drag): shown where their drag has it.
		const remote = moved ? undefined : (this.remoteMoved.get(block.id) ?? this.#remoteAlong(block));
		return {
			x: remote ? remote.x : block.x + (moved?.dx ?? 0),
			y: remote ? remote.y : block.y + (moved?.dy ?? 0),
			w: block.w,
			h: block.h ?? (isWebView(block) ? WEB_VIEW_SIZE.h : (this.heights.get(block.id) ?? ESTIMATED_HEIGHT[block.type])),
		};
	}

	/** Where someone else's drag of a frame this block is in has it, if one does. */
	#remoteAlong(block: Block): Point | undefined {
		if (!block.parent || this.remoteMoved.size === 0) return undefined;
		for (const id of framesAround(this.byId, block.id)) {
			const at = this.remoteMoved.get(id);
			const frame = this.byId.get(id);
			if (at && frame) return { x: block.x + at.x - frame.x, y: block.y + at.y - frame.y };
		}
		return undefined;
	}

	/** The height a block's frame is held at; undefined while its content decides. */
	fixedHeight(block: Block): number | undefined {
		const resizing = this.resizing;
		if (resizing?.id === block.id) return resizing.auto ? undefined : resizing.h;
		// A frame always has a height: it has no content to take one from. Nor has a page shown in a link block.
		return block.h ?? (isWebView(block) ? WEB_VIEW_SIZE.h : DEFAULT_HEIGHT[block.type]);
	}

	/** Blocks this person asked to see whole while they may not change the board (nothing is stored for them). */
	readonly shownWhole = new SvelteSet<string>();

	/** The most a block that sizes to its content is drawn at; undefined when nothing holds it (its kind, a set height, shown whole). */
	autoCap(block: Block): number | undefined {
		return AUTO_HEIGHT_CAPPED.has(block.type) && block.h === undefined && !this.shownWhole.has(block.id) ? MAX_AUTO_HEIGHT : undefined;
	}

	/** "Show all" on a block cut at the cap: it takes the height its content asks for, as if resized to it. */
	showWhole(blockId: string, full: number): void {
		const block = this.byId.get(blockId);
		if (!block) return;
		if (!this.canResize(block)) return void this.shownWhole.add(blockId);
		this.#edit((doc) => void updateBlock(doc, blockId, { h: Math.ceil(full) } as Partial<Block>, this.#origin), "resize");
	}

	/** The part of the canvas that is on screen, in canvas coordinates. */
	get view(): Rect {
		const { x, y, zoom } = this.viewport;
		const w = this.size.w || (typeof window === "undefined" ? 1440 : window.innerWidth);
		const h = this.size.h || (typeof window === "undefined" ? 900 : window.innerHeight);
		return { x: -x / zoom, y: -y / zoom, w: w / zoom, h: h / zoom };
	}

	/** The part of the view clear of the controls along its edges (the mode switch above, the toolbars below), in canvas coordinates. */
	get #clearView(): Rect {
		const view = this.view;
		const zoom = this.viewport.zoom;
		const w = Math.max(1, view.w - (CLEAR.side * 2) / zoom);
		const h = Math.max(1, view.h - (CLEAR.top + CLEAR.bottom) / zoom);
		return { x: view.x + CLEAR.side / zoom, y: view.y + CLEAR.top / zoom, w, h };
	}

	/** There are blocks, but none of them is on screen (one under the controls along the edges counts as off it). */
	readonly lost = $derived.by(() => {
		if (this.topLevel.length === 0) return false;
		const clear = this.#clearView;
		return !this.topLevel.some((block) => intersects(this.rectOf(block), clear));
	});

	/**
	 * Blocks past each edge of the view, nearest first: the board shows "N more" on that edge, which pans to the
	 * nearest of them. Empty while nothing is on screen at all (the "Nothing in view" pill says so then).
	 */
	readonly offEdges = $derived.by(() => {
		const out: Record<"left" | "right" | "top" | "bottom", string[]> = { left: [], right: [], top: [], bottom: [] };
		if (this.lost) return out;
		const view = this.#clearView;
		const distance: Record<string, number> = {};
		for (const block of this.topLevel) {
			const rect = this.rectOf(block);
			if (intersects(rect, view)) continue;
			const side = rect.x >= view.x + view.w ? "right" : rect.x + rect.w <= view.x ? "left" : rect.y >= view.y + view.h ? "bottom" : "top";
			distance[block.id] = side === "right" ? rect.x - (view.x + view.w) : side === "left" ? view.x - (rect.x + rect.w) : side === "bottom" ? rect.y - (view.y + view.h) : view.y - (rect.y + rect.h);
			out[side].push(block.id);
		}
		for (const side of Object.keys(out) as (keyof typeof out)[]) out[side].sort((a, b) => distance[a]! - distance[b]!);
		return out;
	});

	/** Blocks to mount: those on screen (plus a margin), and any that must not lose their state. */
	readonly visible = $derived.by(() => {
		const view = this.view;
		const area = { x: view.x - CULL_MARGIN, y: view.y - CULL_MARGIN, w: view.w + CULL_MARGIN * 2, h: view.h + CULL_MARGIN * 2 };
		// Members too, after their frames: drawn over the frame's faint fill.
		return this.blocks
			.filter((block) => this.drag?.ids.has(block.id) || this.resizing?.id === block.id || intersects(this.rectOf(block), area))
			.map((block) => ({ block, depth: block.parent ? this.depthOf(block) : 0 }))
			.sort((a, b) => a.depth - b.depth)
			.map((entry) => entry.block);
	});

	readonly edges = $derived.by((): CanvasEdge[] => {
		const out: CanvasEdge[] = [];
		for (const edge of edgesFor(this.blocks, this.connectors)) {
			const from = this.byId.get(edge.from);
			const to = this.byId.get(edge.to);
			if (!from || !to) continue;
			if (edge.kind === "source") out.push({ id: edge.id, kind: edge.kind, d: sourceEdgePath(this.rectOf(from), this.rectOf(to)) });
			// A connector that starts at a spec or a prototype says "this is about that": thin, without a label.
			else if (isThinEdge(from, to) || to.type === "spec") out.push({ id: edge.id, kind: edge.kind, thin: true, ...linkEdgePath(this.rectOf(from), this.rectOf(to)) });
			else out.push({ id: edge.id, kind: edge.kind, label: edge.label, ...linkEdgePath(this.rectOf(from), this.rectOf(to)) });
		}
		// A connector being dragged out of a spec block.
		const pending = this.specs.pendingEdge;
		if (pending) out.push(pending);
		return out;
	});

	/** `In N project(s)` for a block that projects link to; `Local edit` on a project's canvas for one changed only there. */
	badgeFor(block: Block): string | undefined {
		// An item of the workspace linked here reads as the canvas's own.
		if (this.isLinkedItem(block)) return undefined;
		if (block.type === "mirror") {
			const view = this.mirrors.view(block);
			return view.status === "ok" ? `From ${view.sheet.name}` : undefined;
		}
		if (this.conflictOf(block)) return "Conflict";
		if (block.localEdit) return "Local edit";
		// While a project is still going it counts them; once every one is done it says where the block went, until it is archived.
		return this.#badge(block)?.text;
	}

	/** The tone of a block's badge: red for a conflict, amber for a local edit, green once its projects are done. */
	badgeTone(block: Block): "accent" | "amber" | "red" | "green" {
		if (block.type === "mirror") return "accent";
		if (this.conflictOf(block)) return "red";
		if (block.localEdit) return "amber";
		return this.#badge(block)?.tone ?? "accent";
	}

	/** The project badge of a block: the projects that link it, or a group it sits in. */
	#badge(block: Block) {
		return projectBadge(block.id, this.projects, ancestorsOf(this.doc, block.id));
	}

	/** The projects that link a block, oldest first: active ones first, then done ones. */
	projectsOf(blockId: string): CanvasProject[] {
		return this.projects.filter((project) => project.links.includes(blockId));
	}

	/** The done projects (closed, or every pull request merged or closed) that link a block. */
	doneOf(blockId: string): CanvasProject[] {
		return this.projects.filter((project) => project.state === "done" && project.links.includes(blockId));
	}

	/** The names behind a block's `In N projects` badge. */
	/** The open conflict about this block's file, if there is one. */
	conflictOf(block: Block): { id: string; path: string } | undefined {
		return this.host.conflicts?.get(block.id);
	}

	badgeTitle(block: Block): string | undefined {
		const conflict = this.conflictOf(block);
		if (conflict) return `Two versions of ${conflict.path} wait for a decision. Review the conflict`;
		if (block.localEdit) return undefined;
		return this.#badge(block)?.title;
	}

	/** A block as a tile. `text` gives a note's lines, `inside` what a group holds, `fileUrl` where a picture loads from. */
	/** How tall a block is drawn: its own height, else as last measured on the canvas, else a guess for its kind. */
	heightOf = (block: Block): number => block.h ?? (isWebView(block) ? WEB_VIEW_SIZE.h : (this.heights.get(block.id) ?? ESTIMATED_HEIGHT[block.type]));

	// ── Projects ───────────────────────────────────────────────────────────

	/** A block that can be linked into a project: one that sits on the canvas itself and is neither a placeholder nor a chat log. */
	#linkable(block: Block | undefined): boolean {
		// A mirror is not linked into a project: what it shows belongs to another sheet.
		return !!block && !block.parent && isGroupable(block) && block.type !== "mirror";
	}

	// ── Sheets and mirrors ─────────────────────────────────────────────────

	/** The sheets a block here can be shown on: the others this person may change. */
	get otherSheets(): CanvasSheet[] {
		return (this.host.sheets ?? []).filter((sheet) => sheet.docId !== this.host.docId && sheet.canEdit);
	}

	/** What a mirror shows right now. */
	mirrorView(block: BlockOf<"mirror">): MirrorView {
		return this.mirrors.view(block);
	}

	/** Opens the "Show on sheet…" menu for these blocks. */
	openSheetMenu(ids: string[], anchor: HTMLElement): void {
		this.sheetMenu = this.sheetMenu && this.sheetMenu.ids.join() === ids.join() ? null : { ids, anchor };
	}

	/**
	 * Shows blocks of this sheet on another one: each gets a mirror there, at a free spot, the size it is here. A
	 * mirror stands for its own source, so showing one shows the original.
	 */
	async showOnSheet(sheet: CanvasSheet, ids: string[]): Promise<void> {
		this.sheetMenu = null;
		const blocks = ids.flatMap((id) => this.byId.get(id) ?? []).filter((block) => isGroupable(block));
		if (blocks.length === 0 || this.readOnly) return;
		try {
			for (const block of blocks) {
				const source = block.type === "mirror" ? block.source : { doc: this.host.docId, block: block.id };
				await this.mirrors.show(sheet, source, { w: block.w, h: block.h }, this.#author);
			}
			const what = blocks.length === 1 ? `"${this.titleOf(blocks[0]!)}"` : `${blocks.length} blocks`;
			this.host.toast(`${what} ${blocks.length === 1 ? "is" : "are"} shown on ${sheet.name} too.`);
		} catch {
			this.host.toast(`It could not be shown on ${sheet.name}.`, "error");
		}
	}

	/** Turns a mirror off on this sheet, or on again. The other sheets keep theirs. One undo step. */
	setMirrorHidden(blockId: string, hidden: boolean): void {
		const block = this.byId.get(blockId);
		if (block?.type !== "mirror" || !!block.hidden === hidden) return;
		this.#edit((doc) => void updateBlock(doc, blockId, { hidden: hidden || undefined } as Partial<Block>, this.#origin), hidden ? "turn off" : "turn on");
		if (hidden && !this.host.showHidden) {
			this.select([]);
			this.host.toast("Turned off on this sheet. “Show hidden” in the toolbar shows it again.");
		}
	}

	/** The topmost block under `pointer` (not one being dragged) that stands for an open project: a spec it was made from, its report. */
	#projectBlockAt(pointer: Point, dragged: ReadonlySet<string>): { block: Block; project: CanvasProject } | null {
		if (!this.canLink || ![...dragged].some((id) => this.#linkable(this.byId.get(id)))) return null;
		for (const block of [...this.topLevel].reverse()) {
			if (dragged.has(block.id) || block.archived) continue;
			const containerId = block.type === "spec" || block.type === "report" ? block.containerId : undefined;
			if (!containerId) continue;
			const rect = this.rectOf(block);
			const h = this.heights.get(block.id) ?? rect.h;
			if (pointer.x < rect.x || pointer.x > rect.x + rect.w || pointer.y < rect.y || pointer.y > rect.y + h) continue;
			const project = this.projects.find((candidate) => candidate.id === containerId && !candidate.closed);
			if (project) return { block, project };
		}
		return null;
	}

	/** Blocks as a chat or composer takes them (dragged onto a chat, attached to a project's chat). */
	refsOf(ids: string[]): WorkRef[] {
		// A tab of the workspace names its blocks with it; a project's own blocks have no tab.
		const where = parseDocId(this.host.docId);
		const sheet = where && !where.container ? { sheetId: where.sheet } : {};
		return ids.flatMap((id): WorkRef[] => {
			const block = this.byId.get(id);
			if (!block) return [];
			return [{ kind: block.type === "prototype" ? "prototype" : "block", id, label: this.titleOf(block) || "Untitled", ...sheet, blockType: block.type, ...(block.type === "repo" || block.type === "code" ? { repoId: block.repoId } : {}) }];
		});
	}

	/** Linking is on offer: this is the workspace canvas, it can be edited, and the page can link. */
	get canLink(): boolean {
		return !this.readOnly && !this.host.container && !!this.host.linkToContainer;
	}

	/** Opens the projects menu for these blocks, hanging from `anchor`. Pressing its button again closes it. */
	openProjectMenu(ids: string[], anchor: HTMLElement, from: ProjectMenu["from"]): void {
		if (this.projectMenu?.anchor === anchor) return this.closeProjectMenu();
		const linkable = ids.filter((id) => this.#linkable(this.byId.get(id)));
		if (linkable.length === 0) return;
		// The badge's menu follows the block to its projects, which anyone may do; linking needs the right to edit.
		if (this.readOnly && from !== "badge") return this.refused();
		this.projectMenu = { ids: linkable, anchor, from };
	}

	closeProjectMenu(): void {
		this.projectMenu = null;
	}

	/**
	 * What the projects menu offers for its blocks: the projects that do not link all of them yet, and the ones
	 * that link any of them (to unlink from).
	 */
	readonly projectChoices = $derived.by((): { link: CanvasProject[]; unlink: CanvasProject[]; active: CanvasProject[]; done: CanvasProject[]; archive: boolean } => {
		const ids = this.projectMenu?.ids ?? [];
		// A closed project takes no more blocks and lets go of none: it is only followed.
		const open = this.projects.filter((project) => !project.closed);
		const linking = this.projects.filter((project) => ids.some((id) => project.links.includes(id)));
		const active = linking.filter((project) => project.state === "active");
		const done = linking.filter((project) => project.state === "done");
		return {
			link: this.canLink ? open.filter((project) => ids.some((id) => !project.links.includes(id))) : [],
			unlink: this.canLink ? open.filter((project) => ids.some((id) => project.links.includes(id))) : [],
			active,
			done,
			archive: ids.length === 1 && active.length === 0 && done.length > 0 && this.canArchive(ids[0]!),
		};
	});

	// ── Archive ────────────────────────────────────────────────────────────

	/** A block that "Archive" may put away: a top-level one on the workspace canvas, for someone who can edit it. */
	canArchive(blockId: string): boolean {
		const block = this.byId.get(blockId);
		return !!block && !block.parent && !block.archived && !this.readOnly && !this.host.container;
	}

	/**
	 * Puts a block away once the projects it was linked into are done: it is no longer drawn, no longer pinned and no
	 * longer context, and the "Archived" list brings it back. One undo step.
	 */
	archive(blockId: string): void {
		const block = this.byId.get(blockId);
		if (!block || !this.canArchive(blockId)) return;
		const project = this.doneOf(blockId)[0]?.title;
		const archived = { at: new Date().toISOString(), by: firstName(this.host.user.name), ...(project ? { project: truncate(project, 200) } : {}) };
		const title = this.titleOf(block);
		if (this.projectMenu?.ids.includes(blockId)) this.closeProjectMenu();
		const ok = this.#edit((doc) => void updateBlock(doc, blockId, { archived, pinned: undefined } as Partial<Block>, this.#origin), "archive");
		if (!ok) return;
		if (this.selection.has(blockId)) this.select([...this.selection].filter((id) => id !== blockId));
		this.host.toast(`Archived "${title}"`, "default", { label: "Undo", run: () => this.restore(blockId, false) });
	}

	/** Brings an archived block back, where it was. `say`: toast it (the toast's own Undo does not). */
	restore(blockId: string, say = true): void {
		const block = this.#allBlocks.find((candidate) => candidate.id === blockId);
		if (!block?.archived) return;
		const ok = this.#edit((doc) => void updateBlock(doc, blockId, { archived: undefined } as Partial<Block>, this.#origin), "restore");
		if (ok && say) this.host.toast(`Restored "${this.titleOf(block)}"`);
	}

	/**
	 * Links workspace blocks into a project: the runner copies them onto the project's canvas, and they stay where
	 * they are on this one. From the projects menu, or by dropping the blocks on the project's row in the sidebar.
	 */
	async linkTo(containerId: string, ids: string[]): Promise<void> {
		const project = this.projects.find((candidate) => candidate.id === containerId && !candidate.closed);
		const link = this.host.linkToContainer?.bind(this.host);
		if (!project || !link) return;
		if (this.readOnly) return this.refused();
		const blocks = ids.flatMap((id) => this.byId.get(id) ?? []).filter((block) => this.#linkable(block));
		if (blocks.length === 0) return;
		const fresh = blocks.filter((block) => !project.links.includes(block.id));
		if (fresh.length === 0) return this.host.toast(`Already linked to ${project.title}`);
		this.linkBusy = true;
		try {
			await link(project.id, fresh.map((block) => block.id));
			this.host.toast(`Linked to ${project.title}. Still on the workspace canvas.`);
		} catch (err) {
			this.host.toast(`Could not link to ${project.title}. ${(err as Error)?.message ?? ""}`.trim(), "error");
		} finally {
			this.linkBusy = false;
		}
	}

	/** Unlinks workspace blocks from a project: the project lets go of its copies, the blocks stay on this canvas. */
	async unlinkFrom(containerId: string, ids: string[]): Promise<void> {
		const project = this.projects.find((candidate) => candidate.id === containerId && !candidate.closed);
		const unlink = this.host.unlinkFromContainer?.bind(this.host);
		if (!project || !unlink) return;
		if (this.readOnly) return this.refused();
		const linked = ids.filter((id) => project.links.includes(id));
		if (linked.length === 0) return;
		this.linkBusy = true;
		try {
			for (const id of linked) await unlink(project.id, id);
			this.host.toast(`Unlinked from ${project.title}. Still on the workspace canvas.`);
		} catch (err) {
			this.host.toast(`Could not unlink from ${project.title}. ${(err as Error)?.message ?? ""}`.trim(), "error");
		} finally {
			this.linkBusy = false;
		}
	}

	/** On a project's own canvas: a block that "Take into workspace" would take. One linked from the workspace is there already. */
	#takeable(block: Block): boolean {
		return !!this.host.container && !!this.host.takeIntoWorkspace && !block.parent && !block.origin && isGroupable(block);
	}

	/** A block of a project's document that "Take into workspace" would take: made in the project, not linked from a board. The project page offers it per row. */
	canTake(block: Block): boolean {
		return this.#takeable(block);
	}

	/** The selected blocks "Take into workspace" would take. */
	readonly takeableSelection = $derived(this.selectedBlocks.filter((block) => this.#takeable(block)));

	/**
	 * A block's menu: everything it offers (`menuActionsFor`). Opened by the "…" of its action bar (`anchor` is that
	 * button) or by a right-click on the block (no `anchor`: it hangs from `blockMenuPoint`).
	 */
	blockMenu = $state.raw<{ blockId: string; anchor: HTMLElement | null } | null>(null);
	/** Where the last right-click on a block was (px in the board): its menu, and a menu one of its entries opens, hang from there. */
	blockMenuPoint = $state.raw<Point | null>(null);
	/** A repo block's "Branch it reads" panel, opened from its menu: it hangs where the menu did (`point`: a right-click). */
	repoBranchPanel = $state.raw<{ blockId: string; anchor: HTMLElement | null; point: boolean } | null>(null);
	/** A repo block's "Pull requests" or "Branches" window: one at a time, for one block. */
	repoWindow = $state.raw<{ blockId: string; kind: "pulls" | "branches" } | null>(null);

	/** Everything a block offers, quick ones first (icons in its bar), the rest in its "…" menu. */
	actionsFor(block: Block): BlockAction[] {
		// On a container canvas a block linked from the workspace can be let go without deleting the original.
		const unlink: BlockAction[] = !this.readOnly && this.host.container && block.origin && this.host.unlinkBlock ? [{ id: "unlink", label: "Unlink", overflow: true }] : [];
		const edit = !this.readOnly;
		const expand = (label = "Expand"): BlockAction => ({ id: "expand", label, icon: "expand" });
		const ask: BlockAction = { id: "ask", label: "Ask the agent", icon: "chat" };
		// Destructive, so never one click away in the bar: it is the last entry of the "…" menu, and it asks first.
		const del: BlockAction[] = this.readOnly ? [] : [{ id: "delete", label: "Delete…", tone: "danger", overflow: true }];
		// On the workspace canvas a block goes into a project from here (there is no frame to drop it on); on a project's canvas a block made there goes back.
		const project: BlockAction[] = [
			...(this.canLink && this.#linkable(block) ? [{ id: "link", label: "Link to project", menu: true, overflow: true, expanded: this.projectMenu?.from === "block" && this.projectMenu.ids.includes(block.id) } satisfies BlockAction] : []),
			...(edit && this.#takeable(block) ? [{ id: "take", label: "Take into workspace", overflow: true } satisfies BlockAction] : []),
		];
		// Viewers read comments; people who can edit write them.
		const comments = this.comments.threadsOfBlock(block.id).length;
		const comment: BlockAction[] = !this.readOnly || comments ? [{ id: "comment", label: comments ? `Comments (${comments})` : "Comment", overflow: true }] : [];
		// "Show on sheet…": the same block, at its own place on another sheet.
		const sheets: BlockAction[] = edit && !this.host.container && isGroupable(block) && this.otherSheets.length ? [{ id: "show-on-sheet", label: "Show on sheet…", menu: true, overflow: true, expanded: this.sheetMenu?.ids.includes(block.id) ?? false }] : [];
		const more: BlockAction[] = [...comment, ...(this.readOnly ? [] : [...this.#pinAction([block]).map((a) => ({ ...a, overflow: true })), ...project, ...sheets, ...unlink])];
		switch (block.type) {
			case "mirror": {
				const view = this.mirrors.view(block);
				// An item of the workspace linked here: opened, written in and asked about as if it were the canvas's own; removing it only takes the link away.
				if (this.isLinkedItem(block)) {
					const source = view.status === "ok" ? view.block : null;
					const open = source ? this.expandLabelOf(block) : null;
					const file = source && (source.type === "image" || source.type === "file") && source.file && !source.uploading && this.host.openFile;
					const prototype = source?.type === "prototype" && this.host.prototypeHref;
					return [
						...(open ? [expand(source?.type === "note" && edit && view.status === "ok" && view.canEdit ? "Edit" : open)] : []),
						...(prototype ? [{ id: "open-prototype", label: "Open prototype", icon: "expand" } satisfies BlockAction] : []),
						...(file ? [{ id: "open-file", label: "Open in Files", icon: "folder" } satisfies BlockAction] : []),
						...(source ? [ask, ...comment, ...sheets] : []),
						...(source && !this.readOnly ? this.#pinAction([block]).map((a) => ({ ...a, overflow: true })) : []),
						...(this.readOnly ? [] : [{ id: "delete", label: "Remove from this canvas…", tone: "danger", overflow: true } satisfies BlockAction]),
					];
				}
				return [
					...(view.status === "ok" ? [{ id: "go-to-original", label: "Go to original", icon: "expand" } satisfies BlockAction, ask] : []),
					...(edit ? [block.hidden ? ({ id: "show-here", label: "Turn on on this sheet", overflow: true } satisfies BlockAction) : ({ id: "hide-here", label: "Turn off on this sheet", overflow: true } satisfies BlockAction)] : []),
					...(view.status === "ok" ? sheets : []),
					...(view.status === "ok" && !this.readOnly ? this.#pinAction([block]).map((a) => ({ ...a, overflow: true })) : []),
					...(this.readOnly ? [] : [{ id: "delete", label: "Remove from this sheet…", tone: "danger", overflow: true } satisfies BlockAction]),
				];
			}
			case "chatlog":
				return [{ id: "chat", label: "Open chat" }];
			case "report":
				return [{ id: "chat", label: "Open report" }];
			case "goal":
				// Pause, Resume and Preview are on the block itself; the bar opens its page, asks and deletes.
				return [...(this.host.goalHref ? [{ id: "open-goal", label: "Open the goal", icon: "expand" } satisfies BlockAction] : []), ask, ...more, ...del];
			case "flow":
			case "cron":
			case "insight":
			case "environment":
				// What the block stands for is edited in the Monitors view; a flow also runs from here.
				return [
					{ id: "open-monitor", label: block.type === "flow" ? "Open editor" : block.type === "environment" ? "Open environments" : "Open", icon: "expand" },
					...(block.type === "flow" && edit ? [{ id: "run-flow", label: "Run now", icon: "play" } satisfies BlockAction] : []),
					ask,
					...more,
					...del,
				];
			case "setup":
				return [];
			case "repo":
				return repoMenuActions({
					branch: block.branch,
					defaultBranch: sourcesOf(this.host.workspaceId).repo(block.repoId)?.repo.defaultBranch ?? null,
					canSwitch: !!this.host.loadBranches && !!this.host.setBranch,
					readOnly: this.readOnly,
					snapshot: !!this.host.snapshot,
					canFlag: !!this.host.setRepoReadOnly,
					repoReadOnly: this.repoReadOnly(block),
					baseline: baselineHint(testBaselines.get(this.host.workspaceId, block.repoId), Date.now()),
					ask,
					more,
				});
			case "context":
				// A frame: its name and count head the bar (`CanvasBlock`), then Fit to contents, Ungroup, "…" and Make a spec.
				return [
					...(edit ? [{ id: "fit", label: "Fit to contents" } satisfies BlockAction, { id: "ungroup", label: "Ungroup" } satisfies BlockAction, { id: "rename", label: "Rename", overflow: true } satisfies BlockAction] : []),
					{ ...ask, overflow: true },
					...more,
					...del,
					...(edit ? [{ id: "spec", label: "Make a spec", trailing: true } satisfies BlockAction] : []),
				];
			case "link":
				// Reading the page again takes the runner: not offered to a viewer or while it is away.
				return [
					expand(),
					ask,
					// The page itself, live in the block, or its card again. Stored on the block: everyone sees the same.
					...(edit ? [block.view === "web" ? ({ id: "show-card", label: "Show card", overflow: true } satisfies BlockAction) : ({ id: "show-page", label: "Show page", overflow: true } satisfies BlockAction)] : []),
					...(edit && this.host.linkPreview ? [{ id: "refresh-preview", label: "Refresh preview", overflow: true } satisfies BlockAction] : []),
					...more,
					...del,
				];
			case "image":
			case "file":
				// A block for a file can show that file where it lives, when the page has a Files view to show it in.
				return [
					expand(),
					...(block.file && !block.uploading && this.host.openFile ? [{ id: "open-file", label: "Open in Files", icon: "folder" } satisfies BlockAction] : []),
					ask,
					...(edit ? [block.preview === false ? ({ id: "preview-on", label: "Show preview", overflow: true } satisfies BlockAction) : ({ id: "preview-off", label: "Hide preview", overflow: true } satisfies BlockAction)] : []),
					...more,
					...del,
				];
			case "note":
				// A note is written in the pane beside the canvas, never on the canvas itself.
				return [expand(edit ? "Edit" : "Expand"), ask, ...more, ...del];
			case "prototype":
				// Its own actions (Refine, Create spec, Start work) are in its footer; the bar only opens, asks and deletes.
				return [{ id: "expand", label: "Open review", icon: "expand" }, ask, ...more, ...del];
			case "stat":
				// A stat is changed from its menu: the question, the query, how it is drawn, when it runs.
				return this.stats.actions(block, { ask, more, del });
			case "spec": {
				// A spec opens in its panel; the one next step (Write spec, or its project) is on the block itself.
				const project = this.specs.projectOf(block);
				return [{ id: "expand", label: "Open spec", icon: "expand" }, ask, ...(project ? [{ id: "open-project", label: "Open project", overflow: true } satisfies BlockAction] : edit && this.host.writeSpec ? [{ id: "write-spec", label: "Write spec", overflow: true } satisfies BlockAction] : []), ...more, ...del];
			}
			default:
				return [expand(), ask, ...more, ...del];
		}
	}

	/**
	 * A block's menu, from its "…" or a right-click: the entries under a heading first (a repo block's This board and
	 * On GitHub), then the quick actions, then the others, the destructive one last.
	 */
	menuActionsFor(block: Block): BlockAction[] {
		return menuOrder(this.actionsFor(block));
	}

	/**
	 * A right-click on a block: it is selected and its menu opens at the pointer (`point`, px in the board). False when
	 * the block offers nothing, so the canvas menu opens instead.
	 */
	openBlockMenuAt(blockId: string, point: Point): boolean {
		const block = this.byId.get(blockId);
		if (!block || this.menuActionsFor(block).length === 0) return false;
		if (this.selection.size !== 1 || !this.selection.has(blockId)) this.select([blockId]);
		this.canvasMenu = null;
		this.blockMenuPoint = point;
		this.blockMenu = { blockId, anchor: null };
		return true;
	}

	/** The `⋯` button of a block (a repo block's header): the block is selected and its menu hangs from the button; pressed again, it closes. */
	openBlockMenu(blockId: string, anchor: HTMLElement): void {
		if (this.blockMenu?.blockId === blockId && this.blockMenu.anchor === anchor) {
			this.blockMenu = null;
			return;
		}
		if (!this.byId.has(blockId)) return;
		if (this.selection.size !== 1 || !this.selection.has(blockId)) this.select([blockId]);
		this.canvasMenu = null;
		this.blockMenuPoint = null;
		this.blockMenu = { blockId, anchor };
	}

	/** Whether a repo block's repository is marked read-only in the workspace. */
	repoReadOnly(block: BlockOf<"repo">): boolean {
		return !!sourcesOf(this.host.workspaceId).repo(block.repoId)?.readOnly;
	}

	async setRepoReadOnly(block: BlockOf<"repo">, readOnly: boolean): Promise<void> {
		try {
			await this.host.setRepoReadOnly?.(block.repoId, readOnly);
			sourcesOf(this.host.workspaceId).refresh();
			this.host.toast(readOnly ? `${block.title} is read-only in this workspace: projects only read it, and agents leave it alone.` : `${block.title} can be changed in projects again.`);
		} catch (err) {
			this.host.toast(`That did not work. ${(err as Error)?.message ?? ""}`.trim(), "error");
		}
	}

	/** Takes a new test baseline of a repo block's repository; the block shows it running, then its result. */
	async refreshBaseline(block: BlockOf<"repo">): Promise<void> {
		try {
			await testBaselines.refresh(this.host.workspaceId, block.repoId);
			this.host.toast(`Taking the test baseline of ${block.title}: its tests run at the branch's head.`);
		} catch (err) {
			this.host.toast(`${(err as Error)?.message || "The test baseline could not be taken."}`, "error");
		}
	}

	/** Turns a file or image block's preview off (name, path, size and type only) or on again. One undo step. */
	setPreview(blockId: string, on: boolean): void {
		const block = this.byId.get(blockId);
		if (!block || (block.type !== "file" && block.type !== "image") || (block.preview !== false) === on) return;
		this.#edit((doc) => void updateBlock(doc, blockId, { preview: on ? undefined : false } as Partial<Block>, this.#origin), on ? "show preview" : "hide preview");
	}

	/** The view a viewer picked on a code block: they cannot write it to the document, so it is theirs alone, until the page is left. */
	readonly #codeViews = new SvelteMap<string, "preview" | "raw">();

	/** Whether a code block shows its file rendered (Markdown, JSON) or as text. */
	codeView(block: BlockOf<"code">): "preview" | "raw" {
		return this.#codeViews.get(block.id) ?? block.view ?? "preview";
	}

	/** The "View" / "Raw" tabs of a code block. One undo step; a viewer's choice stays in their own tab. */
	setCodeView(blockId: string, view: "preview" | "raw"): void {
		const block = this.byId.get(blockId);
		if (block?.type !== "code" || this.codeView(block) === view) return;
		if (this.readOnly) return void this.#codeViews.set(blockId, view);
		this.#codeViews.delete(blockId);
		this.#edit((doc) => void updateBlock(doc, blockId, { view: view === "raw" ? "raw" : undefined } as Partial<Block>, this.#origin), view === "raw" ? "show raw" : "show preview");
	}

	runAction(blockId: string, action: string, anchor?: HTMLElement): void {
		const block = this.byId.get(blockId);
		if (!block) return;
		// A stat's own entries; its "Show as" and "Refresh" menus hang where the block's menu was.
		const from = anchor ?? this.blockMenu?.anchor;
		const menuButton = this.blockMenu?.anchor ?? null;
		if (action !== "more" && action !== "link" && action !== "show-on-sheet") this.blockMenu = null;
		if (block.type === "stat" && this.stats.runAction(block, action, from)) return;
		switch (action) {
			case "more":
				this.blockMenu = this.blockMenu?.blockId === blockId || !anchor ? null : { blockId, anchor };
				return;
			case "comment": {
				const at = anchor ?? this.blockMenu?.anchor;
				this.blockMenu = null;
				if (at) this.comments.show(blockId, at);
				return;
			}
			case "preview-on":
			case "preview-off":
				return this.setPreview(blockId, action === "preview-on");
			case "refresh-baseline":
				if (block.type === "repo") void this.refreshBaseline(block);
				return;
			case "read-only":
			case "allow-edits":
				if (block.type === "repo") void this.setRepoReadOnly(block, action === "read-only");
				return;
			case "link": {
				// From the block menu the project menu hangs where that menu was.
				const at = anchor ?? this.blockMenu?.anchor;
				if (at) this.openProjectMenu([blockId], at, "block");
				this.blockMenu = null;
				return;
			}
			case "take":
				return this.askTake([blockId]);
			case "pulls":
			case "branches":
				if (block.type === "repo") this.repoWindow = { blockId, kind: action };
				return;
			case "branch-reads":
				if (block.type === "repo") this.repoBranchPanel = { blockId, anchor: from ?? null, point: !menuButton };
				return;
			case "open-github":
				if (block.type === "repo") window.open(`https://github.com/${sourcesOf(this.host.workspaceId).repo(block.repoId)?.repo.fullName ?? block.title}`, "_blank", "noopener");
				return;
			case "new-project":
				// The create-project dialog, with the repo block as its context.
				if (block.type === "repo" && !this.readOnly) this.host.createSpec([block]);
				return;
			case "show-on-sheet": {
				const at = anchor ?? this.blockMenu?.anchor;
				if (at) this.openSheetMenu([blockId], at);
				this.blockMenu = null;
				return;
			}
			case "hide-here":
			case "show-here":
				return this.setMirrorHidden(blockId, action === "hide-here");
			case "open-prototype": {
				const source = this.linkedSource(block);
				if (source?.type === "prototype") this.#openPrototype(source.id);
				return;
			}
			case "go-to-original":
				if (block.type === "mirror") {
					const sheet = this.mirrors.sheetOf(block.source.doc);
					if (sheet) this.host.openSheet?.(sheet.id, block.source.block);
				}
				return;
			case "expand":
			case "explore":
				return this.expand(blockId);
			case "ask":
				return this.host.askAbout([blockId]);
			case "open-file": {
				const file = block.type === "mirror" ? this.linkedSource(block) : block;
				if ((file?.type === "image" || file?.type === "file") && file.file) this.host.openFile?.(file.file);
				return;
			}
			case "show-page":
			case "show-card":
				return this.setLinkView(blockId, action === "show-page" ? "web" : "card");
			case "refresh-preview":
				// Asked for by hand, so a page with nothing to show is said; a preview that arrives on its own never is.
				if (this.previewing.has(blockId)) return;
				return void this.previewLink(blockId).then((read) => {
					if (!read) this.host.toast("That page has no preview to show right now.");
				});
			case "delete":
				return this.askDelete([blockId]);
			case "pin":
			case "unpin":
				return this.setPinned([blockId], action === "pin");
			case "rename":
				return this.startRenaming(blockId);
			case "ungroup":
				return void this.ungroup(blockId);
			case "fit":
				return this.fitFrame(blockId);
			case "spec":
				// On a board: a spec block next to the frame, linked to it. A project's canvas has no spec blocks.
				return this.host.container ? this.host.createSpec([block]) : void this.specs.createFrom([block]);
			case "unlink":
				this.select([]);
				return void this.host.unlinkBlock?.(blockId).then(
					() => this.host.toast("Unlinked. The block stays on the workspace canvas."),
					(err) => this.host.toast(err instanceof Error ? err.message : "The block could not be unlinked.", "error"),
				);
			case "chat":
				return this.#openContainerOf(block);
			case "open-monitor":
				if (isMonitorBlock(block)) this.monitors.open(block);
				return;
			case "open-goal":
				if (block.type === "goal") this.openGoal(block.goalId);
				return;
			case "run-flow":
				if (block.type === "flow") void this.monitors.run(block);
				return;
			case "write-spec":
				if (block.type === "spec") this.host.writeSpec?.(block, this.specs.linksOf(block.id));
				return;
			case "open-project": {
				const project = block.type === "spec" ? this.specs.projectOf(block) : null;
				if (project) this.host.openContainer(project.id, project.slug);
				return;
			}
		}
	}

	/** Opens the project a chat log belongs to, while it is among the open ones. */
	#openContainerOf(block: Block): void {
		if (block.type !== "chatlog" && block.type !== "report") return;
		const project = (this.host.projects ?? []).find((candidate) => candidate.id === block.containerId);
		if (project) this.host.openContainer(project.id, project.slug);
		else if (block.type === "report") this.host.toast("That project is closed. Its report stays in this block.");
		else this.host.toast(this.host.chatLog?.(block.containerId)?.deleted === false ? "That project is closed. Reopen it from the sidebar to open its chat." : "That project was deleted. Its chat log is all that is left.");
	}

	/**
	 * What the expand button on a block says, or null for a block a double-click does not open (a frame, whose
	 * double-click names it; a stat, a setup card or a mirror, which show all they have).
	 */
	expandLabelOf(block: Block): string | null {
		switch (block.type) {
			case "mirror": {
				// A linked item opens as what it shows; a mirror of another sheet's block shows all it has.
				const source = this.linkedSource(block);
				return source && LINKED_EXPANDABLE.has(source.type) ? this.expandLabelOf(source) : null;
			}
			case "note":
			case "prototype":
			case "image":
			case "file":
				return "Expand";
			case "spec":
				return "Open spec";
			case "link":
				return block.view === "web" ? "Expand" : "Open link";
			case "repo":
			case "code":
				return "Open in explorer";
			case "chatlog":
				return "Open chat";
			case "report":
				return "Open report";
			case "goal":
				return this.host.goalHref ? "Open the goal" : null;
			case "flow":
			case "cron":
			case "insight":
			case "environment":
				return "Open";
			default:
				return null;
		}
	}

	/** What a double-click on a block does. */
	activate(blockId: string): void {
		const block = this.byId.get(blockId);
		if (!block) return;
		switch (block.type) {
			case "mirror": {
				const source = this.linkedSource(block);
				if (source?.type === "prototype") return this.#openPrototype(source.id);
				if (source?.type === "link" && source.view !== "web") return this.openLink(source.url);
				if (source && LINKED_EXPANDABLE.has(source.type)) return this.expand(blockId);
				return;
			}
			case "note":
				return this.expand(blockId);
			case "spec":
				return this.specs.open(blockId);
			case "prototype":
				return this.expand(blockId);
			case "link":
				// A page shown in the block opens larger beside the canvas; a card opens its address in a new tab.
				return block.view === "web" ? this.expand(blockId) : this.openLink(block.url);
			case "repo":
			case "code":
				return this.openRepo(blockId);
			// A file shows its preview whole; the expanded view has its download.
			case "image":
			case "file":
				return this.expand(blockId);
			// A frame's blocks are on the canvas: a double-click on the frame names it.
			case "context":
				return this.startRenaming(blockId);
			case "chatlog":
			case "report":
				return this.#openContainerOf(block);
			case "flow":
			case "cron":
			case "insight":
			case "environment":
				return this.monitors.open(block);
			case "goal":
				return this.openGoal(block.goalId);
		}
	}

	/** A prototype linked here opens on its own page, where it is reviewed. */
	#openPrototype(blockId: string): void {
		const href = this.host.prototypeHref?.(blockId);
		if (href) void goto(href);
	}

	/** "Open the goal" on a goal block: the goal's own page. */
	openGoal(goalId: string): void {
		const href = this.host.goalHref?.(goalId);
		if (href) void goto(href);
	}

	/**
	 * "Show page" / "Show card" on a link block: the page itself, live in a frame the size of the block, or its card.
	 * A page opens at a size that shows something of it, brought into view; its card goes back to being as tall as
	 * its text. One undo step. Whether the site allows frames is asked of its preview, when no preview said so yet.
	 */
	setLinkView(blockId: string, view: "card" | "web"): void {
		const block = this.byId.get(blockId);
		if (this.readOnly || block?.type !== "link" || (block.view ?? "card") === view) return;
		const patch: Partial<BlockOf<"link">> =
			view === "web" ? { view, w: Math.max(block.w, WEB_VIEW_SIZE.w), h: Math.max(block.h ?? 0, WEB_VIEW_SIZE.h) } : { view: undefined, h: undefined };
		// The page takes more room than its card did. Where that would lie over its neighbours (which could then not be
		// pressed), the block goes to the free place nearest to where it is; with room around it, it stays.
		const spot = view === "web" && !block.parent ? this.#spot(patch.w ?? block.w, patch.h ?? WEB_VIEW_SIZE.h, undefined, { x: block.x, y: block.y }, new Set([blockId])) : null;
		if (spot && (spot.x !== block.x || spot.y !== block.y)) Object.assign(patch, spot);
		if (!this.#edit((doc) => void updateBlock(doc, blockId, patch as Partial<Block>, this.#origin), view === "web" ? "show page" : "show card")) return;
		if (view !== "web") return;
		// What it took is brought into view.
		if (!block.parent) this.#reveal({ x: spot?.x ?? block.x, y: spot?.y ?? block.y, w: patch.w ?? block.w, h: patch.h ?? WEB_VIEW_SIZE.h });
		if (block.frameable === undefined) void this.previewLink(blockId);
	}

	/** Where a link block's page view points, or the notice it shows instead (see `frameTarget`). */
	frameOf(block: BlockOf<"link">): { src?: string; notice?: string } {
		const target = frameTarget(block, { app: typeof location === "undefined" ? "" : location.origin, api: API_URL });
		return "src" in target ? { src: target.src } : { notice: FRAME_NOTICE[target.reason] };
	}

	/** Bumped by "Reload" in the expanded page view: its frame loads the page again. */
	frameReload = $state(0);

	/**
	 * Whether the page in a link block takes the pointer. Only the one block selected on its own, in Select mode,
	 * once no press on the canvas is under way (nothing dragged, resized, panned or lassoed); otherwise a cover over
	 * the frame keeps every press for the canvas, as embeds on whiteboards do.
	 */
	webInteractive(block: Block): boolean {
		return this.selection.size === 1 && this.selection.has(block.id) && this.mode === "select" && !this.spaceHeld && !this.pressing && !this.drag && !this.resizing && !this.marquee;
	}

	/** Opens a link block's address in a new tab. Only web addresses are followed. */
	openLink(url: string): void {
		const safe = normalizeUrl(url);
		if (!safe) return this.host.toast("That link is not a web address.", "error");
		window.open(safe, "_blank", "noopener,noreferrer");
	}

	download(block: BlockOf<"file">): void {
		if (!block.file || block.uploading) return;
		saveFile(this.host.fileUrl(block.file), block.title);
	}

	// ── Selection, modes, editing ──────────────────────────────────────────

	select(ids: Iterable<string>): void {
		// A screen of a prototype picked as chat context travels as `<block>#<screen>`: the block is what is selected.
		const screens = [...this.prototypes.picked.entries()];
		const next = new Set(this.prototypes.adopt(ids));
		if (next.size === this.selection.size && [...next].every((id) => this.selection.has(id))) {
			// The same blocks, but other screens of a prototype among them: the chat's context changed all the same.
			const now = this.prototypes.picked;
			if (screens.length !== now.size || screens.some(([id, set]) => now.get(id) !== set)) this.announceSelection();
			return;
		}
		this.selection = next;
		this.announceSelection();
		this.#presence();
	}

	/** Tells the page what is selected, for the chat's context: a prototype with screens picked stands as those screens. */
	announceSelection(): void {
		this.host.selectionChanged(this.prototypes.contextBlocks(this.selectedBlocks));
	}

	toggle(id: string): void {
		const next = new Set(this.selection);
		if (!next.delete(id)) next.add(id);
		this.select(next);
	}

	selectAll(): void {
		this.select(this.topLevel.map((block) => block.id));
	}

	setMode(mode: CanvasMode): void {
		this.mode = mode;
	}

	/**
	 * Opens a block in the pane beside the canvas (full screen on a narrow one): a note to be written in, a picture,
	 * a file, a link. The canvas stays usable beside it. The block is selected. A frame does not open: its blocks are on the canvas.
	 */
	expand(blockId: string): void {
		const block = this.byId.get(blockId);
		if (!block) return;
		if (block.type === "repo" || block.type === "code") return this.openRepo(blockId);
		if (block.type === "setup" || block.type === "chatlog" || block.type === "container" || block.type === "context") return;
		// A linked item opens as what it shows (see `expandedItem`); other mirrors show all they have.
		if (block.type === "mirror") {
			const source = this.linkedSource(block);
			if (!source || !LINKED_EXPANDABLE.has(source.type)) return;
		}
		// A spec opens in its own panel, with its links and its actions.
		if (block.type === "spec") {
			this.prototypes.close();
			this.select([blockId]);
			return this.specs.open(blockId);
		}
		// A prototype opens into its review, over the board.
		if (block.type === "prototype") {
			if (!this.selection.has(blockId)) this.select([blockId]);
			return this.prototypes.open(blockId);
		}
		this.specs.close();
		this.prototypes.close();
		this.select([blockId]);
		this.expandedId = blockId;
		this.expandedFocus = null;
		this.expandZoom = 1;
		this.focusTitle = null;
	}

	/** Opens the repository explorer in the expand overlay: on the repo, or from a code block on that file and its lines. */
	openRepo(blockId: string): void {
		const block = this.byId.get(blockId);
		const repo = block?.type === "code" ? this.byId.get(block.repoBlockId) : block;
		// An excerpt a project's agent made has no repo block: its file opens in the Files view of that checkout.
		if (repo?.type !== "repo" && block?.type === "code" && block.repo) {
			const target = this.host.repoFile?.(block.repo, block.path, block.from);
			if (target) void goto(target.href);
			return;
		}
		if (repo?.type !== "repo") return;
		this.select([repo.id]);
		this.expandedId = repo.id;
		this.expandedFocus = block?.type === "code" ? { path: block.path, from: block.from, to: block.to } : null;
	}

	/** The explorer changed a repo block's highlights. */
	setHighlights(repoBlockId: string, highlights: BlockOf<"repo">["highlights"]): void {
		if (this.byId.get(repoBlockId)?.type !== "repo") return;
		this.#edit((doc) => void updateBlock(doc, repoBlockId, { highlights } as Partial<Block>, this.#origin), "highlight");
	}

	/** "Extract to canvas": a read-only code block for a file (or some of its lines) beside its repo block. */
	extractCode(repoBlockId: string, excerpt: { path: string; from?: number; to?: number }): Block | null {
		const repo = this.byId.get(repoBlockId);
		if (repo?.type !== "repo") return null;
		const rect = this.rectOf(repo);
		const spot = this.#spot(DEFAULT_WIDTH.code, ESTIMATED_HEIGHT.code, undefined, { x: rect.x + rect.w + 40, y: rect.y + 20 });
		let block: Block | null = null;
		this.#edit((doc) => {
			block = addBlock(doc, { type: "code", x: spot.x, y: spot.y, repoBlockId: repo.id, repoId: repo.repoId, path: excerpt.path, from: excerpt.from, to: excerpt.to, ...this.#author }, this.#origin);
		}, "extract");
		if (!block) return null;
		this.select([(block as Block).id]);
		this.#reveal({ x: spot.x, y: spot.y, w: DEFAULT_WIDTH.code, h: ESTIMATED_HEIGHT.code });
		this.host.toast(`Extracted ${excerpt.path.split("/").pop()}, read-only`);
		return block;
	}

	/**
	 * "/" → Code from a repository in a board's doc: a read-only code block for a file (or some of its lines) of a
	 * mounted repository, beside its repo block when the board has one. The same excerpt already on the board is
	 * reused. Not selected or brought into view: the doc places it.
	 */
	addCode(repo: { repoId: string; slug: string }, excerpt: { path: string; from?: number; to?: number }): Block | null {
		const anchor = this.repoBlock(repo.repoId);
		const same = this.blocks.find((block) => block.type === "code" && !block.archived && block.repoId === repo.repoId && block.path === excerpt.path && block.from === excerpt.from && block.to === excerpt.to);
		if (same) return same;
		const rect = anchor ? this.rectOf(anchor) : null;
		const spot = this.#spot(DEFAULT_WIDTH.code, ESTIMATED_HEIGHT.code, undefined, rect ? { x: rect.x + rect.w + 40, y: rect.y + 20 } : undefined);
		let block: Block | null = null;
		this.#edit((doc) => {
			block = addBlock(doc, { type: "code", x: spot.x, y: spot.y, repoBlockId: anchor?.id ?? "", repoId: repo.repoId, ...(anchor ? {} : { repo: repo.slug }), path: excerpt.path, from: excerpt.from, to: excerpt.to, ...this.#author }, this.#origin);
		}, "add code");
		return block;
	}

	/** Pans just far enough for a box (canvas coordinates) to be on screen, clear of the controls along the edges. */
	#reveal(rect: Rect): void {
		const clear = this.#clearView;
		const zoom = this.viewport.zoom;
		const left = clear.x;
		const right = clear.x + clear.w;
		const top = clear.y;
		const bottom = clear.y + clear.h;
		// The far edge first, then the near one: a box larger than the view shows its top-left corner.
		let dx = Math.min(0, right - (rect.x + rect.w));
		let dy = Math.min(0, bottom - (rect.y + rect.h));
		if (rect.x + dx < left) dx = left - rect.x;
		if (rect.y + dy < top) dy = top - rect.y;
		if (dx || dy) this.viewport = { ...this.viewport, x: this.viewport.x + dx * zoom, y: this.viewport.y + dy * zoom };
	}

	zoomExpanded(delta: number): void {
		this.expandZoom = Math.min(3, Math.max(0.5, this.expandZoom + delta));
	}

	collapse(): void {
		this.expandedId = null;
		this.expandedFocus = null;
		this.focusTitle = null;
	}

	// ── Viewport ───────────────────────────────────────────────────────────

	setSize(w: number, h: number): void {
		if (w === this.size.w && h === this.size.h) return;
		const first = this.size.w === 0 && w > 0;
		this.size = { w, h };
		// On a narrow screen the controls span the top edge: start with the first blocks (and their action bar) below them.
		if (first && w < NARROW_PX && this.viewport.x === 0 && this.viewport.y === 0 && this.viewport.zoom === 1) this.viewport = { x: -24, y: 48, zoom: 1 };
		this.#placeInitial();
	}

	get center(): Point {
		return { x: (this.size.w || 800) / 2, y: (this.size.h || 600) / 2 };
	}

	panTo(x: number, y: number): void {
		this.viewport = { ...this.viewport, x, y };
	}

	panBy(dx: number, dy: number): void {
		this.panTo(this.viewport.x + dx, this.viewport.y + dy);
	}

	/** Zooms by `factor` keeping the canvas point under `about` (screen px) still. */
	zoomAt(about: Point, factor: number): void {
		this.viewport = zoomAbout(this.viewport, this.viewport.zoom * factor, about);
	}

	zoomIn(): void {
		const next = ZOOM_STEPS.find((step) => step > this.viewport.zoom + 0.001) ?? this.viewport.zoom;
		this.viewport = zoomAbout(this.viewport, next, this.center);
	}

	zoomOut(): void {
		const next = [...ZOOM_STEPS].reverse().find((step) => step < this.viewport.zoom - 0.001) ?? this.viewport.zoom;
		this.viewport = zoomAbout(this.viewport, next, this.center);
	}

	resetZoom(): void {
		this.viewport = zoomAbout(this.viewport, 1, this.center);
	}

	/** Screen px along the right edge that a panel over the canvas covers (the project's spec.md): Fit keeps blocks out of it. */
	coverRight = $state(0);

	/** Shows every block, zooming out as far as needed (never in past 100%). */
	fit(): void {
		const rects = this.topLevel.map((block) => this.rectOf(block));
		if (rects.length === 0) {
			this.viewport = { x: 0, y: 0, zoom: 1 };
			return;
		}
		const left = Math.min(...rects.map((r) => r.x));
		const top = Math.min(...rects.map((r) => r.y));
		const right = Math.max(...rects.map((r) => r.x + r.w));
		const bottom = Math.max(...rects.map((r) => r.y + r.h));
		const { h } = this.size;
		// Beside a panel over the canvas, unless that would leave too little room to show anything.
		const covered = this.coverRight;
		const w = this.size.w - covered >= 320 ? this.size.w - covered : this.size.w;
		// Room for the mode switch above and the toolbars below.
		const padX = 40;
		const padTop = 64;
		const padBottom = 84;
		const zoom = clampZoom(Math.min(1, (w - padX * 2) / Math.max(1, right - left), (h - padTop - padBottom) / Math.max(1, bottom - top)));
		this.viewport = {
			zoom,
			x: padX + (w - padX * 2 - (right - left) * zoom) / 2 - left * zoom,
			y: padTop + (h - padTop - padBottom - (bottom - top) * zoom) / 2 - top * zoom,
		};
	}

	/**
	 * Centres the block nearest the middle of the view, at the same zoom, or zoomed out just enough for it to fit
	 * (never past the smallest zoom). Selects nothing and changes no block: the view is not part of the document.
	 */
	goToNearest(): void {
		const rects = this.topLevel.map((block) => this.rectOf(block));
		const clear = this.#clearView;
		const index = nearestRect({ x: clear.x + clear.w / 2, y: clear.y + clear.h / 2 }, rects);
		const rect = rects[index];
		if (!rect) return;
		const current = this.viewport.zoom;
		// The clear area in screen px, which stays the same at any zoom.
		const areaW = clear.w * current;
		const areaH = clear.h * current;
		const zoom = clampZoom(Math.min(current, areaW / Math.max(1, rect.w), areaH / Math.max(1, rect.h)));
		this.viewport = {
			zoom,
			x: CLEAR.side + areaW / 2 - (rect.x + rect.w / 2) * zoom,
			y: CLEAR.top + areaH / 2 - (rect.y + rect.h / 2) * zoom,
		};
	}

	toCanvas(screen: Point): Point {
		return toCanvas(this.viewport, screen);
	}

	/**
	 * Where a new block goes. At `at` when a point was given (a drop, a paste
	 * under the pointer). Otherwise by the canvas's layout: in its order
	 * (`grid`, `column`, …), or the free place nearest the middle of the view
	 * (or nearest `near`), so new blocks never pile up on each other.
	 */
	#spot(width: number, height: number, at?: Point, near?: Point, without?: ReadonlySet<string>): Point {
		if (at) return freeSpot(this.blocks, at.x, at.y);
		// The same search the runner places an agent's blocks with (`placeNew`), with the heights as drawn here.
		const measure = (block: Block) => this.rectOf(block).h;
		if (this.layout !== "free" && !near) return placeNew(this.blocks, width, height, this.layout, { measure, without, gap: 20 });
		const view = this.view;
		const zoom = this.viewport.zoom;
		const wanted = near ?? { x: view.x + (view.w - width) / 2, y: view.y + (view.h - height) / 2 - 20 / zoom };
		return placeNew(this.blocks, width, height, "free", { near: wanted, measure, without, gap: 20 });
	}

	// ── Adding blocks ──────────────────────────────────────────────────────

	#add(input: NewBlock, at?: Point, label = "add"): Block | null {
		let block: Block | null = null;
		const estimate = input.type === "link" && this.host.linkPreview ? LINK_PREVIEW_HEIGHT : ESTIMATED_HEIGHT[input.type];
		const spot = this.#spot(input.w ?? DEFAULT_WIDTH[input.type], input.h ?? DEFAULT_HEIGHT[input.type] ?? estimate, at);
		const ok = this.#edit((doc) => {
			block = addBlock(doc, { ...input, x: spot.x, y: spot.y, ...this.#author } as NewBlock, this.#origin);
		}, label);
		if (!ok || !block) return null;
		this.select([(block as Block).id]);
		// The nearest free place can be past the edge of a crowded view: a block that was not put at a point is brought
		// into view, with the room its action bar takes above it.
		if (!at && !(block as Block).parent && this.size.w > 0) this.#reveal(this.rectOf(block));
		return block;
	}

	// ── Gathering into the workspace ───────────────────────────────────────

	/** The library this canvas's document gathers into (`host.gathersInto`), or null. */
	get #gathersInto(): string | null {
		return this.host.gathersInto?.(this.host.docId) ?? null;
	}

	/** What this canvas makes in the workspace's library: no undo here tracks it, so Undo takes back only the link. */
	readonly #libraryOrigin = { canvas: "gather" };

	/**
	 * This canvas gathers what is added to it into the workspace's library (`host.gathersInto`) and links it: a note,
	 * a file or a link made here is the workspace's, shown here as a mirror, as a file dropped on a doc is the
	 * workspace's and placed in the doc.
	 */
	get gathers(): boolean {
		const library = this.#gathersInto;
		return !!library && library !== this.host.docId;
	}

	/** The library, in sync, while this canvas may change things; null otherwise (blocks are then made on the canvas itself). */
	get #library(): { docId: string; doc: Y.Doc } | null {
		const docId = this.#gathersInto;
		if (!docId || !this.gathers || this.readOnly) return null;
		const synced = this.mirrors.synced(docId);
		return synced ? { docId, doc: synced.doc } : null;
	}

	/** What a linked item shows, once its library has it; null for any other block, or while it loads or is gone. */
	linkedSource(block: Block): Block | null {
		if (block.type !== "mirror" || !this.isLinkedItem(block)) return null;
		const view = this.mirrors.view(block);
		return view.status === "ok" ? view.block : null;
	}

	/** A mirror here that links an item of the workspace's library: the canvas shows it as its own, without "From …". */
	isLinkedItem(block: Block): boolean {
		return block.type === "mirror" && !!this.#gathersInto && block.source.doc === this.#gathersInto;
	}

	/**
	 * Makes each item in the workspace's library and links it here, at `at`, as wide as the item. A note gets its
	 * text (`note`, Markdown; empty starts as an empty note). The links are one undo step on this canvas; the items
	 * stay in the workspace. Null when the library cannot take them right now.
	 */
	#gather(items: { input: NewBlock; at: Point; note?: string }[], label: string): { links: string[]; made: Block[] } | null {
		const library = this.#library;
		if (!library || items.length === 0) return null;
		const author = this.#author;
		const made: Block[] = [];
		library.doc.transact(() => {
			for (const item of items) {
				const spot = emptySpot(readBlocks(library.doc), item.input.w ?? DEFAULT_WIDTH[item.input.type], ESTIMATED_HEIGHT[item.input.type]);
				const block = addBlock(library.doc, { ...item.input, x: spot.x, y: spot.y, ...author } as NewBlock, this.#libraryOrigin);
				if (item.note !== undefined) {
					const fragment = library.doc.getXmlFragment(noteFragmentName(block.id));
					if (isEmptyNote(item.note)) applyNodeToFragment(fragment, emptyNoteNode(), this.#libraryOrigin);
					else applyMarkdownToFragment(fragment, item.note, this.#libraryOrigin);
				}
				made.push(block);
			}
		}, this.#libraryOrigin);
		const links: string[] = [];
		this.#edit((doc) => {
			made.forEach((block, i) => {
				const at = items[i]!.at;
				links.push(addBlock(doc, { type: "mirror", x: at.x, y: at.y, w: block.w, source: { doc: library.docId, block: block.id }, ...author }, this.#origin).id);
			});
		}, label);
		return { links, made };
	}

	/** Links items the workspace already has (blocks of its library) here, side by side from `at` or a free place. One undo step. */
	linkItems(blockIds: string[], at?: Point): string[] {
		const docId = this.#gathersInto;
		const library = this.#library;
		if (!docId || !library || this.readOnly) {
			if (this.readOnly) this.refused();
			return [];
		}
		const author = this.#author;
		const links: string[] = [];
		let offset = 0;
		this.#edit((doc) => {
			for (const id of blockIds) {
				const source = getBlock(library.doc, id);
				if (!source || source.type === "mirror") continue;
				const w = source.w || DEFAULT_WIDTH[source.type];
				const spot = at ? freeSpot(this.blocks, at.x + offset, at.y + offset) : this.#spot(w, source.h ?? ESTIMATED_HEIGHT[source.type]);
				offset += 28;
				const link = addBlock(doc, { type: "mirror", x: spot.x, y: spot.y, w, ...(source.h ? { h: source.h } : {}), source: { doc: docId, block: id }, ...author }, this.#origin);
				// Taken up by the next free place: several items do not land on each other.
				this.blocks = [...this.blocks, link];
				links.push(link.id);
			}
		}, blockIds.length === 1 ? "add from the workspace" : `add ${blockIds.length} from the workspace`);
		if (links.length) this.select(links);
		return links;
	}

	/** The items of the workspace's library this canvas links already, by the library block's id. */
	get linkedItemIds(): ReadonlySet<string> {
		return new Set(this.#allBlocks.flatMap((block) => (block.type === "mirror" && this.isLinkedItem(block) ? [block.source.block] : [])));
	}

	/** The library's blocks, for "From the workspace": what can be linked here. Empty while it loads or when this canvas does not gather. */
	get libraryBlocks(): Block[] {
		const docId = this.#gathersInto;
		const synced = docId && this.gathers ? this.mirrors.synced(docId) : null;
		return synced ? readBlocks(synced.doc) : [];
	}

	/** The workspace's library has arrived, so "From the workspace" lists all of it. */
	get libraryReady(): boolean {
		const docId = this.#gathersInto;
		return !!docId && !!this.mirrors.synced(docId);
	}

	/** The title of a library block, a note's from its text. */
	libraryTitle(block: Block): string {
		const docId = this.#gathersInto;
		const synced = docId ? this.mirrors.synced(docId) : null;
		if (block.type !== "note" || !synced) return blockTitle(block);
		try {
			// Its first line as text, as a note's title reads on the canvas (no Markdown marks).
			return docText(fragmentToNode(synced.doc.getXmlFragment(noteFragmentName(block.id))))[0] || plainLine(block.title) || "Note";
		} catch {
			return plainLine(block.title) || "Note";
		}
	}

	/** Reads a link's page for a link made in the library, as `previewLink` does for one made here. */
	async #previewInLibrary(blockId: string): Promise<void> {
		const library = this.#library;
		const block = library ? getBlock(library.doc, blockId) : null;
		const url = block?.type === "link" ? normalizeUrl(block.url) : null;
		if (!library || !url || block?.type !== "link" || !this.host.linkPreview) return;
		let preview: LinkPreviewInfo | null = null;
		try {
			preview = await this.host.linkPreview(url);
		} catch {
			// The same as a page with nothing to show.
		}
		const current = getBlock(library.doc, blockId);
		if (!preview || current?.type !== "link" || current.url !== block.url) return;
		const patch = previewPatch(current, preview);
		if (patch) updateBlock(library.doc, blockId, patch as Partial<Block>, this.#libraryOrigin);
	}

	/** Uploads a file into a block made in the library; one that fails goes, with its links here. */
	async #uploadInto(library: Y.Doc, blockId: string, file: File): Promise<void> {
		try {
			const result = await this.host.upload(file, (fraction) => this.uploads.set(blockId, fraction));
			updateBlock(library, blockId, { file: result.path, size: result.size, uploading: undefined } as Partial<Block>, this.#libraryOrigin);
		} catch (err) {
			deleteBlocks(library, [blockId], this.#libraryOrigin);
			const links = readBlocks(this.doc).filter((block) => block.type === "mirror" && block.source.block === blockId).map((block) => block.id);
			if (links.length) this.doc.transact(() => void deleteBlocks(this.doc, links, "upload"), "upload");
			this.host.toast(`${file.name || "The file"} could not be uploaded. ${(err as Error)?.message ?? ""}`.trim(), "error");
		} finally {
			this.uploads.delete(blockId);
		}
	}

	/**
	 * Notes this person just made from here and left empty, among links about to be removed: they go from the library
	 * too, so an empty note added and deleted again leaves nothing behind. Anything with text stays in the workspace.
	 */
	#blankNotesOf(ids: string[]): string[] {
		const library = this.#library;
		if (!library) return [];
		return ids.flatMap((id) => {
			const block = this.byId.get(id);
			if (block?.type !== "mirror" || !this.isLinkedItem(block)) return [];
			const source = getBlock(library.doc, block.source.block);
			if (source?.type !== "note" || source.byId !== this.host.user.id) return [];
			return isEmptyNote(fragmentToMarkdown(library.doc.getXmlFragment(noteFragmentName(source.id)))) ? [source.id] : [];
		});
	}

	/**
	 * Adds a note. With no text it starts as an empty title and an empty line ("Title", "Write something…" show in
	 * them) and opens to be written in, the caret in the title.
	 */
	addNote(at?: Point, markdown = ""): Block | null {
		if (this.readOnly) {
			this.refused();
			return null;
		}
		const id = newId("blk");
		const fragment = this.#scope(id);
		const empty = isEmptyNote(markdown);
		const spot = this.#spot(DEFAULT_WIDTH.note, empty ? EMPTY_NOTE_HEIGHT : ESTIMATED_HEIGHT.note, at);
		// On a canvas that gathers, the note is the workspace's and is linked here.
		const linked = this.#gather([{ input: { type: "note", x: 0, y: 0, title: titleFromMarkdown(markdown, "") } as NewBlock, at: spot, note: markdown }], "add note");
		if (linked) {
			const link = linked.links[0]!;
			this.select([link]);
			if (empty) {
				this.expand(link);
				this.focusTitle = link;
			}
			return getBlock(this.doc, link);
		}
		let block: Block | null = null;
		this.#edit((doc) => {
			block = addBlock(doc, { type: "note", id, x: spot.x, y: spot.y, title: titleFromMarkdown(markdown, ""), ...this.#author }, this.#origin);
			if (empty) applyNodeToFragment(fragment, emptyNoteNode(), this.#origin);
			else applyMarkdownToFragment(fragment, markdown, this.#origin);
		}, "add note");
		if (!block) return null;
		this.select([id]);
		if (empty) {
			this.expand(id);
			this.focusTitle = id;
		}
		return block;
	}

	/**
	 * Things dragged onto the canvas (a sidebar row, a Files row, a chat tab): each becomes the block its kind says
	 * (`becomes.canvasBlock`), at `at` and side by side. What becomes no block is said once. True when any landed.
	 */
	addDropped(items: readonly DragItem[], at?: Point): boolean {
		if (this.readOnly) return (this.refused(), false);
		let landed = 0;
		let skipped = 0;
		for (const item of items) {
			const draft = canvasBlockOf(item);
			const spot = at ? { x: at.x + landed * 24, y: at.y + landed * 24 } : undefined;
			const ok = !draft ? false : draft.type === "link" ? this.addLink(String(draft.fields.url), typeof draft.fields.title === "string" ? draft.fields.title : undefined, spot) : draft.type === "file" || draft.type === "image" ? !!this.addFileBlock({ path: String(draft.fields.file), image: draft.type === "image" }, spot) : !!this.#add({ type: draft.type, x: 0, y: 0, ...draft.fields } as NewBlock, spot, `add ${draft.type}`);
			if (ok) landed++;
			else skipped++;
		}
		if (skipped) this.host.toast(landed ? `${skipped} of them cannot be placed on a canvas.` : items.length === 1 ? `${items[0]!.label || "That"} cannot be placed on a canvas.` : "These cannot be placed on a canvas.");
		return landed > 0;
	}

	/** Adds a link block. Returns false (after a toast) when `url` is not a web address. */
	addLink(url: string, title?: string, at?: Point): boolean {
		const href = normalizeUrl(url);
		if (!href) {
			this.host.toast("Enter a web address, like figma.com/file/…", "error");
			return false;
		}
		const input = { type: "link", x: 0, y: 0, url: href, title: title?.trim() || displayUrl(href) } as const;
		if (this.gathers && !this.readOnly) {
			const spot = this.#spot(DEFAULT_WIDTH.link, this.host.linkPreview ? LINK_PREVIEW_HEIGHT : ESTIMATED_HEIGHT.link, at);
			const linked = this.#gather([{ input, at: spot }], "add link");
			if (linked) {
				this.select(linked.links);
				void this.#previewInLibrary(linked.made[0]!.id);
				return true;
			}
		}
		const block = this.#add(input, at, "add link");
		if (block) void this.previewLink(block.id, true);
		return block !== null;
	}

	/**
	 * Reads what a link block's page says about itself (in the workspace's box, through the host) and writes it onto
	 * the block: its description, picture and site, and its title when the person did not type one. One change to
	 * the document, made as this person's own edit. `made`: the block was just created by this person; the preview
	 * then joins the undo step that made it, so one Undo takes the block away. Asked for later ("Refresh preview"),
	 * it is a step of its own.
	 *
	 * Nothing is fetched on a canvas that cannot be edited (a viewer, the runner offline, the stored copy), and a
	 * page that cannot be read leaves the block as it is: it is asked once and never again on its own. Resolves to
	 * whether the page was read.
	 */
	async previewLink(blockId: string, made = false): Promise<boolean> {
		const block = getBlock(this.doc, blockId);
		if (!this.host.linkPreview || this.readOnly || block?.type !== "link" || this.previewing.has(blockId)) return false;
		const url = normalizeUrl(block.url);
		if (!url) return false;
		const doc = this.doc;
		const step = made ? (this.#undo?.undoStack.at(-1) ?? null) : null;
		this.previewing.add(blockId);
		let preview: LinkPreviewInfo | null = null;
		try {
			preview = await this.host.linkPreview(url);
		} catch {
			// The same as a page with nothing to show.
		} finally {
			this.previewing.delete(blockId);
		}
		if (!preview) return false;
		// Meanwhile the canvas may have gone read-only or been read again, and the block may be gone or point elsewhere.
		if (doc !== this.doc || this.readOnly) return false;
		const current = getBlock(doc, blockId);
		if (current?.type !== "link" || current.url !== block.url) return false;
		const patch = previewPatch(current, preview);
		if (!patch) return true;
		const undo = this.#undo;
		undo?.stopCapturing();
		// Still the latest thing this person did: the preview becomes part of making the block.
		if (undo && step && undo.undoStack.at(-1) === step) undo.lastChange = Date.now();
		this.#label = "preview";
		try {
			updateBlock(doc, blockId, patch as Partial<Block>, this.#origin);
		} finally {
			this.#label = null;
		}
		undo?.stopCapturing();
		this.#blocksDirty = true;
		this.#flush();
		return true;
	}

	/**
	 * The Group tool, and Ctrl/Cmd+G with nothing selected: an empty group in a free place, selected, brought into
	 * view and straight into its name. A group is only a grouping of blocks of this canvas: nothing is offered or
	 * copied from other workspaces. One undo step.
	 */
	/**
	 * Adds a tree with a first branch to fill in. Its nodes are written by agents (`yard-canvas tree`) or edited as an
	 * outline file; here a person folds branches and opens what nodes link to.
	 */
	addTree(at?: Point): Block | null {
		const tree = this.#add({ type: "tree", x: 0, y: 0, title: "Tree", nodes: [{ id: newId("blk"), title: "First branch", children: [] }] }, at, "add tree");
		if (tree) this.select([tree.id]);
		return tree;
	}

	/** A block for one of the workspace's monitors (see `MonitorBlocks`), selected and brought into view. One undo step. */
	addMonitorBlock(input: NewBlock, at?: Point): Block | null {
		const block = this.#add(input, at, `add ${input.type === "cron" ? "cron monitor" : input.type}`);
		if (block) this.#reveal(this.rectOf(block));
		return block;
	}

	/** A change to the connectors (or anything else in the document) as this person's own step. */
	editEdges(change: (doc: Y.Doc, origin: unknown) => void, label: string): boolean {
		return this.#edit((doc) => change(doc, this.#origin), label);
	}

	addGroup(at?: Point): Block | null {
		const group = this.#add({ type: "context", x: 0, y: 0, title: this.#groupName() }, at, "add group");
		if (!group) return null;
		this.#reveal(this.rectOf(group));
		// "Group 3" is a placeholder, not what anyone would call it.
		this.renamingId = group.id;
		return group;
	}

	/**
	 * Adds one block per file and uploads it. The block shows progress while the bytes travel and gets its file path
	 * once the runner has the file. All the files of one drop (or one pick) are one undo step: Undo takes their blocks
	 * away (the files that were uploaded stay where they are), Redo brings them back, with their file once it arrived.
	 */
	/**
	 * A board: runs a change to its docs or its library (`docs.ts`) as one undo step, with who makes it. False when
	 * the board is read-only.
	 */
	editLibrary(change: (doc: Y.Doc, origin: unknown, author: { by: string; byId: string }) => void, label = "change"): boolean {
		return this.#edit((doc) => change(doc, this.#origin, this.#author), label);
	}

	/**
	 * A board: runs a change like `editLibrary`, kept so that exactly it can be taken back later (a toast's Undo), whatever
	 * was done since. `scope` names the types it changes (`docsScope`, `blocksScope`). Taking it back also takes its step
	 * off the toolbar's Undo, so it is not undone twice; once another document is shown here it can no longer be taken
	 * back. The function says whether it was; null when the change changed nothing.
	 */
	editLibraryUndoable(change: (doc: Y.Doc, origin: unknown, author: { by: string; byId: string }) => boolean, label: string, scope: (doc: Y.Doc) => Y.AbstractType<any>[]): (() => boolean) | null {
		const opened = this.#shown;
		const undo = this.#undo;
		if (!opened) return null;
		const doc = this.doc;
		let step: Y.UndoManager["undoStack"][number] | undefined;
		const back = recordTakeBack(doc, scope(doc), this.#origin, () => {
			const before = undo?.undoStack.length ?? 0;
			let changed = false;
			this.#edit((d) => void (changed = change(d, this.#origin, this.#author)), label);
			if (undo && undo.undoStack.length > before) step = undo.undoStack.at(-1);
			return changed;
		});
		if (!back) return null;
		opened.stop.push(() => back.drop());
		return () => {
			if (this.readOnly) {
				this.refused();
				return false;
			}
			if (!back.undo()) return false;
			const at = step && undo ? undo.undoStack.indexOf(step) : -1;
			if (at >= 0) undo!.undoStack.splice(at, 1);
			this.#syncHistory();
			this.#blocksDirty = true;
			this.#flush();
			return true;
		};
	}

	/**
	 * Uploads files as image and file blocks. On a board they land in Uploads (`board.filed: false`, with where they
	 * came from); `onadded` gets the new blocks' ids as soon as they exist, before the uploads are done.
	 */
	async addFiles(files: Iterable<File>, at?: Point, board?: { cameFrom: NonNullable<Block["cameFrom"]>; onadded?: (ids: string[]) => void }): Promise<void> {
		if (this.readOnly) return this.refused();
		const list = [...files];
		if (list.length === 0) return;
		// On a canvas that gathers, the files land in the workspace's Uploads, saying which canvas they came from, and are linked here.
		if (!board && this.gathers) {
			const sheetId = parseDocId(this.host.docId)?.sheet ?? undefined;
			const first = list[0]!.type.startsWith("image/");
			const start = this.#spot(first ? DEFAULT_WIDTH.image : DEFAULT_WIDTH.file, ESTIMATED_HEIGHT[first ? "image" : "file"], at);
			const items = list.map((file, i) => {
				const title = file.name || (file.type.startsWith("image/") ? "image.png" : "file");
				const kept = { filed: false, cameFrom: { via: "canvas" as const, ...(sheetId ? { sheetId } : {}) } };
				const input = file.type.startsWith("image/") ? { type: "image" as const, x: 0, y: 0, title, file: "", uploading: true, ...kept } : { type: "file" as const, x: 0, y: 0, title, file: "", size: file.size, mime: file.type || undefined, uploading: true, ...kept };
				return { input: input as NewBlock, at: { x: start.x + i * 28, y: start.y + i * 28 } };
			});
			const library = this.#library;
			const linked = library ? this.#gather(items, list.length === 1 ? "upload" : `upload of ${list.length} files`) : null;
			if (library && linked) {
				for (const block of linked.made) this.uploads.set(block.id, 0);
				this.select(linked.links.slice(-1));
				await Promise.all(linked.made.map((block, i) => this.#uploadInto(library.doc, block.id, list[i]!)));
				return;
			}
		}
		const made: { id: string; file: File }[] = [];
		let offset = 0;
		const { by, byId } = this.#author;
		this.#edit((doc) => {
			for (const file of list) {
				const image = file.type.startsWith("image/");
				const width = image ? DEFAULT_WIDTH.image : DEFAULT_WIDTH.file;
				const spot = this.#spot(width, ESTIMATED_HEIGHT[image ? "image" : "file"], at ? { x: at.x + offset, y: at.y + offset } : undefined);
				offset += 28;
				const title = file.name || (image ? "image.png" : "file");
				const block = addBlock(
					doc,
					{
						...(image ? { type: "image" as const, x: spot.x, y: spot.y, title, file: "", uploading: true, by, byId } : { type: "file" as const, x: spot.x, y: spot.y, title, file: "", size: file.size, mime: file.type || undefined, uploading: true, by, byId }),
						...(board ? { filed: false, cameFrom: board.cameFrom } : {}),
					},
					this.#origin,
				);
				// Taken up by the next free place: several files do not land on each other.
				this.blocks = [...this.blocks, block];
				made.push({ id: block.id, file });
			}
		}, list.length === 1 ? "upload" : `upload of ${list.length} files`);
		if (made.length === 0) return;
		board?.onadded?.(made.map((entry) => entry.id));
		// The step knows its uploads, so a finished one can join it (see `#finishUpload`).
		this.#undo?.undoStack.at(-1)?.meta.set("uploads", made.map((entry) => entry.id));
		for (const entry of made) this.uploads.set(entry.id, 0);
		this.select(made.map((entry) => entry.id).slice(-1));
		await Promise.all(made.map((entry) => this.#upload(entry.id, entry.file)));
	}

	/** The image or file block that shows this file (a path under this canvas's directory), wherever on the canvas it is. */
	fileBlock(path: string): BlockOf<"image"> | BlockOf<"file"> | null {
		return this.blocks.find((block): block is BlockOf<"image"> | BlockOf<"file"> => (block.type === "image" || block.type === "file") && block.file === path) ?? null;
	}

	/**
	 * Puts a file that is already under this canvas's directory on the canvas:
	 * an image block or a file block that points at it where it is. It goes to
	 * `at` (a drop) or to a free place, is selected and brought into view, and
	 * is one undo step. A file that already has a block is shown instead of
	 * added twice.
	 */
	addFileBlock(file: { path: string; image: boolean; size?: number }, at?: Point): Block | null {
		const existing = this.fileBlock(file.path);
		if (existing) {
			if (!existing.parent) this.focusBlock(existing.id);
			return existing;
		}
		const type = file.image ? "image" : "file";
		const width = DEFAULT_WIDTH[type];
		const height = ESTIMATED_HEIGHT[type];
		const spot = at
			? freeSpot(this.blocks, at.x, at.y)
			: emptySpot(
					this.topLevel.map((block) => ({ ...block, h: this.rectOf(block).h })),
					width,
					height,
				);
		const title = file.path.split("/").pop() || file.path;
		const { by, byId } = this.#author;
		let block: Block | null = null;
		this.#edit((doc) => {
			block = addBlock(doc, file.image ? { type: "image", x: spot.x, y: spot.y, title, file: file.path, by, byId } : { type: "file", x: spot.x, y: spot.y, title, file: file.path, size: file.size, by, byId }, this.#origin);
		}, "add file");
		if (!block) return null;
		this.select([(block as Block).id]);
		// Not while the canvas is off screen (a project's Files tab): there is no view to pan.
		if (this.size.w > 0) this.#reveal({ x: spot.x, y: spot.y, w: width, h: height });
		return block;
	}

	async #upload(blockId: string, file: File): Promise<void> {
		const doc = this.doc;
		try {
			const result = await this.host.upload(file, (fraction) => this.uploads.set(blockId, fraction));
			this.uploads.delete(blockId);
			if (doc === this.doc) this.#finishUpload(doc, blockId, { path: result.path, size: result.size });
			else updateBlock(doc, blockId, { file: result.path, size: result.size, uploading: undefined } as Partial<Block>, "upload");
		} catch (err) {
			this.uploads.delete(blockId);
			if (doc === this.doc) this.#finishUpload(doc, blockId, "failed");
			else deleteBlocks(doc, [blockId], "upload");
			this.host.toast(`${file.name || "The file"} could not be uploaded. ${(err as Error)?.message ?? ""}`.trim(), "error");
		} finally {
			this.uploads.delete(blockId);
			if (doc === this.doc) {
				this.#blocksDirty = true;
				this.#flush();
			}
		}
	}

	/**
	 * The selection as clipboard data: blocks (a group with what is in it, a note with its text) for pasting on
	 * a canvas, and plain text (addresses, note text, titles) for any other app.
	 */
	copyPayload(): { json: string; text: string } | null {
		const roots = this.selectedBlocks.filter((block) => !block.parent && COPYABLE.has(block.type));
		if (roots.length === 0) return null;
		const blocks: Block[] = [];
		const walk = (block: Block) => {
			blocks.push(block);
			if (block.type === "context") for (const child of this.blocks.filter((b) => b.parent === block.id)) walk(child);
		};
		for (const root of roots) walk(root);
		const notes: Record<string, string> = {};
		for (const block of blocks) if (block.type === "note") notes[block.id] = fragmentToMarkdown(this.noteFragment(block.id));
		const text = blocks
			.map((block) => (block.type === "link" ? block.url : block.type === "note" ? notes[block.id] : "title" in block ? block.title : ""))
			.filter(Boolean)
			.join("\n\n");
		return { json: JSON.stringify({ v: 1, docId: this.host.docId, workspaceId: this.host.workspaceId, blocks, notes }), text };
	}

	/**
	 * Pastes blocks copied from a canvas, offset from where they were, as one undo step. On the same canvas
	 * every kind comes along (a file block points at the same file); from another canvas only notes and links do,
	 * since the files of other kinds are not here. Returns false when the data is not blocks.
	 */
	pasteBlocks(raw: string): boolean {
		let payload: { v?: number; docId?: string; blocks?: unknown[]; notes?: Record<string, string> };
		try {
			payload = JSON.parse(raw);
		} catch {
			return false;
		}
		if (payload.v !== 1 || !Array.isArray(payload.blocks)) return false;
		if (this.readOnly) {
			this.refused();
			return true;
		}
		const same = payload.docId === this.host.docId;
		const parsed = payload.blocks.map((b) => Block.safeParse(b)).filter((r) => r.success).map((r) => r.data);
		const kept = parsed.filter((block) => COPYABLE.has(block.type) && (same || block.type === "note" || block.type === "link" || block.type === "context"));
		// A block whose group did not come along is pasted onto the canvas itself.
		const ids = new Map(kept.map((block) => [block.id, newId("blk")]));
		const skipped = parsed.length - kept.length;
		if (kept.length === 0) {
			if (skipped) this.host.toast("Only notes, links and groups can be pasted into another workspace for now: the other blocks point at files that are not here.");
			return true;
		}
		const roots: string[] = [];
		this.#edit((doc) => {
			for (const block of kept) {
				const id = ids.get(block.id)!;
				const parent = block.parent ? ids.get(block.parent) : undefined;
				const { id: _old, parent: _parent, origin: _origin, localEdit: _local, pinned: _pinned, ...rest } = block as Block & { origin?: string; localEdit?: boolean; pinned?: boolean };
				addBlock(doc, { ...rest, id, ...(parent ? { parent } : { x: block.x + PASTE_OFFSET, y: block.y + PASTE_OFFSET }), ...this.#author, createdAt: new Date().toISOString() } as NewBlock, this.#origin);
				if (!parent) roots.push(id);
				const markdown = payload.notes?.[block.id];
				if (block.type === "note" && markdown?.trim()) applyMarkdownToFragment(this.#scope(id), markdown, this.#origin);
			}
		}, kept.length === 1 ? "paste block" : `paste ${kept.length} blocks`);
		this.select(roots);
		if (skipped) this.host.toast(`${skipped} ${skipped === 1 ? "block points" : "blocks point"} at files of another workspace and ${skipped === 1 ? "was" : "were"} left out.`);
		return true;
	}

	/** A bare web address becomes a link block; anything else becomes a note, read as markdown. */
	pasteText(text: string, at?: Point): void {
		const trimmed = text.trim();
		if (!trimmed) return;
		if (URL_ONLY.test(trimmed) && normalizeUrl(trimmed)) this.addLink(trimmed, undefined, at);
		else this.addNote(at, trimmed);
	}

	// ── Changing blocks ────────────────────────────────────────────────────

	deleteBlocks(ids: string[]): boolean {
		if (ids.length === 0) return false;
		// A linked item leaves this canvas only: it stays in the workspace, unless it is a note just made and left empty.
		const blank = this.#blankNotesOf(ids);
		const ok = this.#edit((doc) => void deleteBlocks(doc, ids, this.#origin), "delete");
		const library = this.#library;
		if (ok && library && blank.length) library.doc.transact(() => void deleteBlocks(library.doc, blank, this.#libraryOrigin), this.#libraryOrigin);
		return ok;
	}

	deleteSelection(): void {
		this.deleteBlocks(this.selectedBlocks.map((block) => block.id));
	}

	/**
	 * Delete from the block's "…" menu or the Delete key: asks first, naming what goes (a group with everything inside
	 * it). With no ids, the selection. Confirmed, it is one undo step like any other.
	 */
	askDelete(chosen?: string[]): void {
		if (this.readOnly) return this.refused();
		const blocks = (chosen ?? [...this.selection]).flatMap((id) => this.byId.get(id) ?? []);
		if (blocks.length === 0) return;
		let inside = 0;
		const queue = blocks.filter((block) => block.type === "context").map((block) => block.id);
		while (queue.length) for (const child of this.childrenOf(queue.shift()!)) inside++, child.type === "context" && queue.push(child.id);
		this.pendingDelete = { ids: blocks.map((block) => block.id), title: blocks.length === 1 ? this.titleOf(blocks[0]!) : "", inside, monitors: this.monitors.monitorsOf(blocks) };
	}

	/** `withMonitors`: the monitors the blocks stand for are deleted too, not only their blocks. */
	confirmDelete(withMonitors = false): void {
		const pending = this.pendingDelete;
		this.pendingDelete = null;
		if (!pending) return;
		// A stat's query and answers go with its block.
		this.stats.deleteCards(pending.ids.flatMap((id) => this.byId.get(id) ?? []));
		this.deleteBlocks(pending.ids);
		if (withMonitors && pending.monitors.length) void this.monitors.deleteMonitors(pending.monitors);
	}

	cancelDelete(): void {
		this.pendingDelete = null;
	}

	nudge(dx: number, dy: number): void {
		// A member moves inside its frame (which grows to hold it); a member of a selected frame moves with the frame.
		const moves = this.selectedBlocks.filter((block) => !framesAround(this.byId, block.id).some((id) => this.selection.has(id))).map((block) => ({ id: block.id, x: block.x + dx, y: block.y + dy, parent: block.parent ?? null }));
		if (moves.length === 0) return;
		if (this.readOnly) return this.refused();
		// Not through #edit: a run of arrow presses is one undo step.
		this.#label = "move";
		try {
			this.doc.transact(() => this.#place(this.doc, moves), this.#origin);
		} finally {
			this.#label = null;
		}
		this.#flush();
	}

	beginDrag(ids: Iterable<string>): void {
		this.drag = { ids: new Set(ids), dx: 0, dy: 0, pointer: null, into: false, projectId: null };
		this.#presence();
	}

	/**
	 * Moves the dragged blocks by `dx`,`dy` (canvas px) from where they started. A block whose centre comes to lie in
	 * a frame would go into it, a member whose centre leaves its frame would come out: the frame says so.
	 * `projectId`: the pointer is off the canvas, over that project's row in the sidebar. `into`: Alt is held; only
	 * then does a note the blocks are over take them.
	 */
	dragTo(dx: number, dy: number, pointer: Point, projectId: string | null = null, into = false): void {
		if (!this.drag) return;
		this.drag = { ids: this.drag.ids, dx, dy, pointer, into, projectId };
		this.#presence();
		this.projectDropId = projectId && this.canLink && this.projects.some((project) => project.id === projectId && !project.closed) && [...this.drag.ids].some((id) => this.#linkable(this.byId.get(id))) ? projectId : null;
		this.projectBlockDrop = null;
		if (!projectId) {
			// Over a block that stands for a project: that project takes them.
			const over = this.#projectBlockAt(pointer, this.drag.ids);
			if (over) {
				const ids = [...this.drag.ids].filter((id) => this.#linkable(this.byId.get(id)));
				this.projectDropId = over.project.id;
				this.projectBlockDrop = { blockId: over.block.id, containerId: over.project.id, title: over.project.title, attach: into, count: ids.length, fresh: ids.filter((id) => !over.project.links.includes(id)).length };
			}
		}
		this.dropTargetId = null;
		this.dropHint = null;
		if (this.projectDropId) {
			this.noteDrop?.cancel();
			return;
		}
		// Over a note that would take the block, the note is the target and no frame is.
		if (this.noteDrop?.aim(this.drag.ids, pointer, into)) return;
		const plan = this.#dropPlan(this.drag.ids, dx, dy);
		const joining = plan.find((place) => place.parent && place.parent !== place.from);
		const leaving = plan.find((place) => place.from && place.parent !== place.from);
		if (joining?.parent) {
			this.dropTargetId = joining.parent;
			this.dropHint = { frameId: joining.parent, text: `Drop to add to ${this.titleOf(this.byId.get(joining.parent)!)}` };
		} else if (leaving?.from) this.dropHint = { frameId: leaving.from, text: `Drop to take ${plan.length === 1 ? "it" : "them"} out of ${this.titleOf(this.byId.get(leaving.from)!)}` };
	}

	/** Alt was pressed or let go mid-drag: aims again where the blocks are held, so the note's line shows or goes at once. */
	dragInto(into: boolean): void {
		const drag = this.drag;
		if (!drag || drag.into === into || !drag.pointer) return;
		this.dragTo(drag.dx, drag.dy, drag.pointer, drag.projectId, into);
	}

	/**
	 * Ends a drag. Dropping on a project's row in the sidebar links the blocks into that project (they go back where
	 * they started). Otherwise the new positions are written as one change: a block let go with its centre in a frame
	 * is in that frame, one let go outside its frame is out of it, without asking.
	 */
	endDrag(commit: boolean): void {
		const had = !!this.drag;
		this.#endDrag(commit);
		// Others stop showing the drag; the new positions (if any) went out with the change above.
		if (had) this.#presence();
	}

	#endDrag(commit: boolean): void {
		const drag = this.drag;
		const project = this.projectDropId;
		const onBlock = this.projectBlockDrop;
		this.dropTargetId = null;
		this.dropHint = null;
		this.projectDropId = null;
		this.projectBlockDrop = null;
		if (!drag) return;
		if (commit && project) {
			this.noteDrop?.cancel();
			this.drag = null;
			// ⌥ on a project's block: the blocks go with the next message in its chat, and stay out of the project.
			if (onBlock?.attach && this.host.attachToProjectChat) return void this.host.attachToProjectChat(project, this.refsOf([...drag.ids]));
			void this.linkTo(project, [...drag.ids]);
			return;
		}
		if (!commit) this.noteDrop?.cancel();
		else if (this.noteDrop?.drop([...drag.ids])) {
			// The blocks went into a note (see `note-dnd.ts`).
			this.drag = null;
			return;
		}
		if (commit && (drag.dx !== 0 || drag.dy !== 0)) {
			const plan = this.#dropPlan(drag.ids, drag.dx, drag.dy);
			const joined = plan.filter((place) => place.parent && place.parent !== place.from);
			const left = plan.filter((place) => place.from && place.parent !== place.from);
			this.drag = null;
			this.#edit((doc) => this.#place(doc, plan), joined.length ? "move into frame" : left.length ? "take out of frame" : "move");
			return;
		}
		this.drag = null;
	}

	// ── Frames ─────────────────────────────────────────────────────────────

	/** The frames on the canvas that blocks could go into, with where they are drawn (a drag in progress included). */
	#frameTargets(without: ReadonlySet<string>): { id: string; box: Box; depth: number }[] {
		return this.blocks.filter((block) => block.type === "context" && !without.has(block.id)).map((block) => ({ id: block.id, box: this.rectOf(block), depth: this.depthOf(block) }));
	}

	/**
	 * Where moving `ids` by `dx`,`dy` puts each of them: its place on the canvas and the frame it is then in (the
	 * innermost one its centre lies in, never itself or one inside it). Members of a frame that moves too go with it
	 * and are left out. A block that cannot be in a frame stays where it is (on the canvas).
	 */
	#dropPlan(ids: ReadonlySet<string>, dx: number, dy: number): { id: string; x: number; y: number; from: string | null; parent: string | null }[] {
		const roots = [...ids].filter((id) => this.byId.has(id) && !framesAround(this.byId, id).some((frame) => ids.has(frame)));
		// What moves along: the dragged blocks and everything inside them.
		const moving = new Set(this.blocks.filter((block) => ids.has(block.id) || framesAround(this.byId, block.id).some((frame) => ids.has(frame))).map((block) => block.id));
		const frames = this.#frameTargets(moving);
		return roots.map((id) => {
			const block = this.byId.get(id)!;
			const rect = this.rectOf(block);
			const x = Math.round(block.x + dx);
			const y = Math.round(block.y + dy);
			const parent = isGroupable(block) ? frameAt({ x: x + rect.w / 2, y: y + rect.h / 2 }, frames) : (block.parent ?? null);
			return { id, x, y, from: block.parent ?? null, parent };
		});
	}

	/** Writes the older frames' members where they are drawn, before a change that touches a frame (`frameFixes`). */
	#fixFrames(doc: Y.Doc): void {
		for (const fix of frameFixes([...this.#stored.values()], this.#frames)) {
			const current = getBlock(doc, fix.id);
			if (current) blocksMap(doc).set(fix.id, { ...current, ...fix.patch } as Block);
		}
	}

	/** Where a frame is drawn now, from the document as it is in the change being made. */
	#frameBox(doc: Y.Doc, frameId: string): Box | null {
		const frame = getBlock(doc, frameId);
		if (frame?.type !== "context") return null;
		const outer = frame.parent ? this.#frameBox(doc, frame.parent) : null;
		return { x: (outer?.x ?? 0) + frame.x, y: (outer?.y ?? 0) + frame.y, w: frame.w, h: frame.h ?? 0 };
	}

	/**
	 * Puts blocks at places on the canvas, each in the frame the plan says (or on the canvas itself), then lets every
	 * frame they left or joined grow to hold its members. Part of a change (`#edit`).
	 */
	#place(doc: Y.Doc, plan: { id: string; x: number; y: number; parent: string | null }[]): void {
		this.#fixFrames(doc);
		const touched = new Set<string>();
		for (const place of plan) {
			const current = getBlock(doc, place.id);
			if (!current) continue;
			const frame = place.parent ? this.#frameBox(doc, place.parent) : null;
			const { parent: _parent, ...rest } = current;
			const next = frame ? { ...rest, parent: place.parent!, x: Math.round(place.x - frame.x), y: Math.round(place.y - frame.y) } : { ...rest, x: Math.round(place.x), y: Math.round(place.y) };
			blocksMap(doc).set(place.id, next as Block);
			if (current.parent) touched.add(current.parent);
			if (place.parent) touched.add(place.parent);
		}
		this.#grow(doc, touched);
	}

	/**
	 * Frames grow to hold their members with some room around them, never shrink: one whose member reaches past its
	 * top or left edge moves out that way (its members move back by as much, so nothing else moves on screen). The
	 * frames around a frame that grew grow too.
	 */
	#grow(doc: Y.Doc, frameIds: Iterable<string>): void {
		const queue = new Set(frameIds);
		const depth = (id: string) => ancestorsOf(doc, id).length;
		while (queue.size) {
			const id = [...queue].sort((a, b) => depth(b) - depth(a))[0]!;
			queue.delete(id);
			const frame = getBlock(doc, id);
			if (frame?.type !== "context") continue;
			const members = readBlocks(doc).filter((block) => block.parent === id);
			const boxes = members.map((block) => ({ x: block.x, y: block.y, w: block.w, h: block.type === "context" ? (block.h ?? 0) : this.heightOf(block) }));
			const grown = growToHold({ w: frame.w, h: frame.h ?? 0 }, boxes);
			if (!grown) continue;
			blocksMap(doc).set(id, { ...frame, x: Math.round(frame.x + grown.dx), y: Math.round(frame.y + grown.dy), w: grown.w, h: grown.h });
			if (grown.dx || grown.dy) for (const member of members) blocksMap(doc).set(member.id, { ...member, x: Math.round(member.x - grown.dx), y: Math.round(member.y - grown.dy) });
			if (frame.parent) queue.add(frame.parent);
		}
	}

	/** The selected blocks a new frame would take: everything but placeholders and chat logs, members of a selected frame left out. */
	readonly groupableSelection = $derived(this.selectedBlocks.filter((block) => isGroupable(block) && !framesAround(this.byId, block.id).some((id) => this.selection.has(id))));

	/**
	 * Ctrl/Cmd+G: a new frame around the selected blocks, which go into it where they are. One undo step. Frames can
	 * hold frames. With nothing selected it is the Frame tool: an empty frame.
	 */
	groupSelection(): void {
		if (this.readOnly) return this.refused();
		if (this.selection.size === 0) return void this.addGroup();
		const blocks = this.groupableSelection;
		if (blocks.length === 0) {
			this.host.toast("Select the blocks to put in a frame.");
			return;
		}
		this.#group(blocks.map((block) => block.id));
	}

	#group(ids: string[]): void {
		const members = ids.flatMap((id) => this.byId.get(id) ?? []);
		const box = boundsOf(members.map((block) => this.rectOf(block)));
		if (!box) return;
		// In the frame they shared, if they all were in one; otherwise on the canvas.
		const parents = new Set(members.map((block) => block.parent ?? null));
		const parent = parents.size === 1 ? [...parents][0]! : null;
		const rect = { x: Math.round(box.x - FRAME_PAD), y: Math.round(box.y - FRAME_PAD), w: Math.round(box.w + 2 * FRAME_PAD), h: Math.round(box.h + 2 * FRAME_PAD) };
		let made: Block | null = null;
		const ok = this.#edit((doc) => {
			this.#fixFrames(doc);
			const outer = parent ? this.#frameBox(doc, parent) : null;
			made = addBlock(doc, { type: "context", title: this.#groupName(), ...this.#author, x: rect.x - (outer?.x ?? 0), y: rect.y - (outer?.y ?? 0), w: rect.w, h: rect.h, ...(parent ? { parent } : {}) } as NewBlock, this.#origin);
			this.#place(
				doc,
				members.map((block) => ({ id: block.id, x: block.x, y: block.y, parent: made!.id })),
			);
		}, "frame");
		if (!ok || !made) return;
		const frame = made as Block;
		this.select([frame.id]);
		// Straight into its name: "Frame 3" is a placeholder, not what anyone would call it.
		this.renamingId = frame.id;
	}

	/** `Frame`, `Frame 2`, …: the first that no frame on this canvas is called yet. */
	#groupName(): string {
		const taken = new Set(this.blocks.filter((block) => block.type === "context").map((block) => block.title));
		for (let n = 1; ; n++) {
			const name = n === 1 ? "Frame" : `Frame ${n}`;
			if (!taken.has(name)) return name;
		}
	}

	/** Ctrl/Cmd+Shift+G on one selected frame: its blocks stay where they are, out of it, and are selected. */
	ungroupSelection(): void {
		if (this.readOnly) return this.refused();
		const group = this.singleSelection;
		if (group?.type !== "context") {
			this.host.toast("Select one frame to ungroup it.");
			return;
		}
		this.ungroup(group.id);
	}

	/** The frame goes; every block in it stays where it is on screen, in the frame around it (or on the canvas). */
	ungroup(groupId: string): boolean {
		const group = this.byId.get(groupId);
		if (group?.type !== "context") return false;
		const members = this.childrenOf(groupId);
		const ok = this.#edit((doc) => {
			this.#place(
				doc,
				members.map((block) => ({ id: block.id, x: block.x, y: block.y, parent: group.parent ?? null })),
			);
			blocksMap(doc).delete(groupId);
		}, "ungroup");
		if (!ok) return false;
		this.select(members.map((block) => block.id));
		return true;
	}

	/** "Fit to contents": the frame takes the size of what it holds, with some room around it. Its blocks stay where they are. */
	fitFrame(frameId: string): void {
		const frame = this.byId.get(frameId);
		const members = this.childrenOf(frameId);
		const box = boundsOf(members.map((block) => this.rectOf(block)));
		if (frame?.type !== "context" || !box) return;
		const rect = { x: Math.round(box.x - FRAME_PAD), y: Math.round(box.y - FRAME_PAD), w: Math.round(box.w + 2 * FRAME_PAD), h: Math.round(box.h + 2 * FRAME_PAD) };
		this.#edit((doc) => this.#setFrameRect(doc, frameId, rect), "fit frame");
	}

	/** Gives a frame a new box on the canvas, its members staying where they are on screen. Part of a change. */
	#setFrameRect(doc: Y.Doc, frameId: string, rect: Box): void {
		this.#fixFrames(doc);
		const frame = getBlock(doc, frameId);
		const before = this.#frameBox(doc, frameId);
		if (frame?.type !== "context" || !before) return;
		const outer = frame.parent ? this.#frameBox(doc, frame.parent) : null;
		blocksMap(doc).set(frameId, { ...frame, x: Math.round(rect.x - (outer?.x ?? 0)), y: Math.round(rect.y - (outer?.y ?? 0)), w: Math.round(rect.w), h: Math.round(rect.h) });
		const dx = Math.round(rect.x - before.x);
		const dy = Math.round(rect.y - before.y);
		if (dx || dy) for (const member of readBlocks(doc).filter((block) => block.parent === frameId)) blocksMap(doc).set(member.id, { ...member, x: member.x - dx, y: member.y - dy });
		if (frame.parent) this.#grow(doc, [frame.parent]);
	}

	startRenaming(groupId: string): void {
		if (this.readOnly) return this.refused();
		if (this.byId.get(groupId)?.type !== "context") return;
		this.select([groupId]);
		this.renamingId = groupId;
	}

	/** Ends renaming a frame. `null` (Escape) and an empty name keep the one it had. */
	rename(groupId: string, title: string | null): void {
		if (this.renamingId === groupId) this.renamingId = null;
		const group = this.byId.get(groupId);
		const next = title?.trim().slice(0, 80);
		if (group?.type !== "context" || !next || next === group.title) return;
		this.#edit((doc) => void updateBlock(doc, groupId, { title: next } as Partial<Block>, this.#origin), "rename");
	}

	// ── Pinning ────────────────────────────────────────────────────────────

	/** Pins belong to the workspace: offered on its canvas, to someone who can edit it. */
	get canPin(): boolean {
		return !this.readOnly && !this.host.container;
	}

	/** The pinned blocks: always part of the context of whatever is asked in this workspace, whatever is selected. */
	readonly pinned = $derived(this.blocks.filter((block) => block.pinned && contextual(block)));

	/** "Pin" for blocks that are not all pinned yet, "Unpin" for blocks that all are. */
	#pinAction(blocks: Block[]): BlockAction[] {
		const pinnable = blocks.filter(contextual);
		if (!this.canPin || pinnable.length === 0) return [];
		return pinnable.every((block) => block.pinned) ? [{ id: "unpin", label: "Unpin" }] : [{ id: "pin", label: "Pin" }];
	}

	/** Pins or unpins blocks, as one undo step. */
	setPinned(ids: string[], pinned: boolean): void {
		const blocks = ids.flatMap((id) => this.byId.get(id) ?? []).filter((block) => contextual(block) && !!block.pinned !== pinned);
		if (blocks.length === 0) return;
		const ok = this.#edit((doc) => {
			for (const block of blocks) updateBlock(doc, block.id, { pinned: pinned || undefined } as Partial<Block>, this.#origin);
		}, pinned ? "pin" : "unpin");
		if (!ok) return;
		const what = blocks.length === 1 ? `"${this.titleOf(blocks[0]!)}"` : `${blocks.length} blocks`;
		this.host.toast(pinned ? `Pinned ${what}: always part of the agent's context in this workspace, and of new projects.` : `Unpinned ${what}.`);
	}

	// ── Organize ───────────────────────────────────────────────────────────

	/** The settings "Organize…" was last applied with: it opens with them again. */
	#organizeLast: PendingOrganize = { mode: "type", distance: ORGANIZE_DISTANCE };

	/** "Organize…": opens the dialog, which shows what would happen before anything moves. */
	openOrganize(): void {
		if (this.readOnly) return this.refused();
		this.pendingOrganize = { ...this.#organizeLast };
	}

	setOrganize(patch: Partial<PendingOrganize>): void {
		if (this.pendingOrganize) this.pendingOrganize = { ...this.pendingOrganize, ...patch };
	}

	cancelOrganize(): void {
		this.pendingOrganize = null;
	}

	/** The blocks on the canvas itself, with the boxes they take up as drawn (measured heights included). Blocks in groups stay in them. */
	#organizeItems(): OrganizeItem[] {
		return this.topLevel.map((block) => {
			const rect = this.rectOf(block);
			return { id: block.id, type: block.type, x: rect.x, y: rect.y, w: rect.w, h: rect.h, repoBlockId: block.type === "code" ? block.repoBlockId : undefined };
		});
	}

	/** Where "Organize…" would put every block, with the settings in the dialog. */
	readonly organizePlan = $derived.by((): OrganizePlan | null => (this.pendingOrganize ? organize(this.#organizeItems(), this.pendingOrganize) : null));

	/** Moves every block where the plan says, as one change: it reaches everyone at once and one Undo puts it all back. */
	applyOrganize(): void {
		const pending = this.pendingOrganize;
		const plan = this.organizePlan;
		this.pendingOrganize = null;
		if (!pending || !plan) return;
		this.#organizeLast = pending;
		if (plan.moves.length === 0) return this.host.toast("Everything is already in place.");
		if (!this.#edit((doc) => moveBlocks(doc, plan.moves, this.#origin), "organize")) return;
		this.fit();
		this.host.toast(`Organized ${plan.moves.length === 1 ? "1 block" : `${plan.moves.length} blocks`}. Undo puts ${plan.moves.length === 1 ? "it" : "them"} back.`);
	}

	// ── Taking a project's blocks into the workspace ───────────────────────

	/**
	 * "Take into workspace" on a project's own canvas, for one block or for the selection: asks first. A group
	 * goes with everything inside it, however deep.
	 */
	askTake(chosen?: string[]): void {
		if (this.readOnly) return this.refused();
		const ids = chosen ?? this.takeableSelection.map((block) => block.id);
		const blocks = ids.flatMap((id) => this.byId.get(id) ?? []).filter((block) => this.#takeable(block));
		if (blocks.length === 0) return;
		const memberIds = blocks.map((block) => block.id);
		for (let i = 0; i < memberIds.length; i++) for (const child of this.childrenOf(memberIds[i]!)) if (!memberIds.includes(child.id)) memberIds.push(child.id);
		const fromSelection = chosen === undefined;
		this.pendingTake = {
			ids: blocks.map((block) => block.id),
			memberIds,
			title: blocks.length === 1 ? this.titleOf(blocks[0]!) : "",
			groups: blocks.filter((block) => block.type === "context").length,
			files: planTakeFiles(this.doc, memberIds.flatMap((id) => this.byId.get(id) ?? [])),
			linked: fromSelection ? this.selectedBlocks.filter((block) => !!block.origin && !block.parent).length : 0,
		};
	}

	cancelTake(): void {
		if (!this.takeBusy) this.pendingTake = null;
	}

	/**
	 * The runner writes the project's blocks (their files, and what is inside a group) into the workspace: a block
	 * that is new there goes to a free place on the workspace canvas, one that was taken before is updated where
	 * it is. The project keeps its own.
	 */
	async confirmTake(): Promise<void> {
		const take = this.pendingTake;
		const send = this.host.takeIntoWorkspace?.bind(this.host);
		if (!take || !send || this.takeBusy) return;
		if (this.readOnly) {
			this.pendingTake = null;
			return this.refused();
		}
		const what = take.title ? `"${take.title}"` : `${take.ids.length} blocks`;
		this.takeBusy = true;
		try {
			await send(take.memberIds);
			const moved = take.files?.move.length ?? 0;
			this.host.toast(
				moved > 0
					? `${what} ${take.title ? "is" : "are"} on the workspace canvas now, and ${moved === 1 ? "its file" : `${moved} files`} moved into the workspace. This project links ${take.title ? "it" : "them"} from there.`
					: `${what} ${take.title ? "is" : "are"} on the workspace canvas now. This project keeps its own copy.`,
			);
		} catch (err) {
			this.host.toast(`${what} could not be taken into the workspace. ${(err as Error)?.message ?? ""}`.trim(), "error");
		} finally {
			this.takeBusy = false;
			this.pendingTake = null;
		}
	}

	/** Every block can be resized, except one whose file is still on its way. */
	canResize(block: Block): boolean {
		return !this.readOnly && !((block.type === "image" || block.type === "file") && block.uploading);
	}

	/** Starts resizing from a corner or an edge. An edge on the side leaves a content-sized block's height to its content. */
	beginResize(blockId: string, handle: ResizeGrip): boolean {
		const block = this.byId.get(blockId);
		if (!block || !this.canResize(block)) return false;
		const origin = this.rectOf(block);
		const vertical = handle.includes("n") || handle.includes("s");
		this.#resize = { origin, handle, moved: false };
		this.resizing = { id: blockId, ...origin, auto: block.h === undefined && !vertical && !isWebView(block) };
		return true;
	}

	/** The held grip moved by `dx`,`dy` (canvas px) from where it was pressed. */
	resizeBy(dx: number, dy: number): void {
		const current = this.resizing;
		const grip = this.#resize;
		const block = current ? this.byId.get(current.id) : null;
		if (!current || !grip || !block) return;
		if (dx !== 0 || dy !== 0) grip.moved = true;
		const { origin, handle } = grip;
		const min = MIN_SIZE[block.type];
		// A side that hits the minimum stops; the opposite side stays where it was.
		let { x, y, w, h } = origin;
		if (handle.includes("e")) w = Math.max(min.w, origin.w + dx);
		if (handle.includes("w")) {
			w = Math.max(min.w, origin.w - dx);
			x = origin.x + origin.w - w;
		}
		if (handle.includes("s")) h = Math.max(min.h, origin.h + dy);
		if (handle.includes("n")) {
			h = Math.max(min.h, origin.h - dy);
			y = origin.y + origin.h - h;
		}
		// A frame never gets smaller than the blocks it holds.
		const held = block.type === "context" ? boundsOf(this.childrenOf(block.id).map((member) => this.rectOf(member))) : null;
		if (held) {
			const left = Math.min(x, held.x);
			const top = Math.min(y, held.y);
			w = Math.max(x + w, held.x + held.w) - left;
			h = Math.max(y + h, held.y + held.h) - top;
			x = left;
			y = top;
		}
		this.resizing = { id: current.id, x, y, w, h, auto: current.auto };
	}

	endResize(commit: boolean): void {
		const rect = this.resizing;
		const moved = this.#resize?.moved ?? false;
		this.#resize = null;
		if (!rect) return;
		// A press that never travelled is not a resize: the block keeps the size (and the automatic height) it had.
		if (commit && moved) {
			const size = rect.auto ? { w: Math.round(rect.w) } : { w: Math.round(rect.w), h: Math.round(rect.h) };
			const block = this.byId.get(rect.id);
			this.#edit((doc) => {
				// A frame's blocks stay where they are; a member's place is kept relative to its frame, which grows to hold it.
				if (block?.type === "context") return this.#setFrameRect(doc, rect.id, rect);
				this.#fixFrames(doc);
				const frame = block?.parent ? this.#frameBox(doc, block.parent) : null;
				updateBlock(doc, rect.id, { x: Math.round(rect.x - (frame?.x ?? 0)), y: Math.round(rect.y - (frame?.y ?? 0)), ...size }, this.#origin);
				if (block?.parent) this.#grow(doc, [block.parent]);
			}, "resize");
		}
		this.resizing = null;
	}

	/** Double-click on a grip: the height goes back to what the content asks for (a frame fits its blocks). */
	resetSize(blockId: string): void {
		const block = this.byId.get(blockId);
		if (!block || !this.canResize(block)) return;
		if (block.type === "context") return this.fitFrame(blockId);
		const h = DEFAULT_HEIGHT[block.type];
		if (block.h === h) return;
		this.#edit((doc) => void updateBlock(doc, blockId, { h } as Partial<Block>, this.#origin), "resize");
	}

	// ── Repositories ───────────────────────────────────────────────────────

	/** The block of a repository that is already on this canvas. */
	repoBlock(repoId: string): BlockOf<"repo"> | null {
		return this.topLevel.find((block): block is BlockOf<"repo"> => block.type === "repo" && block.repoId === repoId) ?? null;
	}

	/** Folds or unfolds a branch of a tree block, for everyone (it is part of the block). */
	toggleTreeNode(blockId: string, nodeId: string): void {
		const flip = (nodes: TreeNode[]): TreeNode[] => nodes.map((node) => (node.id === nodeId ? { ...node, collapsed: !node.collapsed } : node.children.length ? { ...node, children: flip(node.children) } : node));
		this.#edit((doc) => {
			const block = getBlock(doc, blockId);
			if (block?.type === "tree") updateBlock(doc, blockId, { nodes: flip(block.nodes) } as Partial<Block>, this.#origin);
		}, "fold");
	}

	/** Opens what a tree node links to: a block of this canvas (selected and shown, or its group), a file, or a sheet. */
	openTreeNode(blockId: string, nodeId: string): void {
		const block = this.byId.get(blockId);
		if (block?.type !== "tree") return;
		const link = treeNodes(block.nodes).find(({ node }) => node.id === nodeId)?.node.link;
		if (!link) return;
		if ("sheet" in link) return void this.host.openSheet?.(link.sheet);
		if ("path" in link) {
			// A file a block of this canvas shows opens as that block; any other file in Files.
			const shown = this.topLevel.find((b) => (b.type === "note" ? (b.file ?? `canvas/${b.id}.md`) === link.path : (b.type === "image" || b.type === "file") && b.file === link.path));
			if (shown) return this.focusBlock(shown.id);
			return void this.host.openFile?.(link.path);
		}
		const target = this.byId.get(link.block);
		if (!target) return this.host.toast("That block is no longer on this canvas.");
		const top = ancestorsOf(this.doc, target.id).at(-1) ?? target.id;
		this.focusBlock(top);
	}

	/** Selects a block and pans it into view. */
	focusBlock(blockId: string): void {
		const block = this.byId.get(blockId);
		if (!block || block.parent) return;
		// Asked for before the view was placed: this block is where the canvas opens, not the remembered view.
		if (this.#shown) this.#placed = this.#shown.docId;
		this.select([blockId]);
		this.#reveal(this.rectOf(block));
	}

	/** Pans a block into view, leaving the selection as it is. */
	revealBlock(blockId: string): void {
		const block = this.byId.get(blockId);
		if (block && !block.parent) this.#reveal(this.rectOf(block));
	}

	/**
	 * Puts a mounted repository on the canvas: its block goes at `at` (the
	 * canvas menu's point), else into the first free place, and is brought into
	 * view. A repository that already has a block is shown instead of added twice.
	 */
	addRepo(repo: MountedRepoInfo, at?: Point): Block | null {
		const existing = this.repoBlock(repo.repoId);
		if (existing) {
			this.focusBlock(existing.id);
			return existing;
		}
		// With the heights that are on screen, not the ones assumed for blocks nobody measured.
		const spot = at
			? freeSpot(this.blocks, at.x, at.y)
			: emptySpot(
					this.topLevel.map((block) => ({ ...block, h: this.rectOf(block).h })),
					DEFAULT_WIDTH.repo,
					NEW_HEIGHT.repo ?? ESTIMATED_HEIGHT.repo,
				);
		let block: Block | null = null;
		this.#edit((doc) => {
			block = addBlock(doc, { type: "repo", x: spot.x, y: spot.y, title: repo.title, repoId: repo.repoId, slug: repo.slug, branch: repo.branch, highlights: [], ...this.#author }, this.#origin);
		}, "add repo");
		if (!block) return null;
		this.focusBlock((block as Block).id);
		return block;
	}

	/**
	 * The runner checked another branch out for a repo block (see `RepoBranchState`): the block says so. Not an undo
	 * step: undoing it would leave the block naming a branch that is not the one checked out.
	 */
	setRepoBranch(repoBlockId: string, branch: string): void {
		const block = getBlock(this.doc, repoBlockId);
		if (block?.type !== "repo" || block.branch === branch || this.readOnly) return;
		updateBlock(this.doc, repoBlockId, { branch } as Partial<Block>, "branch");
		this.#blocksDirty = true;
		this.#flush();
	}

	// ── Repository placeholders (older canvases) ───────────────────────────

	/** Swaps a repository placeholder for the repo block, keeping its id and place. */
	#replaceSetup(setupId: string, build: (setup: BlockOf<"setup">) => Record<string, unknown>): boolean {
		const setup = this.byId.get(setupId);
		if (setup?.type !== "setup") return false;
		return this.#edit((doc) => {
			const next = Block.parse({ id: setup.id, x: setup.x, y: setup.y, by: setup.by, byId: setup.byId, createdAt: setup.createdAt, ...build(setup) });
			blocksMap(doc).set(setup.id, next);
		}, "add repo");
	}

	cancelSetup(setupId: string): void {
		if (this.byId.get(setupId)?.type === "setup") this.deleteBlocks([setupId]);
	}

	/**
	 * A repository was picked on a repository placeholder (canvases made before
	 * the Repo menu still hold them). Resolves to null when the placeholder is
	 * now the repo block, otherwise to why not, for the placeholder to show.
	 */
	async setRepo(setupId: string, option: RepoOption): Promise<string | null> {
		return this.#mountRepo(setupId, (options) => this.host.addRepo(option.id, options), option.label);
	}

	/** Creates a repository on GitHub and turns the placeholder into its repo block. Resolves like `setRepo`. */
	async createRepo(setupId: string, name: string): Promise<string | null> {
		const create = this.host.createRepo?.bind(this.host);
		const trimmed = name.trim().replace(/\s+/g, "-");
		if (!create) return "Creating a repository is not available here.";
		if (!trimmed) return "Type a name for the new repository.";
		return this.#mountRepo(setupId, (options) => create(trimmed, options), trimmed);
	}

	/**
	 * The placeholder becomes the repo block as soon as the runner has been
	 * asked to clone, exactly as the Repo menu does it: the block shows the
	 * clone, and its error when it fails. Waiting here for the clone to finish
	 * is what used to send the placeholder back to its list.
	 */
	async #mountRepo(setupId: string, mount: (options: MountOptions) => Promise<MountedRepoInfo>, label: string): Promise<string | null> {
		if (this.readOnly) {
			this.refused();
			return this.offline ? this.offlineText : "The canvas is read-only right now.";
		}
		let repo: MountedRepoInfo;
		try {
			repo = await mount({ wait: false });
		} catch (err) {
			return `${label} could not be added. ${(err as Error)?.message ?? ""}`.trim();
		}
		if (this.byId.get(setupId)?.type !== "setup") return null;
		// Already on the canvas (someone else added it meanwhile): the placeholder goes and that block is shown.
		const existing = this.repoBlock(repo.repoId);
		if (existing) {
			this.deleteBlocks([setupId]);
			this.focusBlock(existing.id);
			return null;
		}
		const replaced = this.#replaceSetup(setupId, () => ({ type: "repo", title: repo.title, repoId: repo.repoId, slug: repo.slug, branch: repo.branch, highlights: [], w: DEFAULT_WIDTH.repo, h: NEW_HEIGHT.repo }));
		if (!replaced) return this.offline ? this.offlineText : "The canvas is read-only right now.";
		this.select([setupId]);
		return null;
	}

	// ── Presence ───────────────────────────────────────────────────────────

	/** The pointer moved over the canvas (canvas coordinates), or left it (null). */
	pointerAt(point: Point | null): void {
		this.#cursor = point ? { x: Math.round(point.x), y: Math.round(point.y) } : null;
		this.#presence();
	}

	/** Announces cursor and selection, at most every `PRESENCE_MS`; the last state always goes out. */
	#presence(): void {
		const wait = PRESENCE_MS - (Date.now() - this.#presenceAt);
		if (wait > 0) {
			this.#presenceTimer ??= setTimeout(() => {
				this.#presenceTimer = null;
				this.#presence();
			}, wait);
			return;
		}
		this.#presenceAt = Date.now();
		const drag = this.drag;
		// Only moving is shared live; a drag that has not moved yet, or that is over a project row, is nothing to show.
		const moving = drag && (drag.dx !== 0 || drag.dy !== 0) && !this.projectDropId ? { ids: [...drag.ids].slice(0, 50), dx: Math.round(drag.dx), dy: Math.round(drag.dy) } : null;
		this.host.sendPresence(this.#cursor, [...this.selection].slice(0, 50), moving);
	}

	/** Where each block someone else is dragging started, by socket and block (see `remoteDragTargets`). */
	readonly #dragOrigins = new Map<string, Point>();
	/** Blocks moved by someone else's drag, eased like their cursors. */
	readonly #moving = new Smoother();
	/** Blocks in `#moving`: being dragged, or gliding to rest after the drag ended. */
	readonly #tracked = new Set<string>();

	/**
	 * Blocks someone else is dragging, or that are coming to rest after their drag, and where they are shown (canvas
	 * px). On the drop the document's new place takes over where the drag left off, so nothing jumps; a drag that
	 * just stops (cancelled, or its tab closed) glides back to the stored place. This person's own drag always wins.
	 */
	readonly remoteMoved = $derived.by((): ReadonlyMap<string, Point> => {
		const stored = (id: string) => {
			const block = this.byId.get(id);
			return block && !block.parent ? { x: block.x, y: block.y } : null;
		};
		const targets = remoteDragTargets(this.host.people, stored, this.#dragOrigins);
		const local = this.drag?.ids;
		const shown = new Map<string, Point>();
		for (const id of new Set([...targets.keys(), ...this.#tracked])) {
			const target = targets.get(id) ?? stored(id);
			if (!target || local?.has(id)) {
				this.#moving.value(id, null);
				this.#tracked.delete(id);
				continue;
			}
			const at = this.#moving.value(id, target)!;
			if (!targets.has(id) && at.x === target.x && at.y === target.y) {
				this.#moving.value(id, null);
				this.#tracked.delete(id);
				continue;
			}
			this.#tracked.add(id);
			shown.set(id, at);
		}
		return shown;
	});

	/** Remote cursors, eased in canvas coordinates so panning and zooming here stay instant. */
	readonly #cursors = new Smoother();

	/** Other people's cursors and selection outlines, placed on screen. */
	readonly people = $derived.by((): RemotePerson[] => {
		const people = this.host.people;
		this.#cursors.retain(people.map((p) => p.socketId));
		return people.map((person: CanvasPerson) => {
			const cursor = this.#cursors.value(person.socketId, person.cursor);
			return {
				key: person.socketId,
				name: firstName(person.name),
				color: avatarColor(person.userId),
				tint: personColor(person.userId),
				cursor: cursor ? toScreen(this.viewport, cursor) : null,
				outlines: person.selection.flatMap((id) => {
					const block = this.byId.get(id);
					if (!block || block.parent) return [];
					const rect = this.rectOf(block);
					const corner = toScreen(this.viewport, rect);
					return [{ id, x: corner.x, y: corner.y, w: rect.w * this.viewport.zoom, h: rect.h * this.viewport.zoom }];
				}),
			};
		});
	});

	/**
	 * A plain press on a block (no drag, no Shift): a spec opens, and while a spec waits for a block to link
	 * ("Link a block"), the block pressed is linked to it.
	 */
	pressed(blockId: string): void {
		this.specs.pressed(blockId);
	}

	destroy(): void {
		if (this.#placed) saveViewport(this.#placed, this.viewport, this.size);
		this.mirrors.destroy();
		this.specs.destroy();
		this.stats.destroy();
		this.blockChats.destroy();
		this.#stopComments();
		this.#detach?.();
		this.#detach = null;
		if (this.#presenceTimer) clearTimeout(this.#presenceTimer);
		this.#presenceTimer = null;
		this.#stopEffects();
		this.#close();
	}
}
