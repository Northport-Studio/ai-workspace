import { untrack } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import * as Y from "yjs";
import { newId } from "@yard/shared";
import {
	addBlock,
	ancestorsOf,
	Block,
	blocksMap,
	blockTitle,
	deleteBlocks,
	docIds,
	edgesFor,
	emptySpot,
	freeSpot,
	getBlock,
	groupBlocks,
	groupSize,
	isContextual,
	isGroupable,
	linkToContainer,
	moveBlocks,
	moveIntoContext,
	moveOutOfContext,
	noteFragmentName,
	readBlocks,
	ungroupBlocks,
	updateBlock,
	usageCounts,
	DEFAULT_HEIGHT,
	DEFAULT_WIDTH,
	MIN_SIZE,
	type BlockOf,
	type CanvasSnapshot,
	type NewBlock,
} from "@yard/shared/canvas";
import { applyMarkdownToFragment, fragmentToMarkdown, referencesAsText, titleFromMarkdown } from "@yard/shared/doc";
import { DocProvider, type DocSyncState } from "@yard/shared/realtime";
import { avatarColor, linkEdgePath, sourceEdgePath, type BlockAction, type BlockTileItem, type CanvasEdge, type CanvasMode, type ContextBoxItem, type LinkedBlock, type ResizeGrip } from "@yard/shared/ui";
import { rangeText } from "#lib/code/roots.ts";
import { personColor } from "#lib/editor/caret.ts";
import { clampZoom, contains, ESTIMATED_HEIGHT, intersects, toCanvas, toScreen, zoomAbout, ZOOM_STEPS, type Point, type Rect, type Viewport } from "./geometry.ts";
import type { CanvasHost, CanvasPerson, LinkPreviewInfo, MountOptions, MountedRepoInfo, RepoOption } from "./host.ts";
import type { NoteDropHook } from "./note-dnd.ts";
import { ProjectPreview } from "./project-preview.svelte.ts";

export type ContextSource = Awaited<ReturnType<CanvasHost["loadContexts"]>>[number];

/** A drop onto a group waits for this to be confirmed: moving in takes the blocks off the canvas. */
export interface PendingMove {
	contextId: string;
	title: string;
	ids: string[];
	/** Titles of the groups among `ids`: putting a group inside a group gets a warning of its own. */
	groups: string[];
}

/** Ctrl/Cmd+G on a selection that holds groups waits for this: the new group would have groups inside it. */
export interface PendingGroup {
	ids: string[];
	groups: string[];
}

/** A block being pulled out of a group, or out of a project's frame: where it would land, and what it is over. */
export interface Extraction {
	id: string;
	/** The group it is leaving, or the project frame it is taken from. */
	from: string;
	/** What it is called, for the ghost that follows the pointer. */
	title: string;
	/** Set when it comes out of a project's frame: it is a block of that project's canvas, not of this one. */
	project: boolean;
	/** Its box on the canvas if it were let go now. */
	x: number;
	y: number;
	w: number;
	h: number;
	/** The group or frame under the pointer (its own included), or null over open canvas. */
	over: string | null;
}

/** A block was dragged out of its group and let go: it leaves once this is confirmed. */
export interface PendingExtract {
	id: string;
	title: string;
	from: string;
	fromTitle: string;
	/** The other group it was let go on, or null for the open canvas. */
	to: string | null;
	toTitle: string | null;
	/** A group is moving into another group. */
	nesting: boolean;
	x: number;
	y: number;
}

/** A tile was dragged out of a project's frame onto the workspace canvas: the block comes into the workspace once this is confirmed. */
export interface PendingTake {
	containerId: string;
	projectTitle: string;
	/** The block on the project's canvas. */
	blockId: string;
	/** It and, when it is a group, everything inside it. */
	memberIds: string[];
	/** Group of each member on the project's canvas, to rebuild the grouping in the workspace. */
	parents: Record<string, string>;
	title: string;
	/** The workspace block it writes over: the one it was linked from, or the one it became before. Null when it is new to the workspace. */
	targetId: string | null;
	x: number;
	y: number;
}

/** What `CanvasHost.toast` says when an edit is refused because nothing would save it. */
export const OFFLINE_TEXT = "The runner is offline — changes cannot be saved right now";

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
const PRESENCE_MS = 100;
/** How often an unavailable document is tried again once editing should be possible. */
const RETRY_MS = 2500;
/** How long the first sync may take before the document is opened again; doubles each time, up to the maximum. */
const STALL_MS = 3000;
const STALL_MAX_MS = 20_000;
/** The offline toast is said once per burst of refused edits, not once per key press. */
const REFUSAL_QUIET_MS = 4000;
/** How long a block taken out of a project may take to arrive on this canvas. */
const ARRIVAL_MS = 10_000;
/** Below this width the top controls take the whole edge. */
const NARROW_PX = 640;
/** A note with nothing in it yet: label, one line, padding. */
const EMPTY_NOTE_HEIGHT = 62;
/** Room kept for a new link block: its page's preview adds a line for the site and two of description once it has been read. */
const LINK_PREVIEW_HEIGHT = 128;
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
	if (!title && !description && !site && !image) return null;
	const untitled = !block.title.trim() || block.title === displayUrl(block.url);
	const next = { title: untitled && title ? title : block.title, description, image, site };
	if (next.title === block.title && description === block.description && image === block.image && site === block.site) return null;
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

/** Short type label of an uploaded file: its extension, or the end of its media type. */
export function fileKind(name: string, mime?: string): string {
	const extension = name.includes(".") ? name.split(".").pop() : "";
	return (extension || mime?.split("/").pop() || "file").toUpperCase().slice(0, 8);
}

