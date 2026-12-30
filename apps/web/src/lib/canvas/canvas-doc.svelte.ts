import { SvelteMap, SvelteSet } from "svelte/reactivity";
import * as Y from "yjs";
import {
	archivedIds,
	Block,
	blocksMap,
	deleteBlocks,
	edgesMap,
	readEdges,
	readSettings,
	settingsMap,
	type CanvasLayout,
	type Edge,
	getBlock,
	isOnCanvas,
	noteFragmentName,
	readBlocks,
	updateBlock,
	type CanvasSnapshot,
} from "@yard/shared/canvas";
import { applyMarkdownToFragment, docLines, docText, fragmentToMarkdown, fragmentToNode } from "@yard/shared/doc";
import { DocProvider, type DocSyncState } from "@yard/shared/realtime";
import type { CanvasMode, NotePreviewLine } from "@yard/shared/ui";
import type { CommentsState } from "#lib/comments/comments.svelte.ts";
import { framesAround, layoutFrames, type FrameLayout } from "./frames.ts";
import { personColor } from "#lib/editor/caret.ts";
import { intersects, type Point, type Rect, type Viewport } from "./geometry.ts";
import type { CanvasHost } from "./host.ts";
import type { MirrorSources } from "./mirrors.svelte.ts";
import type { MonitorBlocks } from "./monitor-blocks.svelte.ts";
import type { SpecBlocks } from "./spec-blocks.svelte.ts";
import type { BlockChats } from "./block-chats.svelte.ts";
import type { StatBlocks } from "./stat-blocks.svelte.ts";
import type { PrototypeBlocks } from "./prototype-blocks.svelte.ts";
import type { NoteDropHook } from "./note-dnd.ts";
import { nextUndo } from "./timeline.ts";
import { loadViewport } from "./viewport-memory.ts";
import { byCreation, firstName, LAGGING_TEXT, OFFLINE_TEXT, REFUSAL_QUIET_MS, savedLabel, STALL_MAX_MS, STALL_MS, type CanvasHistory, type Opened, type PendingDelete, type PendingTake, type ProjectMenu, type SavedStep } from "./canvas-shared.ts";

/** The bottom layer of `CanvasState`: its fields, the document (opening, syncing, undo and redo) and note text. */
export abstract class CanvasDoc {
	readonly host: CanvasHost;

	/**
	 * Where the project's objects live (`/<org>/<project>`), set by the Canvas app's page (A52). Blocks then open the
	 * object they stand for: a prototype its `.yproto` page, a file its Files path, a flow or cron monitor its
	 * automation, an environment the health checks. Null on a page that keeps the old views.
	 */
	objectsBase = $state<string | null>(null);

	/** The Files address of a path of the project, under `objectsBase`. Null without one. */
	objectFileHref(path: string): string | null {
		if (!this.objectsBase) return null;
		const tail = path.split("/").filter(Boolean).map(encodeURIComponent).join("/");
		return `${this.objectsBase}/files${tail ? `/${tail}` : ""}`;
	}

	/** A prototype's own page (`.yproto`), which takes the block's id; `screen` starts it on that screen. Null without a base. */
	objectPrototypeHref(blockId: string, screen?: string | null): string | null {
		if (!this.objectsBase) return null;
		return `${this.objectsBase}/prototypes/${encodeURIComponent(blockId)}${screen ? `?screen=${encodeURIComponent(screen)}` : ""}`;
	}

	sync = $state<DocSyncState>("connecting");
	/** The document on screen: the live one, or a local copy of the snapshot while the runner is offline. */
	doc = $state.raw<Y.Doc>(new Y.Doc());
	provider = $state.raw<DocProvider | null>(null);
	/** The document on screen is the stored copy, not the live one. */
	showingSnapshot = $state(false);
	/** The document is being read from the server again while the one on screen stays up; nothing is editable until it has arrived. */
	refreshing = $state(false);
	blocks = $state.raw<Block[]>([]);
	/** What the document links, between blocks it has: a spec to what it is about. Not drawn. */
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
	protected attempt = $state(0);
	/** First syncs in a row that timed out. */
	protected stalls = 0;
	protected readonly origin = { canvas: true };
	protected undoManager: Y.UndoManager | null = null;
	/** What the change being made is called, for the undo step it becomes ("move", "organize"). */
	protected label: string | null = null;
	/** Uploads that finished (or failed) while their block was undone: settled when the block comes back. */
	readonly #uploaded = new Map<string, { path: string; size: number } | "failed">();
	#scoped = new Set<string>();
	protected blocksDirty = false;
	#frame = 0;
	/** The document on screen and the one being read to replace it. */
	protected shown: Opened | null = null;
	#next: Opened | null = null;
	protected wasOffline = false;
	/** The canvas whose view has been placed (restored or fitted) since it opened; its view is remembered from then on. */
	protected placed: string | null = null;
	#refusedAt = -Infinity;
	/** Asked of the toolbar from outside the canvas (a step of Quick start): the repository picker opens. The canvas page clears it. */
	toolRequest = $state<"repo" | null>(null);
	/** "Show on sheet…": the sheets menu, for these blocks, hanging from `anchor`. */
	sheetMenu = $state.raw<{ ids: string[]; anchor: HTMLElement } | null>(null);