const hostOf = (url: string): string => {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return displayUrl(url);
	}
};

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

	selection = $state.raw<ReadonlySet<string>>(new Set());
	mode = $state<CanvasMode>("select");
	viewport = $state.raw<Viewport>({ x: 0, y: 0, zoom: 1 });
	/** Size of the canvas area in px. */
	size = $state.raw({ w: 0, h: 0 });

	expandedId = $state<string | null>(null);
	/** The block inside an expanded context that is picked out. */
	expandedChildId = $state<string | null>(null);
	/** Zoom of an expanded image; 1 = 100%. */
	expandZoom = $state(1);
	/** Where the repository explorer starts when it was opened from a code block. */
	expandedFocus = $state.raw<{ path: string; from?: number; to?: number } | null>(null);
	/** The note whose text is being edited on the canvas. */
	editingId = $state<string | null>(null);
	/** Where the click that started editing landed (client px), so the caret can go there. */
	editingPoint: Point | null = null;

	/** Selection rectangle being drawn, in screen px relative to the canvas area. */
	marquee = $state.raw<Rect | null>(null);
	/** Blocks being dragged and how far (canvas px). Written to the document on release. */
	drag = $state.raw<{ ids: ReadonlySet<string>; dx: number; dy: number } | null>(null);
	/** A block being resized and its box so far. `auto`: only its width is changing and its height still follows its content. */
	resizing = $state.raw<(Rect & { id: string; auto: boolean }) | null>(null);
	/** A block being pulled out of a context by its tile. */
	extract = $state.raw<Extraction | null>(null);
	/** Frame the dragged blocks would be dropped on. */
	dropTargetId = $state<string | null>(null);
	pendingMove = $state.raw<PendingMove | null>(null);
	pendingGroup = $state.raw<PendingGroup | null>(null);
	pendingExtract = $state.raw<PendingExtract | null>(null);
	pendingTake = $state.raw<PendingTake | null>(null);
	/** The confirmed take is on its way to the runner. */
	takeBusy = $state(false);
	/** The group whose name is being typed. */
	renamingId = $state<string | null>(null);
	/** Files are being dragged over the canvas. */
	filesOver = $state(false);
	/** Space is held: dragging pans. */
	spaceHeld = $state(false);
	linkDialogOpen = $state(false);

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
	#scoped = new Set<string>();
	#blocksDirty = false;
	#frame = 0;
	/** The document on screen and the one being read to replace it. */
	#shown: Opened | null = null;
	#next: Opened | null = null;
	/** The document on screen may hold changes the server never took: a stored copy is better than it. */
	#unsure = false;
	#wasOffline = false;
	#refusedAt = -Infinity;
	/** Projects whose canvas is being read for their frame on this canvas, by slug. */
	readonly #projects = new SvelteMap<string, { preview: ProjectPreview; users: number }>();
	readonly #stopEffects: () => void;

	/** The resize in progress: the box it started from and the grip that is held. */
	#resize: { origin: Rect; handle: ResizeGrip; moved: boolean } | null = null;
	#cursor: Point | null = null;
	#presenceAt = 0;
	#presenceTimer: ReturnType<typeof setTimeout> | null = null;
	/** Ends what `host.attach` started. */
	#detach: (() => void) | null = null;

	constructor(host: CanvasHost) {
		this.host = host;
		this.#detach = host.attach?.(this) ?? null;
		this.#stopEffects = $effect.root(() => {
			this.#wasOffline = host.runnerOffline === true;
			$effect(() => {
				const snapshot = host.snapshot;
				const docId = host.docId;
				void this.#attempt;
				untrack(() => this.#open(snapshot, docId));
			});
			// The runner went away or came back. Whatever was typed in between may never have reached the server
			// (it drops writes while the runner is offline): the document is read again, so what is on screen is
			// what the server has, and not something that only looks saved.
			$effect(() => {
				const offline = host.runnerOffline === true;
				untrack(() => {
					if (offline === this.#wasOffline) return;
					this.#wasOffline = offline;
					if (offline && (this.drag || this.resizing || this.extract || this.editingId)) this.refused();
					if (!this.showingSnapshot) this.#unsure = true;
					this.#attempt++;
				});
			});
			// The moment the canvas is read-only, whatever was in progress stops: a drag or a resize would not be saved.
			$effect(() => {
				const readOnly = this.readOnly;
				untrack(() => {
					if (readOnly) this.#halt();
				});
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
					// The runner was offline. Worth another go once the host says editing is possible again.
					const code = untrack(() => this.provider?.errorCode);
					if (host.readOnly || code === "forbidden" || code === "too_many") return;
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
		return { doc, provider, docId, snapshot: snapshot !== null, stop: [] };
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

		if (snapshot) {
			// The live document, read again after the runner went: the server's own copy, and newer than the stored one.
			// Staying subscribed also keeps that copy alive on the server until the runner is back to take it.
			if (sameCanvas && !shown.snapshot && !this.#unsure) return;
			return this.#show(this.#build(snapshot, docId));
		}
		const next = this.#build(null, docId);
		if (!sameCanvas) return this.#show(next);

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
			// stays, marked as unsure so the stored copy replaces it when that arrives. Anything else is shown as it is.
			if (this.host.runnerOffline) this.#dispose(next);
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
		this.#dispose(this.#shown);
		this.#scoped = new Set();

		this.sync = provider ? provider.state : "synced";
		if (provider) opened.stop.push(provider.onState((state) => (this.sync = state)));

		const undo = new Y.UndoManager([blocksMap(doc)], { trackedOrigins: new Set([this.#origin]), captureTimeout: 400 });
		const onBlocks = () => {
			this.#blocksDirty = true;
		};
		const onUpdate = () => this.#schedule();
		blocksMap(doc).observe(onBlocks);
		doc.on("update", onUpdate);
		opened.stop.push(() => {
			blocksMap(doc).unobserve(onBlocks);
			doc.off("update", onUpdate);
			undo.destroy();
		});

		this.#shown = opened;
		this.#undo = undo;
		this.doc = doc;
		this.provider = provider;
		this.showingSnapshot = opened.snapshot;
		this.#unsure = false;
		this.#blocksDirty = true;
		this.#flush();
	}

	#close(): void {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#dispose(this.#next);
		this.#next = null;
		this.#dispose(this.#shown);
		this.#shown = null;
		this.#undo = null;
		this.provider = null;
	}

	/** One refresh per animation frame, however many changes arrive. */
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
		const blocks = readBlocks(this.doc).sort(byCreation);
		this.blocks = blocks;
		const ids = new Set<string>();
		for (const block of blocks) {
			ids.add(block.id);
			if (block.type === "note") this.#scope(block.id);
		}
		// Things that pointed at a block someone removed, or moved into a context (it is no longer on the canvas to be selected).
		const selectable = (id: string) => ids.has(id) && !this.byId.get(id)?.parent;
		if ([...this.selection].some((id) => !selectable(id))) this.select([...this.selection].filter(selectable));
		if (this.expandedId && !ids.has(this.expandedId)) this.collapse();
		if (this.editingId && !ids.has(this.editingId)) this.editingId = null;
		for (const id of this.heights.keys()) if (!ids.has(id)) this.heights.delete(id);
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

	/** This person, as editors announce them to others. */
	get user(): { name: string; color: string } {
		return { name: firstName(this.host.user.name), color: personColor(this.host.user.id) };
	}

	/** View-only: the person may not edit, the runner is offline, or the document has not arrived yet. */
	get readOnly(): boolean {
		return this.host.readOnly || this.host.runnerOffline === true || this.host.snapshot !== null || this.sync !== "synced" || this.refreshing;
	}

	/** The runner is gone: the canvas shows what the server last had and nothing can be changed. */
	get offline(): boolean {
		return this.host.runnerOffline === true;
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
		this.host.toast(OFFLINE_TEXT, "error");
	}

	/** Stops whatever was in progress: the canvas just became read-only and none of it would be saved. */
	#halt(): void {
		if (this.drag) this.endDrag(false);
		if (this.resizing) this.endResize(false);
		if (this.extract) this.endExtract(false);
		this.dropTargetId = null;
		this.editingId = null;
		this.renamingId = null;
		this.pendingMove = null;
		this.pendingGroup = null;
		this.pendingExtract = null;
		if (!this.takeBusy) this.pendingTake = null;
		this.linkDialogOpen = false;
		this.filesOver = false;
	}

	/** Runs one user action against the document as a single undo step. Returns false when the canvas is read-only. */
	#edit(change: (doc: Y.Doc) => void): boolean {
		if (this.readOnly) {
			this.refused();
			return false;
		}
		this.#undo?.stopCapturing();
		this.doc.transact(() => change(this.doc), this.#origin);
		this.#undo?.stopCapturing();
		this.#flush();
		return true;
	}

	undo(): void {
		if (this.readOnly) return this.refused();
		this.#undo?.undo();
		this.#flush();
	}

	redo(): void {
		if (this.readOnly) return this.refused();
		this.#undo?.redo();
		this.#flush();
	}

	noteFragment(blockId: string): Y.XmlFragment {
		return this.doc.getXmlFragment(noteFragmentName(blockId));
	}

	/** Lets a block drag end inside a note instead of on the canvas. Set by `note-dnd.ts`, which has the rest of it. */
	noteDrop: NoteDropHook | null = null;

	/**
	 * One undo step that changes note text as well as blocks (a block moved
	 * between a note and the canvas). `fragment` gives the text of a note that
	 * is about to be created, already under undo. False when the canvas is read-only.
	 */
	editNotes(change: (edit: { doc: Y.Doc; origin: unknown; by: string; fragment: (noteId: string) => Y.XmlFragment }) => void): boolean {
		return this.#edit((doc) => change({ doc, origin: this.#origin, by: firstName(this.host.user.name), fragment: (noteId) => this.#scope(noteId) }));
	}

	/** A note's first lines as plain text, for tiles and titles: `title` is the first, `text` the second, `lines` all of the first few. */
	notePreview(blockId: string): { title: string; text: string; lines: string[] } {
		void this.#textRevision;
		let markdown = "";
		try {
			markdown = fragmentToMarkdown(this.noteFragment(blockId));
		} catch {
			// An empty or half-synced note has no text yet.
		}
		const lines = markdown.split("\n").map(plainLine).filter(Boolean);
		return { title: lines[0] ?? "", text: lines[1] ?? "", lines: lines.slice(0, 6) };
	}

	// ── Derived views of the document ──────────────────────────────────────

	readonly byId = $derived(new Map(this.blocks.map((block) => [block.id, block])));
	/** Blocks drawn on the canvas itself (not inside a context). */
	readonly topLevel = $derived(this.blocks.filter((block) => !block.parent));
	readonly usage = $derived(usageCounts(this.blocks));
	readonly selectedBlocks = $derived(this.blocks.filter((block) => this.selection.has(block.id)));
	/** The selected blocks that can become context for a spec or a chat message. */
	readonly contextualSelection = $derived(this.selectedBlocks.filter(isContextual));
	readonly singleSelection = $derived(this.selection.size === 1 ? (this.byId.get([...this.selection][0]!) ?? null) : null);
	readonly expanded = $derived(this.expandedId ? (this.byId.get(this.expandedId) ?? null) : null);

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
		return blockTitle(block);
	}

	/** A block's box in canvas coordinates, including a drag or resize in progress. */
	rectOf(block: Block): Rect {
		const resizing = this.resizing;
		if (resizing?.id === block.id) return resizing.auto ? { ...resizing, h: this.heights.get(block.id) ?? resizing.h } : resizing;
		const drag = this.drag;
		const moved = drag?.ids.has(block.id) ? drag : null;
		return {
			x: block.x + (moved?.dx ?? 0),
			y: block.y + (moved?.dy ?? 0),
			w: block.w,
			h: block.h ?? this.heights.get(block.id) ?? ESTIMATED_HEIGHT[block.type],
		};
	}

	/** The height a block's frame is held at; undefined while its content decides. */
	fixedHeight(block: Block): number | undefined {
		const resizing = this.resizing;
		if (resizing?.id === block.id) return resizing.auto ? undefined : resizing.h;
		// A frame always has a height: it has no content to take one from.
		return block.h ?? DEFAULT_HEIGHT[block.type];
	}

	/** The part of the canvas that is on screen, in canvas coordinates. */
	get view(): Rect {
		const { x, y, zoom } = this.viewport;
		const w = this.size.w || (typeof window === "undefined" ? 1440 : window.innerWidth);
		const h = this.size.h || (typeof window === "undefined" ? 900 : window.innerHeight);
		return { x: -x / zoom, y: -y / zoom, w: w / zoom, h: h / zoom };
	}

	/** Blocks to mount: those on screen (plus a margin), and any that must not lose their state. */
	readonly visible = $derived.by(() => {
		const view = this.view;
		const area = { x: view.x - CULL_MARGIN, y: view.y - CULL_MARGIN, w: view.w + CULL_MARGIN * 2, h: view.h + CULL_MARGIN * 2 };
		return this.topLevel.filter((block) => block.id === this.editingId || this.drag?.ids.has(block.id) || this.resizing?.id === block.id || intersects(this.rectOf(block), area));
	});

	readonly edges = $derived.by((): CanvasEdge[] => {
		const out: CanvasEdge[] = [];
		for (const edge of edgesFor(this.blocks, this.selection)) {
			const from = this.byId.get(edge.from);
			const to = this.byId.get(edge.to);
			if (!from || !to) continue;
			out.push({ id: edge.id, kind: edge.kind, d: edge.kind === "source" ? sourceEdgePath(this.rectOf(from), this.rectOf(to)) : linkEdgePath(this.rectOf(from), this.rectOf(to)) });
		}
		return out;
	});

	/** `IN N PROJECT(S)` for a block that projects link to; `LOCAL EDIT` on a project's canvas for one changed only there. */
	badgeFor(block: Block): string | undefined {
		if (block.localEdit) return "LOCAL EDIT";
		const count = block.type === "container" ? 0 : (this.usage.get(block.id) ?? 0);
		return count > 0 ? `IN ${count} PROJECT${count > 1 ? "S" : ""}` : undefined;
	}

	/** A block as a tile. `text` gives a note's lines, `inside` what a group holds, `fileUrl` where a picture loads from. */
	#tile(block: Block, source: { title: string; text: (noteId: string) => string[]; inside: (groupId: string) => number; fileUrl: (path: string) => string }): BlockTileItem {
		const base = { id: block.id, title: source.title };
		switch (block.type) {
			case "note":
				return { ...base, kind: "note", text: source.text(block.id).slice(1, 4).join("\n") || undefined };
			case "image":
				return { ...base, kind: "image", src: block.file && !block.uploading ? source.fileUrl(block.file) : undefined };
			case "file":
				return { ...base, kind: "file", meta: `${formatBytes(block.size)} · ${fileKind(block.title, block.mime)}` };
			case "link":
				// The site's own name once the page has been read; its host until then.
				return { ...base, kind: "link", meta: block.site || hostOf(block.url) };
			case "repo":
				return { ...base, kind: "repo", meta: block.branch };
			case "code":
				return { ...base, kind: "code", meta: `${block.path}${block.from === undefined ? "" : `:${rangeText(block.from, block.to)}`}` };
			case "context": {
				const count = source.inside(block.id);
				return { ...base, kind: "group", meta: `${count} ${count === 1 ? "block" : "blocks"}` };
			}
			default:
				return { ...base, kind: "file" };
		}
	}

	/** The tiles of a group: one per block directly inside it. A group inside it is one tile. */
	contextItems(contextId: string): ContextBoxItem[] {
		const extracting = this.extract && !this.extract.project ? this.extract.id : null;
		return this.childrenOf(contextId).map((child) => ({
			...this.#tile(child, { title: this.titleOf(child), text: (id) => this.notePreview(id).lines, inside: (id) => this.childrenOf(id).length, fileUrl: (path) => this.host.fileUrl(path) }),
			lifted: child.id === extracting,
		}));
	}

	// ── Projects on the workspace canvas ───────────────────────────────────

	/**
	 * Reads a project's own canvas for as long as its frame is on screen.
	 * Returns the function that lets go of it; the document is closed when the
	 * last frame that showed it is gone.
	 */
	watchProject(slug: string): () => void {
		let entry = this.#projects.get(slug);
		if (!entry) {
			entry = { preview: new ProjectPreview(this.host.socket, docIds.container(this.host.workspaceId, slug)), users: 0 };
			this.#projects.set(slug, entry);
		}
		entry.users++;
		let released = false;
		return () => {
			if (released) return;
			released = true;
			const current = this.#projects.get(slug);
			if (!current || --current.users > 0) return;
			current.preview.destroy();
			this.#projects.delete(slug);
		};
	}

	/** Whether a project's canvas can be read right now: not on a project's own canvas, and not while the runner is away. */
	get canWatchProjects(): boolean {
		return !this.host.container && !this.showingSnapshot && !this.offline && this.sync === "synced";
	}

	/**
	 * What is on a project's own canvas, as tiles: every block that sits on it
	 * (a group is one tile). Undefined while that canvas has not been read (it
	 * is loading, or the runner is offline): the frame then lists what is linked.
	 */
	projectItems(container: BlockOf<"container">): BlockTileItem[] | undefined {
		const preview = this.#projects.get(container.slug)?.preview;
		if (!preview || preview.state !== "synced") return undefined;
		const extracting = this.extract?.project && this.extract.from === container.id ? this.extract.id : null;
		const inside = (groupId: string) => preview.blocks.filter((block) => block.parent === groupId).length;
		return preview.blocks
			.filter((block) => !block.parent && isGroupable(block))
			.map((block) => ({
				...this.#tile(block, { title: preview.titleOf(block), text: (id) => preview.noteLines(id), inside, fileUrl: (path) => this.host.fileUrl(path, container.slug) }),
				lifted: block.id === extracting,
				// Linked in from this canvas, or taken out to it before: either way it is here too.
				linked: !!block.origin || this.byId.has(block.id),
			}));
	}

	/** Why a frame lists what is linked and not the project's canvas. */
	projectNote(container: BlockOf<"container">): string | undefined {
		if (this.offline || this.showingSnapshot) return "the runner is offline";
		const state = this.#projects.get(container.slug)?.preview.state;
		return state === "unavailable" ? "its canvas cannot be read right now" : state === "synced" ? undefined : "reading the project's canvas…";
	}

	linkedBlocks(container: BlockOf<"container">): LinkedBlock[] {
		const out: LinkedBlock[] = [];
		for (const id of container.links) {
			const block = this.byId.get(id);
			if (!block || block.type === "container" || block.type === "setup") continue;
			out.push({ id, kind: block.type === "code" ? "file" : block.type, title: this.titleOf(block).slice(0, 40) });
		}
		return out;
	}

	actionsFor(block: Block): BlockAction[] {
		// On a container canvas a block linked from the workspace can be let go without deleting the original.
		const unlink: BlockAction[] = !this.readOnly && this.host.container && block.origin && this.host.unlinkBlock ? [{ id: "unlink", label: "Unlink" }] : [];
		const edit = !this.readOnly;
		const remove: BlockAction[] = this.readOnly ? [] : [...unlink, { id: "delete", label: "Delete", tone: "danger" }];
		switch (block.type) {
			case "container":
				return [{ id: "open", label: "Open project" }, { id: "terminal", label: "Terminal" }, ...(this.readOnly ? [] : [{ id: "delete-container", label: "Delete…", tone: "danger" } satisfies BlockAction])];
			case "chatlog":
				return [{ id: "chat", label: "Open chat" }];
			case "setup":
				return [];
			case "repo":
				return [{ id: "explore", label: "Explore files" }, { id: "ask", label: "Ask AI" }, ...remove];
			case "context":
				return [{ id: "expand", label: "Expand" }, { id: "ask", label: "Ask AI" }, ...(edit ? [{ id: "rename", label: "Rename" } satisfies BlockAction, { id: "ungroup", label: "Ungroup" } satisfies BlockAction] : []), ...remove];
			case "link":
				// Reading the page again takes the runner: not offered to a viewer or while it is away.
				return [{ id: "expand", label: "Expand" }, ...(edit && this.host.linkPreview ? [{ id: "refresh-preview", label: "Refresh preview" } satisfies BlockAction] : []), { id: "ask", label: "Ask AI" }, ...remove];
			case "image":
			case "file":
				// A block for a file can show that file where it lives, when the page has a Files view to show it in.
				return [{ id: "expand", label: "Expand" }, ...(block.file && !block.uploading && this.host.openFile ? [{ id: "open-file", label: "Open in Files" } satisfies BlockAction] : []), { id: "ask", label: "Ask AI" }, ...remove];
			default:
				return [{ id: "expand", label: "Expand" }, { id: "ask", label: "Ask AI" }, ...remove];
		}
	}

	runAction(blockId: string, action: string): void {
		const block = this.byId.get(blockId);
		if (!block) return;
		switch (action) {
			case "expand":
			case "explore":
				return this.expand(blockId);
			case "ask":
				return this.host.askAbout([blockId]);
			case "open-file":
				if ((block.type === "image" || block.type === "file") && block.file) this.host.openFile?.(block.file);
				return;
			case "refresh-preview":
				// Asked for by hand, so a page with nothing to show is said; a preview that arrives on its own never is.
				if (this.previewing.has(blockId)) return;
				return void this.previewLink(blockId).then((read) => {
					if (!read) this.host.toast("That page has no preview to show right now.");
				});
			case "delete":
				return void this.deleteBlocks([blockId]);
			case "rename":
				return this.startRenaming(blockId);
			case "ungroup":
				return void this.ungroup(blockId);
			case "unlink":
				this.select([]);
				return void this.host.unlinkBlock?.(blockId).then(
					() => this.host.toast("Unlinked. The block stays on the workspace canvas."),
					(err) => this.host.toast(err instanceof Error ? err.message : "The block could not be unlinked.", "error"),
				);
			case "open":
			case "chat":
				return this.#openContainerOf(block);
			case "terminal":
				if (block.type === "container") this.host.openTerminal(block.slug);
				return;
			case "delete-container":
				if (block.type !== "container") return;
				if (this.host.deleteContainer) this.host.deleteContainer(block.containerId, block.slug);
				else this.host.toast("Open the project to delete it.");
		}
	}

	#openContainerOf(block: Block): void {
		if (block.type === "container") return this.host.openContainer(block.containerId, block.slug);
		if (block.type !== "chatlog") return;
		const container = this.blocks.find((b): b is BlockOf<"container"> => b.type === "container" && b.containerId === block.containerId);
		if (container) this.host.openContainer(container.containerId, container.slug);
		else this.host.toast("That project was deleted. Its chat log is all that is left.");
	}

	/** What a double-click on a block does. */
	activate(blockId: string): void {
		const block = this.byId.get(blockId);
		if (!block) return;
		switch (block.type) {
			case "note":
				return this.startEditing(blockId);
			case "link":
				return this.openLink(block.url);
			case "file":
				return this.download(block);
			case "container":
				return this.host.openContainer(block.containerId, block.slug);
			case "repo":
			case "code":
				return this.openRepo(blockId);
			case "image":
			case "context":
				return this.expand(blockId);
			case "chatlog":
				return this.#openContainerOf(block);
		}
	}

	/** Opens a link block's address in a new tab. Only web addresses are followed. */
	openLink(url: string): void {
		const safe = normalizeUrl(url);
		if (!safe) return this.host.toast("That link is not a web address.", "error");
		window.open(safe, "_blank", "noopener,noreferrer");
	}

	download(block: BlockOf<"file">): void {
		if (!block.file || block.uploading) return;
		const link = document.createElement("a");
		link.href = this.host.fileUrl(block.file);
		link.download = block.title;
		link.rel = "noopener";
		link.click();
	}

	// ── Selection, modes, editing ──────────────────────────────────────────

	select(ids: Iterable<string>): void {
		const next = new Set(ids);
		if (next.size === this.selection.size && [...next].every((id) => this.selection.has(id))) return;
		this.selection = next;
		if (this.editingId && !(next.size === 1 && next.has(this.editingId))) this.editingId = null;
		this.host.selectionChanged(this.selectedBlocks);
		this.#presence();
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
		if (mode === "hand") this.stopEditing();
	}

	startEditing(noteId: string, at: Point | null = null): void {
		if (this.readOnly || this.byId.get(noteId)?.type !== "note") return;
		this.editingPoint = at;
		this.select([noteId]);
		this.editingId = noteId;
	}

	stopEditing(): void {
		this.editingId = null;
	}

	expand(blockId: string, childId: string | null = null): void {
		const block = this.byId.get(blockId);
		if (!block) return;
		if (block.type === "repo" || block.type === "code") return this.openRepo(blockId);
		if (block.type === "container") return this.host.openContainer(block.containerId, block.slug);
		if (block.type === "setup" || block.type === "chatlog") return;
		this.stopEditing();
		this.expandedId = blockId;
		this.expandedChildId = childId;
		this.expandedFocus = null;
		this.expandZoom = 1;
	}

	/** Opens the repository explorer in the expand overlay: on the repo, or from a code block on that file and its lines. */
	openRepo(blockId: string): void {
		const block = this.byId.get(blockId);
		const repo = block?.type === "code" ? this.byId.get(block.repoBlockId) : block;
		if (repo?.type !== "repo") return;
		this.stopEditing();
		this.expandedId = repo.id;
		this.expandedChildId = null;
		this.expandedFocus = block?.type === "code" ? { path: block.path, from: block.from, to: block.to } : null;
	}

	/** The explorer changed a repo block's highlights. */
	setHighlights(repoBlockId: string, highlights: BlockOf<"repo">["highlights"]): void {
		if (this.byId.get(repoBlockId)?.type !== "repo") return;
		this.#edit((doc) => void updateBlock(doc, repoBlockId, { highlights } as Partial<Block>, this.#origin));
	}

	/** "Extract to canvas": a read-only code block for a file (or some of its lines) beside its repo block. */
	extractCode(repoBlockId: string, excerpt: { path: string; from?: number; to?: number }): Block | null {
		const repo = this.byId.get(repoBlockId);
		if (repo?.type !== "repo") return null;
		const rect = this.rectOf(repo);
		const spot = this.#spot(DEFAULT_WIDTH.code, ESTIMATED_HEIGHT.code, undefined, { x: rect.x + rect.w + 40, y: rect.y + 20 });
		let block: Block | null = null;
		this.#edit((doc) => {
			block = addBlock(doc, { type: "code", x: spot.x, y: spot.y, repoBlockId: repo.id, repoId: repo.repoId, path: excerpt.path, from: excerpt.from, to: excerpt.to, by: firstName(this.host.user.name) }, this.#origin);
		});
		if (!block) return null;
		this.select([(block as Block).id]);
		this.#reveal({ x: spot.x, y: spot.y, w: DEFAULT_WIDTH.code, h: ESTIMATED_HEIGHT.code });
		this.host.toast(`Extracted ${excerpt.path.split("/").pop()} · read-only`);
		return block;
	}

	/** Pans just far enough for a box (canvas coordinates) to be on screen, clear of the controls along the edges. */
	#reveal(rect: Rect): void {
		const view = this.view;
		const zoom = this.viewport.zoom;
		const left = view.x + 24 / zoom;
		const right = view.x + view.w - 24 / zoom;
		const top = view.y + 64 / zoom;
		const bottom = view.y + view.h - 84 / zoom;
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
		this.expandedChildId = null;
		this.expandedFocus = null;
	}

	// ── Viewport ───────────────────────────────────────────────────────────

	setSize(w: number, h: number): void {
		if (w === this.size.w && h === this.size.h) return;
		const first = this.size.w === 0 && w > 0;
		this.size = { w, h };
		// On a narrow screen the controls span the top edge: start with the first blocks (and their action bar) below them.
		if (first && w < NARROW_PX && this.viewport.x === 0 && this.viewport.y === 0 && this.viewport.zoom === 1) this.viewport = { x: -24, y: 48, zoom: 1 };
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
		const { w, h } = this.size;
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

	toCanvas(screen: Point): Point {
		return toCanvas(this.viewport, screen);
	}

	/**
	 * Where a new block goes. At `at` when a point was given (a drop, a paste
	 * under the pointer). Otherwise the place nearest the middle of the view
	 * (or nearest `near`) that covers the least of what is already there, so
	 * new blocks do not pile up on each other.
	 */
	#spot(width: number, height: number, at?: Point, near?: Point, without?: ReadonlySet<string>): Point {
		if (at) return freeSpot(this.blocks, at.x, at.y);
		const view = this.view;
		const zoom = this.viewport.zoom;
		const wanted = near ?? { x: view.x + (view.w - width) / 2, y: view.y + (view.h - height) / 2 - 20 / zoom };
		// Inside the view and clear of the controls along its top and bottom edges; around `near` when that is where it should go.
		const area = near
			? { left: near.x - 600, top: near.y - 400, right: near.x + 600 + width, bottom: near.y + 400 + height }
			: { left: view.x + 16 / zoom, top: view.y + 60 / zoom, right: view.x + view.w - 16 / zoom, bottom: view.y + view.h - 84 / zoom };
		// `without`: blocks that are about to leave the canvas (into a new group) take up no room.
		const taken = this.topLevel.filter((block) => !without?.has(block.id)).map((block) => this.rectOf(block));
		const gap = 20;
		const covered = (p: Point) => {
			let total = 0;
			for (const rect of taken) {
				const w = Math.min(p.x + width + gap, rect.x + rect.w) - Math.max(p.x - gap, rect.x);
				const h = Math.min(p.y + height + gap, rect.y + rect.h) - Math.max(p.y - gap, rect.y);
				if (w > 0 && h > 0) total += w * h;
			}
			return total;
		};
		const step = 40;
		let best: Point | null = null;
		let bestCovered = Infinity;
		let bestDistance = Infinity;
		for (let x = wanted.x - Math.floor((wanted.x - area.left) / step) * step; x + width <= area.right; x += step) {
			for (let y = wanted.y - Math.floor((wanted.y - area.top) / step) * step; y + height <= area.bottom; y += step) {
				if (x < area.left || y < area.top) continue;
				const distance = Math.hypot(x - wanted.x, y - wanted.y);
				// Cheap test first: only a nearer place can win among the free ones.
				if (bestCovered === 0 && distance >= bestDistance) continue;
				const amount = covered({ x, y });
				if (amount < bestCovered || (amount === bestCovered && distance < bestDistance)) {
					best = { x, y };
					bestCovered = amount;
					bestDistance = distance;
				}
			}
		}
		return best ? { x: Math.round(best.x), y: Math.round(best.y) } : freeSpot(this.blocks, wanted.x, wanted.y);
	}

	// ── Adding blocks ──────────────────────────────────────────────────────

	#add(input: NewBlock, at?: Point): Block | null {
		let block: Block | null = null;
		const estimate = input.type === "link" && this.host.linkPreview ? LINK_PREVIEW_HEIGHT : ESTIMATED_HEIGHT[input.type];
		const spot = this.#spot(input.w ?? DEFAULT_WIDTH[input.type], input.h ?? DEFAULT_HEIGHT[input.type] ?? estimate, at);
		const ok = this.#edit((doc) => {
			block = addBlock(doc, { ...input, x: spot.x, y: spot.y, by: firstName(this.host.user.name) } as NewBlock, this.#origin);
		});
		if (!ok || !block) return null;
		this.select([(block as Block).id]);
		return block;
	}

	addNote(at?: Point, markdown = ""): Block | null {
		if (this.readOnly) {
			this.refused();
			return null;
		}
		const id = newId("blk");
		const fragment = this.#scope(id);
		const spot = this.#spot(DEFAULT_WIDTH.note, markdown.trim() ? ESTIMATED_HEIGHT.note : EMPTY_NOTE_HEIGHT, at);
		let block: Block | null = null;
		this.#edit((doc) => {
			block = addBlock(doc, { type: "note", id, x: spot.x, y: spot.y, title: titleFromMarkdown(markdown, ""), by: firstName(this.host.user.name) }, this.#origin);
			if (markdown.trim()) applyMarkdownToFragment(fragment, markdown, this.#origin);
		});
		if (block) this.select([id]);
		return block;
	}

	/** Adds a link block. Returns false (after a toast) when `url` is not a web address. */
	addLink(url: string, title?: string, at?: Point): boolean {
		const href = normalizeUrl(url);
		if (!href) {
			this.host.toast("Enter a web address, like figma.com/file/…", "error");
			return false;
		}
		const block = this.#add({ type: "link", x: 0, y: 0, url: href, title: title?.trim() || displayUrl(href) }, at);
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
		updateBlock(doc, blockId, patch as Partial<Block>, this.#origin);
		undo?.stopCapturing();
		this.#blocksDirty = true;
		this.#flush();
		return true;
	}

	addSetup(kind: "repo" | "context"): void {
		const open = this.topLevel.find((block) => block.type === "setup" && block.kind === kind);
		if (open) return this.select([open.id]);
		this.#add({ type: "setup", x: 0, y: 0, kind });
	}

	/**
	 * Adds one block per file and uploads it. The block shows progress while
	 * the bytes travel and gets its file path once the runner has the file.
	 * Uploads are not undo steps: undoing half an upload would leave a block
	 * that points nowhere.
	 */
	async addFiles(files: Iterable<File>, at?: Point): Promise<void> {
		if (this.readOnly) return this.refused();
		const jobs: Promise<void>[] = [];
		let offset = 0;
		for (const file of files) {
			const image = file.type.startsWith("image/");
			const width = image ? DEFAULT_WIDTH.image : DEFAULT_WIDTH.file;
			const spot = this.#spot(width, ESTIMATED_HEIGHT[image ? "image" : "file"], at ? { x: at.x + offset, y: at.y + offset } : undefined);
			offset += 28;
			const title = file.name || (image ? "image.png" : "file");
			const by = firstName(this.host.user.name);
			const block = addBlock(
				this.doc,
				image ? { type: "image", x: spot.x, y: spot.y, title, file: "", uploading: true, by } : { type: "file", x: spot.x, y: spot.y, title, file: "", size: file.size, mime: file.type || undefined, uploading: true, by },
				"upload",
			);
			this.uploads.set(block.id, 0);
			this.#blocksDirty = true;
			this.#flush();
			this.select([block.id]);
			jobs.push(this.#upload(block.id, file));
		}
		await Promise.all(jobs);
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
		const by = firstName(this.host.user.name);
		let block: Block | null = null;
		this.#edit((doc) => {
			block = addBlock(doc, file.image ? { type: "image", x: spot.x, y: spot.y, title, file: file.path, by } : { type: "file", x: spot.x, y: spot.y, title, file: file.path, size: file.size, by }, this.#origin);
		});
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
			updateBlock(doc, blockId, { file: result.path, size: result.size, uploading: undefined } as Partial<Block>, "upload");
		} catch (err) {
			deleteBlocks(doc, [blockId], "upload");
			this.host.toast(`${file.name || "The file"} could not be uploaded. ${(err as Error)?.message ?? ""}`.trim(), "error");
		} finally {
			this.uploads.delete(blockId);
			if (doc === this.doc) {
				this.#blocksDirty = true;
				this.#flush();
			}
		}
	}

	/** A bare web address becomes a link block; anything else becomes a note, read as markdown. */
	pasteText(text: string, at?: Point): void {
		const trimmed = text.trim();
		if (!trimmed) return;
		if (URL_ONLY.test(trimmed) && normalizeUrl(trimmed)) this.addLink(trimmed, undefined, at);
		else this.addNote(at, trimmed);
	}

	// ── Changing blocks ────────────────────────────────────────────────────

	deleteBlocks(ids: string[]): void {
		if (ids.length === 0) return;
		this.#edit((doc) => void deleteBlocks(doc, ids, this.#origin));
	}

	/** Deletes the selected blocks. Projects are removed through their own confirm, never by a keystroke. */
	deleteSelection(): void {
		const blocks = this.selectedBlocks;
		if (blocks.some((block) => block.type === "container")) this.host.toast('Projects are deleted from their "Delete…" action.');
		this.deleteBlocks(blocks.filter((block) => block.type !== "container").map((block) => block.id));
	}

	nudge(dx: number, dy: number): void {
		const moves = this.selectedBlocks.filter((block) => !block.parent).map((block) => ({ id: block.id, x: block.x + dx, y: block.y + dy }));
		if (moves.length === 0) return;
		if (this.readOnly) return this.refused();
		// Not through #edit: a run of arrow presses is one undo step.
		this.doc.transact(() => moveBlocks(this.doc, moves, this.#origin), this.#origin);
		this.#flush();
	}

	beginDrag(ids: Iterable<string>): void {
		this.drag = { ids: new Set(ids), dx: 0, dy: 0 };
	}

	/** Moves the dragged blocks by `dx`,`dy` (canvas px) from where they started; `pointer` picks the frame they would drop on. */
	dragTo(dx: number, dy: number, pointer: Point): void {
		if (!this.drag) return;
		this.drag = { ids: this.drag.ids, dx, dy };
		// Over a note that would take the block, the note is the target and no frame is.
		this.dropTargetId = this.noteDrop?.aim(this.drag.ids, pointer) ? null : this.#dropTargetAt(pointer, this.drag.ids);
	}

	/**
	 * Ends a drag. Dropping on a frame links or (after a confirm) moves the
	 * blocks into it and puts them back where they started; otherwise the new
	 * positions are written as one change.
	 */
	endDrag(commit: boolean): void {
		const drag = this.drag;
		const target = this.dropTargetId;
		this.dropTargetId = null;
		if (!drag) return;
		if (!commit) this.noteDrop?.cancel();
		else if (this.noteDrop?.drop([...drag.ids])) {
			// The blocks went into a note (see `note-dnd.ts`).
			this.drag = null;
			return;
		}
		if (commit && target) {
			this.drag = null;
			this.dropOn(target, [...drag.ids]);
			return;
		}
		if (commit && (drag.dx !== 0 || drag.dy !== 0)) {
			const moves = [...drag.ids].flatMap((id) => {
				const block = this.byId.get(id);
				return block ? [{ id, x: block.x + drag.dx, y: block.y + drag.dy }] : [];
			});
			this.#edit((doc) => moveBlocks(doc, moves, this.#origin));
		}
		this.drag = null;
	}

	#accepts(target: Block, block: Block): boolean {
		if (block.id === target.id || block.type === "container" || block.type === "setup" || block.type === "chatlog") return false;
		// A block the project already links is only being moved: it lands where it is let go.
		if (target.type === "container") return !target.links.includes(block.id);
		// A group takes anything that can be grouped, another group included (after a warning).
		return target.type === "context";
	}

	#dropTargetAt(pointer: Point, ids: ReadonlySet<string>): string | null {
		const dragged = [...ids].flatMap((id) => this.byId.get(id) ?? []);
		let found: string | null = null;
		for (const block of this.topLevel) {
			if ((block.type !== "container" && block.type !== "context") || ids.has(block.id)) continue;
			if (contains(this.rectOf(block), pointer) && dragged.some((b) => this.#accepts(block, b))) found = block.id;
		}
		return found;
	}

	/**
	 * Blocks were dropped on a frame. A container links them (they stay on the
	 * canvas); a context asks first, because moving in takes them off it.
	 * Returns the pending confirm for a context, otherwise null.
	 */
	dropOn(targetId: string, ids: string[]): PendingMove | null {
		const target = this.byId.get(targetId);
		if (!target || this.readOnly) return null;
		const blocks = ids.flatMap((id) => this.byId.get(id) ?? []).filter((block) => this.#accepts(target, block));
		if (blocks.length === 0) return null;
		if (target.type === "container") {
			const link = this.host.linkToContainer?.bind(this.host);
			if (link) {
				// The host copies the blocks into the container and records the link; the document is not edited here.
				const fresh = blocks.map((b) => b.id).filter((id) => !target.links.includes(id));
				if (fresh.length === 0) this.host.toast("Already linked");
				else
					void link(target.containerId, fresh).then(
						() => this.host.toast(`Linked to ${target.title}. Still on the workspace canvas.`),
						(err) => this.host.toast(`Could not link to ${target.title}. ${(err as Error)?.message ?? ""}`.trim(), "error"),
					);
				return null;
			}
			let added = 0;
			this.#edit((doc) => {
				added = linkToContainer(
					doc,
					targetId,
					blocks.map((b) => b.id),
					this.#origin,
				);
			});
			this.host.toast(added ? `Linked to ${target.title}. Still on the workspace canvas.` : "Already linked");
			return null;
		}
		if (target.type !== "context") return null;
		this.pendingMove = { contextId: targetId, title: target.title, ids: blocks.map((b) => b.id), groups: blocks.filter((b) => b.type === "context").map((b) => b.title) };
		return this.pendingMove;
	}

	confirmMove(): void {
		const move = this.pendingMove;
		this.pendingMove = null;
		if (!move) return;
		this.#edit((doc) => void moveIntoContext(doc, move.ids, move.contextId, this.#origin));
		this.select([]);
	}

	// ── Groups ─────────────────────────────────────────────────────────────

	/** The selected blocks a new group would take: everything but project frames, placeholders and chat logs. */
	readonly groupableSelection = $derived(this.selectedBlocks.filter((block) => !block.parent && isGroupable(block)));

	/**
	 * Ctrl/Cmd+G: a new group around the selected blocks, which move into it.
	 * One undo step. A selection that holds a group asks first: groups inside
	 * groups are allowed, and harder to follow.
	 */
	groupSelection(): void {
		if (this.readOnly) return this.refused();
		const blocks = this.groupableSelection;
		if (blocks.length < 2) {
			this.host.toast(blocks.length === 0 ? "Select the blocks to group first." : "Select two or more blocks to group them.");
			return;
		}
		const groups = blocks.filter((block) => block.type === "context").map((block) => block.title);
		const ids = blocks.map((block) => block.id);
		if (groups.length) this.pendingGroup = { ids, groups };
		else this.#group(ids);
	}

	confirmGroup(): void {
		const pending = this.pendingGroup;
		this.pendingGroup = null;
		if (pending) this.#group(pending.ids);
	}

	cancelGroup(): void {
		this.pendingGroup = null;
	}

	#group(ids: string[]): void {
		// Where the blocks were: at the top-left corner of what they covered or, when the group would lie over
		// something there, the nearest place where it does not.
		const members = ids.flatMap((id) => this.byId.get(id) ?? []);
		const size = groupSize(members.length);
		const spot = this.#spot(size.w, size.h, undefined, { x: Math.min(...members.map((block) => block.x)), y: Math.min(...members.map((block) => block.y)) }, new Set(ids));
		let group: Block | null = null;
		const ok = this.#edit((doc) => {
			group = groupBlocks(doc, ids, { title: this.#groupName(), by: firstName(this.host.user.name), ...spot }, this.#origin);
		});
		if (!ok || !group) return;
		const made = group as Block;
		this.select([made.id]);
		this.#reveal(this.rectOf(made));
		// Straight into its name: "Group 3" is a placeholder, not what anyone would call it.
		this.renamingId = made.id;
	}

	/** `Group`, `Group 2`, …: the first that no group on this canvas is called yet. */
	#groupName(): string {
		const taken = new Set(this.blocks.filter((block) => block.type === "context").map((block) => block.title));
		for (let n = 1; ; n++) {
			const name = n === 1 ? "Group" : `Group ${n}`;
			if (!taken.has(name)) return name;
		}
	}

	/** Ctrl/Cmd+Shift+G on one selected group: its blocks go back on the canvas where the group was, and are selected. */
	ungroupSelection(): void {
		if (this.readOnly) return this.refused();
		const group = this.singleSelection;
		if (group?.type !== "context") {
			this.host.toast("Select one group to ungroup it.");
			return;
		}
		this.ungroup(group.id);
	}

	ungroup(groupId: string): boolean {
		const group = this.byId.get(groupId);
		if (group?.type !== "context") return false;
		let members: string[] = [];
		const ok = this.#edit((doc) => {
			members = ungroupBlocks(doc, groupId, this.#origin, (block) => block.h ?? ESTIMATED_HEIGHT[block.type]);
		});
		if (!ok) return false;
		if (this.expandedId === groupId) this.collapse();
		this.select(members.filter((id) => !this.byId.get(id)?.parent));
		return true;
	}

	startRenaming(groupId: string): void {
		if (this.readOnly) return this.refused();
		if (this.byId.get(groupId)?.type !== "context") return;
		this.select([groupId]);
		this.renamingId = groupId;
	}

	/** Ends renaming a group. `null` (Escape) and an empty name keep the one it had. */
	rename(groupId: string, title: string | null): void {
		if (this.renamingId === groupId) this.renamingId = null;
		const group = this.byId.get(groupId);
		const next = title?.trim().slice(0, 80);
		if (group?.type !== "context" || !next || next === group.title) return;
		this.#edit((doc) => void updateBlock(doc, groupId, { title: next } as Partial<Block>, this.#origin));
	}

	cancelMove(): void {
		this.pendingMove = null;
	}

	/** Takes a block back out of its group and puts it beside the group ("Move out to canvas" in the expanded group). */
	moveOut(blockId: string): void {
		const block = this.byId.get(blockId);
		// Beside the group that is drawn on the canvas: the one it sits in may itself be inside another.
		const context = block?.parent ? this.byId.get(this.#frameOf(blockId) ?? block.parent) : null;
		if (!block || !context) return;
		const rect = this.rectOf(context);
		const spot = this.#spot(block.w, block.h ?? ESTIMATED_HEIGHT[block.type], undefined, { x: rect.x + rect.w + 40, y: rect.y });
		this.#edit((doc) => moveOutOfContext(doc, blockId, spot.x, spot.y, this.#origin));
		if (this.expandedChildId === blockId) this.expandedChildId = null;
	}

	/** The group under a point, the topmost when they overlap. */
	#contextAt(pointer: Point): string | null {
		let found: string | null = null;
		for (const block of this.topLevel) if (block.type === "context" && contains(this.rectOf(block), pointer)) found = block.id;
		return found;
	}

	/** The outermost group a block sits in: the one that is drawn on the canvas. */
	#frameOf(blockId: string): string | null {
		return ancestorsOf(this.doc, blockId).at(-1) ?? null;
	}

	/** Starts pulling a block out of its group. False when that is not possible. */
	beginExtract(childId: string): boolean {
		const child = this.byId.get(childId);
		const context = child?.parent ? this.byId.get(child.parent) : null;
		if (!child || context?.type !== "context") return false;
		if (this.readOnly) {
			this.refused();
			return false;
		}
		this.extract = { id: childId, from: context.id, title: this.titleOf(child), project: false, x: child.x, y: child.y, w: child.w, h: child.h ?? ESTIMATED_HEIGHT[child.type], over: this.#frameOf(childId) };
		return true;
	}

	/**
	 * Starts pulling a tile out of a project's frame: a block of the project's
	 * own canvas, on its way to this one. False when that is not possible.
	 */
	beginTake(containerBlockId: string, blockId: string): boolean {
		const frame = this.byId.get(containerBlockId);
		const preview = frame?.type === "container" ? this.#projects.get(frame.slug)?.preview : null;
		const block = preview?.blocks.find((b) => b.id === blockId);
		if (!frame || !preview || !block || !this.host.takeFromContainer) return false;
		if (this.readOnly) {
			this.refused();
			return false;
		}
		this.extract = { id: blockId, from: containerBlockId, title: preview.titleOf(block), project: true, x: frame.x, y: frame.y, w: block.w, h: block.h ?? DEFAULT_HEIGHT[block.type] ?? ESTIMATED_HEIGHT[block.type], over: containerBlockId };
		return true;
	}

	/** Where a block being pulled out counts as "still at home": the frame it came from, as drawn on the canvas. */
	#homeOf(extract: Extraction): string {
		return extract.project ? extract.from : (this.#frameOf(extract.id) ?? extract.from);
	}

	/** The pulled-out block follows the pointer (canvas px), held by its label row. */
	extractTo(pointer: Point): void {
		const extract = this.extract;
		if (!extract) return;
		const home = this.#homeOf(extract);
		const homeBlock = this.byId.get(home);
		// Still over the frame it came from: nothing would change. Otherwise a group under the pointer takes it
		// (only a block of this canvas: one from a project lands on the canvas itself).
		const over = homeBlock && contains(this.rectOf(homeBlock), pointer) ? home : extract.project ? null : this.#contextAt(pointer);
		this.extract = { ...extract, x: Math.round(pointer.x - 24), y: Math.round(pointer.y - 16), over };
		this.dropTargetId = over && over !== home ? over : null;
	}

	/**
	 * Lets go of the pulled-out block. Back on its own group (or frame)
	 * nothing changes. Anywhere else it leaves, once that is confirmed: a block
	 * of a group goes on the canvas or into the group it was let go on; a block
	 * from a project's frame comes into the workspace.
	 */
	endExtract(commit: boolean): void {
		const extract = this.extract;
		this.extract = null;
		this.dropTargetId = null;
		if (!extract || !commit || extract.over === this.#homeOf(extract)) return;
		if (this.readOnly) return this.refused();
		if (extract.project) return this.#askTake(extract);
		const block = this.byId.get(extract.id);
		const from = this.byId.get(extract.from);
		const to = extract.over ? this.byId.get(extract.over) : null;
		if (!block || from?.type !== "context") return;
		// Let go on a group that sits inside the block itself: not a move that can be made.
		if (to && (to.id === block.id || ancestorsOf(this.doc, to.id).includes(block.id))) return;
		this.pendingExtract = {
			id: block.id,
			title: this.titleOf(block),
			from: from.id,
			fromTitle: from.title,
			to: to?.id ?? null,
			toTitle: to ? this.titleOf(to) : null,
			nesting: !!to && block.type === "context",
			x: extract.x,
			y: extract.y,
		};
	}

	/** "Take out": the block leaves its group, as one undo step. */
	confirmExtract(): void {
		const pending = this.pendingExtract;
		this.pendingExtract = null;
		if (!pending) return;
		const target = pending.to;
		if (target) {
			this.#edit((doc) => void moveIntoContext(doc, [pending.id], target, this.#origin));
			return;
		}
		if (!this.#edit((doc) => moveOutOfContext(doc, pending.id, pending.x, pending.y, this.#origin))) return;
		if (this.expandedChildId === pending.id) this.expandedChildId = null;
		this.select([pending.id]);
	}

	cancelExtract(): void {
		this.pendingExtract = null;
	}

	#askTake(extract: Extraction): void {
		const frame = this.byId.get(extract.from);
		const preview = frame?.type === "container" ? this.#projects.get(frame.slug)?.preview : null;
		const block = preview?.blocks.find((b) => b.id === extract.id);
		if (frame?.type !== "container" || !preview || !block) return;
		// A group comes with everything inside it, however deep.
		const memberIds = [block.id];
		const parents: Record<string, string> = {};
		for (let i = 0; i < memberIds.length; i++) {
			const groupId = memberIds[i]!;
			for (const child of preview.blocks) {
				if (child.parent !== groupId || memberIds.includes(child.id)) continue;
				memberIds.push(child.id);
				parents[child.id] = groupId;
			}
		}
		const targetId = block.origin && this.byId.has(block.origin) ? block.origin : this.byId.has(block.id) ? block.id : null;
		this.pendingTake = { containerId: frame.containerId, projectTitle: frame.title, blockId: block.id, memberIds, parents, title: extract.title, targetId, x: extract.x, y: extract.y };
	}

	cancelTake(): void {
		if (!this.takeBusy) this.pendingTake = null;
	}

	/**
	 * "Take into the workspace": the runner writes the project's block (and
	 * its file, and what is inside a group) into the workspace. A block that is
	 * new here is then put where it was let go; one that was linked from here
	 * is updated where it is.
	 */
	async confirmTake(): Promise<void> {
		const take = this.pendingTake;
		const send = this.host.takeFromContainer?.bind(this.host);
		if (!take || !send || this.takeBusy) return;
		if (this.readOnly) {
			this.pendingTake = null;
			return this.refused();
		}
		this.takeBusy = true;
		try {
			await send(take.containerId, take.memberIds);
			const landed = take.targetId ?? take.blockId;
			const arrived = await this.#arrival(take.targetId ? [landed] : take.memberIds);
			if (!take.targetId && arrived) {
				// New here: the runner put it at the place it had on the project's canvas, and flat. Where it was dropped, and grouped as it was.
				this.#edit((doc) => {
					moveBlocks(doc, [{ id: take.blockId, x: take.x, y: take.y }], this.#origin);
					for (const [child, parent] of Object.entries(take.parents)) moveIntoContext(doc, [child], parent, this.#origin);
				});
			}
			const visible = this.byId.get(landed)?.parent ? this.#frameOf(landed) : landed;
			if (visible && this.byId.has(visible)) this.focusBlock(visible);
			this.host.toast(take.targetId ? `Synced "${take.title}" back to the workspace.` : `"${take.title}" is on the workspace canvas now. It stays in ${take.projectTitle} too.`);
		} catch (err) {
			this.host.toast(`"${take.title}" could not be taken into the workspace. ${(err as Error)?.message ?? ""}`.trim(), "error");
		} finally {
			this.takeBusy = false;
			this.pendingTake = null;
		}
	}

	/** Resolves once every one of these blocks is in the document (the runner adds them a moment after it answers); false when they do not come. */
	async #arrival(ids: string[]): Promise<boolean> {
		const deadline = Date.now() + ARRIVAL_MS;
		for (;;) {
			this.#blocksDirty = true;
			this.#flush();
			if (ids.every((id) => this.byId.has(id))) return true;
			if (Date.now() > deadline) return false;
			await new Promise((resolve) => setTimeout(resolve, 60));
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
		this.resizing = { id: blockId, ...origin, auto: block.h === undefined && !vertical };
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
			this.#edit((doc) => void updateBlock(doc, rect.id, { x: Math.round(rect.x), y: Math.round(rect.y), ...size }, this.#origin));
		}
		this.resizing = null;
	}

	/** Double-click on a grip: the height goes back to what the content asks for (a frame's to its default). */
	resetSize(blockId: string): void {
		const block = this.byId.get(blockId);
		if (!block || !this.canResize(block)) return;
		const h = DEFAULT_HEIGHT[block.type];
		if (block.h === h) return;
		this.#edit((doc) => void updateBlock(doc, blockId, { h } as Partial<Block>, this.#origin));
	}

	// ── Repositories ───────────────────────────────────────────────────────

	/** The block of a repository that is already on this canvas. */
	repoBlock(repoId: string): BlockOf<"repo"> | null {
		return this.topLevel.find((block): block is BlockOf<"repo"> => block.type === "repo" && block.repoId === repoId) ?? null;
	}

	/** Selects a block and pans it into view. */
	focusBlock(blockId: string): void {
		const block = this.byId.get(blockId);
		if (!block || block.parent) return;
		this.select([blockId]);
		this.#reveal(this.rectOf(block));
	}

	/**
	 * Puts a mounted repository on the canvas: its block goes into the first
	 * free place and is brought into view. A repository that already has a
	 * block is shown instead of added twice.
	 */
	addRepo(repo: MountedRepoInfo): Block | null {
		const existing = this.repoBlock(repo.repoId);
		if (existing) {
			this.focusBlock(existing.id);
			return existing;
		}
		// With the heights that are on screen, not the ones assumed for blocks nobody measured.
		const spot = emptySpot(
			this.topLevel.map((block) => ({ ...block, h: this.rectOf(block).h })),
			DEFAULT_WIDTH.repo,
			ESTIMATED_HEIGHT.repo,
		);
		let block: Block | null = null;
		this.#edit((doc) => {
			block = addBlock(doc, { type: "repo", x: spot.x, y: spot.y, title: repo.title, repoId: repo.repoId, slug: repo.slug, branch: repo.branch, highlights: [], by: firstName(this.host.user.name) }, this.#origin);
		});
		if (!block) return null;
		this.focusBlock((block as Block).id);
		return block;
	}

	// ── Setup blocks ───────────────────────────────────────────────────────

	/** Swaps a setup block for the real block, keeping its id and place. */
	#replaceSetup(setupId: string, build: (setup: BlockOf<"setup">) => Record<string, unknown>, also?: (doc: Y.Doc) => void): boolean {
		const setup = this.byId.get(setupId);
		if (setup?.type !== "setup") return false;
		return this.#edit((doc) => {
			const next = Block.parse({ id: setup.id, x: setup.x, y: setup.y, by: setup.by, createdAt: setup.createdAt, ...build(setup) });
			blocksMap(doc).set(setup.id, next);
			also?.(doc);
		});
	}

	cancelSetup(setupId: string): void {
		if (this.byId.get(setupId)?.type === "setup") this.deleteBlocks([setupId]);
	}

	/** "Create" on a group setup block: an empty group with the typed name. */
	createContext(setupId: string, name: string): void {
		this.#replaceSetup(setupId, () => ({ type: "context", title: name.trim() || "New group", w: DEFAULT_WIDTH.context, h: DEFAULT_HEIGHT.context }));
	}

	/** Reuses a group from another workspace: the setup block becomes the group and its blocks are copied in. */
	setContext(setupId: string, source: ContextSource): void {
		const copies: { block: Block; markdown: string | null }[] = [];
		for (const raw of source.blocks) {
			const parsed = Block.safeParse(raw);
			if (!parsed.success || parsed.data.type === "context" || parsed.data.type === "container" || parsed.data.type === "setup" || parsed.data.type === "chatlog") continue;
			const { origin: _origin, localEdit: _localEdit, ...rest } = parsed.data;
			const id = newId("blk");
			const copy = Block.safeParse(rest.type === "note" ? { ...rest, id, parent: setupId, file: undefined } : { ...rest, id, parent: setupId });
			if (copy.success) copies.push({ block: copy.data, markdown: rest.type === "note" ? (source.notes[parsed.data.id] ?? "") : null });
		}
		const fragments = new Map(copies.filter((c) => c.markdown !== null).map((c) => [c.block.id, this.#scope(c.block.id)]));
		this.#replaceSetup(
			setupId,
			() => ({ type: "context", title: source.title, source: source.workspaceName, w: DEFAULT_WIDTH.context, h: DEFAULT_HEIGHT.context }),
			(doc) => {
				for (const { block, markdown } of copies) {
					blocksMap(doc).set(block.id, block);
					const fragment = fragments.get(block.id);
					if (fragment && markdown) applyMarkdownToFragment(fragment, markdown, this.#origin);
				}
			},
		);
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
			return this.offline ? OFFLINE_TEXT : "The canvas is read-only right now.";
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
		const replaced = this.#replaceSetup(setupId, () => ({ type: "repo", title: repo.title, repoId: repo.repoId, slug: repo.slug, branch: repo.branch, highlights: [], w: DEFAULT_WIDTH.repo }));
		if (!replaced) return this.offline ? OFFLINE_TEXT : "The canvas is read-only right now.";
		this.select([setupId]);
		return null;
	}

	// ── Presence ───────────────────────────────────────────────────────────

	/** The pointer moved over the canvas (canvas coordinates), or left it (null). */
	pointerAt(point: Point | null): void {
		this.#cursor = point ? { x: Math.round(point.x), y: Math.round(point.y) } : null;
		this.#presence();
	}

	/** Announces cursor and selection, at most every 100 ms; the last state always goes out. */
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
		this.host.sendPresence(this.#cursor, [...this.selection].slice(0, 50));
	}

	/** Other people's cursors and selection outlines, placed on screen. */
	readonly people = $derived.by((): RemotePerson[] =>
		this.host.people.map((person: CanvasPerson) => ({
			key: person.socketId,
			name: firstName(person.name),
			color: avatarColor(person.userId),
			tint: personColor(person.userId),
			cursor: person.cursor ? toScreen(this.viewport, person.cursor) : null,
			outlines: person.selection.flatMap((id) => {
				const block = this.byId.get(id);
				if (!block || block.parent) return [];
				const rect = this.rectOf(block);
				const corner = toScreen(this.viewport, rect);
				return [{ id, x: corner.x, y: corner.y, w: rect.w * this.viewport.zoom, h: rect.h * this.viewport.zoom }];
			}),
		})),
	);

	destroy(): void {
		this.#detach?.();
		this.#detach = null;
		if (this.#presenceTimer) clearTimeout(this.#presenceTimer);
		this.#presenceTimer = null;
		this.#stopEffects();
		this.#close();
		for (const { preview } of this.#projects.values()) preview.destroy();
		this.#projects.clear();
	}
}