	constructor(host: CanvasHost) {
		this.host = host;
	}

	// Made by `CanvasState`, which hands them the canvas.
	abstract readonly comments: CommentsState;
	abstract readonly mirrors: MirrorSources;
	abstract readonly monitors: MonitorBlocks;
	abstract readonly specs: SpecBlocks;
	abstract readonly blockChats: BlockChats;
	abstract readonly stats: StatBlocks;
	abstract readonly prototypes: PrototypeBlocks;

	// Of the layers above (canvas-view, canvas-moves).
	abstract readonly heightOf: (block: Block) => number;
	abstract get view(): Rect;
	abstract rectOf(block: Block): Rect;
	abstract select(ids: Iterable<string>): void;
	abstract collapse(): void;
	abstract fit(): void;
	abstract endDrag(commit: boolean): void;
	abstract endResize(commit: boolean): void;
	protected abstract reveal(rect: Rect): void;
	protected abstract dissolveGroups(): void;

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
	protected open(snapshot: CanvasSnapshot | null, docId: string): void {
		this.#dispose(this.#next);
		this.#next = null;
		this.refreshing = false;
		const shown = this.shown;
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
				this.stalls = 0;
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
			this.stalls++;
			this.attempt++;
		}, Math.min(STALL_MAX_MS, STALL_MS * 2 ** this.stalls));
		next.stop.push(() => clearTimeout(timer));
		settle(provider.state);
	}

	/** Puts a built document on screen in place of the one that was there. */
	#show(opened: Opened): void {
		const { doc, provider } = opened;
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#carryOver(this.shown, opened);
		this.#dispose(this.shown);
		this.#scoped = new Set();

		this.sync = provider ? provider.state : "synced";
		opened.synced ||= provider?.state === "synced";
		if (provider)
			opened.stop.push(
				provider.onState((state) => {
					this.sync = state;
					if (state === "synced") {
						opened.synced = true;
						this.placeInitial();
					}
				}),
			);

		const undo = new Y.UndoManager([blocksMap(doc), edgesMap(doc)], { trackedOrigins: new Set([this.origin]), captureTimeout: 400 });
		// Every step is named for the toolbar ("Undo move"). A step that is undone keeps its name on the redo stack, and back.
		const named = ({ stackItem }: { stackItem: Y.UndoManager["undoStack"][number] }) => {
			if (!undo.undoing && !undo.redoing) {
				if (!stackItem.meta.has("label")) stackItem.meta.set("label", this.label ?? "change");
				// When it was last added to: Undo weighs it against saved changes by this (`timeline.ts`).
				stackItem.meta.set("at", Date.now());
				// A new step: what was undone, here or in the saved history, can no longer be done again.
				if (this.#redoOrder.length) this.#redoOrder = [];
			}
			this.syncHistory();
		};
		const moved = ({ stackItem, type }: { stackItem: Y.UndoManager["undoStack"][number]; type: "undo" | "redo" }) => {
			const into = (type === "undo" ? undo.redoStack : undo.undoStack).at(-1);
			if (into && into !== stackItem) for (const [key, value] of stackItem.meta) into.meta.set(key, value);
			// A step done again is the newest thing that happened: the next Undo takes it back first.
			if (type === "redo" && into) into.meta.set("at", Date.now());
			this.syncHistory();
		};
		const cleared = () => this.syncHistory();
		undo.on("stack-item-added", named);
		undo.on("stack-item-updated", named);
		undo.on("stack-item-popped", moved);
		undo.on("stack-cleared", cleared);
		const onBlocks = () => {
			this.blocksDirty = true;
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

		this.shown = opened;
		this.undoManager = undo;
		this.#since = Date.now();
		this.syncHistory();
		this.doc = doc;
		this.provider = provider;
		this.showingSnapshot = opened.snapshot;
		this.blocksDirty = true;
		this.flush();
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

	protected close(): void {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#dispose(this.#next);
		this.#next = null;
		this.#dispose(this.shown);
		this.shown = null;
		this.undoManager = null;
		this.syncHistory();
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
		if (!this.stored.get(id)?.parent) return;
		this.blocksDirty = true;
		this.#schedule();
	}

	#schedule(): void {
		if (this.#frame) return;
		this.#frame = requestAnimationFrame(() => {
			this.#frame = 0;
			this.flush();
		});
	}

	protected flush(): void {
		this.#textRevision++;
		if (!this.blocksDirty) return;
		this.blocksDirty = false;
		// A project's frame, which older documents may still hold, is not part of the canvas: it is never drawn,
		// selected, counted or measured. (A group placeholder of that age is read as an empty group, see `upgradeBlock`.)
		const all = readBlocks(this.doc).filter(isOnCanvas).sort(byCreation);
		this.allBlocks = all;
		// An archived block, and what is inside an archived group, is not drawn: the "Archived" list brings it back.
		// A mirror turned off on this sheet is not drawn either, unless "Show hidden" is on.
		const archived = archivedIds(all);
		const blocks = all.filter((block) => !archived.has(block.id) && (this.host.showHidden || !(block.type === "mirror" && block.hidden)));
		// Members of a frame are drawn on the canvas, at the frame's place plus their own: the blocks hold where they are drawn.
		const frames = layoutFrames(blocks, this.heightOf);
		this.frames = frames;
		this.stored = new Map(blocks.map((block) => [block.id, block]));
		this.blocks = blocks.map((block) => {
			const box = frames.abs.get(block.id);
			if (!box || (!block.parent && block.type !== "context")) return block;
			return { ...block, x: box.x, y: box.y, ...(block.type === "context" ? { w: box.w, h: box.h } : {}) } as Block;
		});
		this.monitors.connectorsChanged(this.shown?.docId ?? this.host.docId, this.connectors, this.stored);
		this.connectors = readEdges(this.doc);
		this.dissolveGroups();
		this.layout = readSettings(this.doc).layout;
		const ids = new Set<string>();
		for (const block of blocks) ids.add(block.id);
		// Archived notes too: undoing a change to one, or restoring it, needs its text in the history's scope.
		for (const block of all) if (block.type === "note") this.scope(block.id);
		// Things that pointed at a block someone removed, or moved into a context (it is no longer on the canvas to be selected).
		const selectable = (id: string) => ids.has(id);
		if ([...this.selection].some((id) => !selectable(id))) this.select([...this.selection].filter(selectable));
		if (this.expandedId && !ids.has(this.expandedId)) this.collapse();
		for (const id of this.heights.keys()) if (!ids.has(id)) this.heights.delete(id);
		if (this.#uploaded.size) this.#settleUploads(blocks);
		this.placeInitial();
	}

	/**
	 * Places the view once per canvas, the first moment its size and its blocks are both known: back where it was
	 * left when that still shows a block, else the view it starts with when that shows one, otherwise fitted around
	 * every block (or, when they are too far apart for that, on the block nearest the middle). An empty canvas keeps
	 * the view it starts with. A live document that replaces the snapshot shown first does not move the view again.
	 */
	protected placeInitial(): void {
		const shown = this.shown;
		if (!shown || this.placed === shown.docId || this.blocksDirty || this.size.w === 0 || this.size.h === 0) return;
		// A live document that has not arrived yet holds nothing to place the view by.
		if (!shown.snapshot && !shown.synced) return;
		this.placed = shown.docId;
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
				this.reveal(rects.reduce((best, rect) => (distance(rect) < distance(best) ? rect : best)));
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
			if (result) queueMicrotask(() => this.finishUpload(this.doc, block.id, result));
		}
	}

	/**
	 * Writes what an upload ended with onto its block. It becomes part of the step that added the block, so Undo of
	 * the add still takes the block away (Yjs would not delete a value that a change of another origin replaced), and
	 * Redo brings it back with its file. The result is remembered for as long as the canvas is open, see `#settleUploads`.
	 */
	protected finishUpload(doc: Y.Doc, blockId: string, result: { path: string; size: number } | "failed"): void {
		if (doc !== this.doc) return;
		this.#uploaded.set(blockId, result);
		const block = getBlock(doc, blockId);
		// Undone meanwhile (the file stays where it was uploaded), or already settled.
		if ((block?.type !== "image" && block?.type !== "file") || !block.uploading) return;
		const change = () => (result === "failed" ? void deleteBlocks(doc, [blockId], this.origin) : void updateBlock(doc, blockId, { file: result.path, size: result.size, uploading: undefined } as Partial<Block>, this.origin));
		const undo = this.undoManager;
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
				doc.transact(change, this.origin);
			} finally {
				undo.redoing = false;
			}
			const extra = undo.undoStack.length > before ? undo.undoStack.pop()! : null;
			if (extra) {
				into.insertions = Y.mergeDeleteSets([into.insertions, extra.insertions]);
				into.deletions = Y.mergeDeleteSets([into.deletions, extra.deletions]);
			}
			this.syncHistory();
		}
		if (result === "failed") this.#uploaded.delete(blockId);
		this.blocksDirty = true;
		this.flush();
	}

	/** Puts a note's text under undo. Done before the note is first written so its creation is one step. */
	protected scope(noteId: string): Y.XmlFragment {
		const fragment = this.doc.getXmlFragment(noteFragmentName(noteId));
		if (!this.#scoped.has(noteId)) {
			this.#scoped.add(noteId);
			this.undoManager?.addToScope(fragment);
		}
		return fragment;
	}

	/** Who a block made here is by: the first name it shows, and the user id its ownership marker goes by. */
	protected get author(): { by: string; byId: string } {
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
	protected halt(): void {
		if (this.drag) this.endDrag(false);
		if (this.resizing) this.endResize(false);
		this.dropTargetId = null;
		this.dropHint = null;
		this.projectDropId = null;
		this.projectMenu = null;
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
	protected edit(change: (doc: Y.Doc) => void, label = "change"): boolean {
		if (this.readOnly) {
			this.refused();
			return false;
		}
		this.undoManager?.stopCapturing();
		this.label = label;
		try {
			this.doc.transact(() => change(this.doc), this.origin);
		} finally {
			this.label = null;
		}
		this.undoManager?.stopCapturing();
		this.flush();
		return true;
	}

	protected syncHistory(): void {
		const undo = this.undoManager;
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
		if (!this.undoManager?.undoStack.length) return;
		if (this.undoManager.undo()) this.#redoOrder = [...this.#redoOrder, "local"];
		this.blocksDirty = true;
		this.flush();
		this.syncHistory();
	}

	/** Does again what Undo last took back: this session's step, or a saved change (the canvas goes to that commit again). */
	redo(): void {
		if (this.readOnly) return this.refused();
		if (this.historyBusy) return;
		const last = this.#redoOrder.at(-1);
		if (last === undefined) return;
		if (last !== "local") return void this.#restoreSaved(last, "redo");
		this.#redoOrder = this.#redoOrder.slice(0, -1);
		this.undoManager?.redo();
		this.blocksDirty = true;
		this.flush();
		this.syncHistory();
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
		this.undoManager?.stopCapturing();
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
		return this.edit((doc) => change({ doc, origin: this.origin, ...this.author, fragment: (noteId) => this.scope(noteId) }), label);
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
	protected allBlocks = $state.raw<Block[]>([]);
	/** Some mirror here is turned off: the toolbar offers "Show hidden". */
	readonly hasHidden = $derived(this.allBlocks.some((block) => block.type === "mirror" && block.hidden));
	/** Blocks on the canvas itself, not in a frame. A frame's members are drawn too, inside it (`visible`). */
	readonly topLevel = $derived(this.blocks.filter((block) => !block.parent));
	/** Where frames and their members are drawn, as the document was last read. */
	protected frames: FrameLayout = { abs: new Map(), rel: new Map(), legacy: new Set() };
	/** The blocks as the document holds them: a member's place is relative to its frame there. */
	protected stored = new Map<string, Block>();
	/** How many frames a block sits in. */
	depthOf(block: Block): number {
		return framesAround(this.byId, block.id).length;
	}
}
