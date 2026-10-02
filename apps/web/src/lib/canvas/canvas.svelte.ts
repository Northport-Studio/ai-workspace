import { untrack } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import * as Y from "yjs";
import { newId } from "@yard/shared";
import {
	addBlock,
	Block,
	blocksMap,
	blockTitle,
	deleteBlocks,
	edgesFor,
	emptySpot,
	freeSpot,
	isContextual,
	linkToContainer,
	moveBlocks,
	moveIntoContext,
	moveOutOfContext,
	noteFragmentName,
	readBlocks,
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
import { avatarColor, linkEdgePath, sourceEdgePath, type BlockAction, type CanvasEdge, type CanvasMode, type ContextBoxItem, type LinkedBlock, type ResizeGrip } from "@yard/shared/ui";
import { rangeText } from "#lib/code/roots.ts";
import { personColor } from "#lib/editor/caret.ts";
import { clampZoom, contains, ESTIMATED_HEIGHT, intersects, toCanvas, toScreen, zoomAbout, ZOOM_STEPS, type Point, type Rect, type Viewport } from "./geometry.ts";
import type { CanvasHost, CanvasPerson, MountedRepoInfo, RepoOption } from "./host.ts";
import type { NoteDropHook } from "./note-dnd.ts";

export type ContextSource = Awaited<ReturnType<CanvasHost["loadContexts"]>>[number];

/** A drop onto a context waits for this to be confirmed: moving in takes the blocks off the canvas. */
export interface PendingMove {
	contextId: string;
	title: string;
	ids: string[];
}

/** A block being pulled out of a context: where it would land, and what it is over. */
export interface Extraction {
	id: string;
	/** The context it is leaving. */
	from: string;
	/** Its box on the canvas if it were let go now. */
	x: number;
	y: number;
	w: number;
	h: number;
	/** The context under the pointer (its own included), or null over open canvas. */
	over: string | null;
}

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
/** Below this width the top controls take the whole edge. */
const NARROW_PX = 640;
/** A note with nothing in it yet: label, one line, padding. */
const EMPTY_NOTE_HEIGHT = 62;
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
export class CanvasState {
	readonly host: CanvasHost;

	sync = $state<DocSyncState>("connecting");
	/** The document on screen: the live one, or a local copy of the snapshot while the runner is offline. */
	doc = $state.raw<Y.Doc>(new Y.Doc());
	provider = $state.raw<DocProvider | null>(null);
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
	/** Files are being dragged over the canvas. */
	filesOver = $state(false);
	/** Space is held: dragging pans. */
	spaceHeld = $state(false);
	linkDialogOpen = $state(false);

	/** Upload progress (0–1) by block id, for uploads started here. */
	readonly uploads = new SvelteMap<string, number>();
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
	#teardownDoc: (() => void) | null = null;
	readonly #stopEffects: () => void;

	/** The resize in progress: the box it started from and the grip that is held. */
	#resize: { origin: Rect; handle: ResizeGrip; moved: boolean } | null = null;
	#cursor: Point | null = null;
	#presenceAt = 0;
	#presenceTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(host: CanvasHost) {
		this.host = host;
		this.#stopEffects = $effect.root(() => {
			$effect(() => {
				const snapshot = host.snapshot;
				void host.docId;
				void this.#attempt;
				untrack(() => this.#open(snapshot));
				return () => untrack(() => this.#close());
			});
			// A document that does not open is tried again.
			$effect(() => {
				if (host.snapshot) return;
				const state = this.sync;
				void this.#attempt;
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

	#open(snapshot: CanvasSnapshot | null): void {
		const doc = new Y.Doc();
		this.#scoped = new Set();
		let provider: DocProvider | null = null;
		let offState: (() => void) | null = null;

		if (snapshot) {
			doc.transact(() => {
				for (const raw of snapshot.blocks) {
					const parsed = Block.safeParse(raw);
					if (parsed.success) blocksMap(doc).set(parsed.data.id, parsed.data);
				}
			}, "snapshot");
			for (const [id, markdown] of Object.entries(snapshot.notes)) applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(id)), markdown, "snapshot");
			this.sync = "synced";
		} else {
			provider = new DocProvider(this.host.socket, this.host.docId, doc);
			this.sync = provider.state;
			offState = provider.onState((state) => (this.sync = state));
		}

		const undo = new Y.UndoManager([blocksMap(doc)], { trackedOrigins: new Set([this.#origin]), captureTimeout: 400 });
		const onBlocks = () => {
			this.#blocksDirty = true;
		};
		const onUpdate = () => this.#schedule();
		blocksMap(doc).observe(onBlocks);
		doc.on("update", onUpdate);

		this.#undo = undo;
		this.doc = doc;
		this.provider = provider;
		this.#blocksDirty = true;
		this.#flush();

		this.#teardownDoc = () => {
			blocksMap(doc).unobserve(onBlocks);
			doc.off("update", onUpdate);
			offState?.();
			undo.destroy();
			provider?.destroy();
			doc.destroy();
		};
	}

	#close(): void {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#teardownDoc?.();
		this.#teardownDoc = null;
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
		return this.host.readOnly || this.host.snapshot !== null || this.sync !== "synced";
	}

	/** Runs one user action against the document as a single undo step. Returns false when the canvas is read-only. */
	#edit(change: (doc: Y.Doc) => void): boolean {
		if (this.readOnly) return false;
		this.#undo?.stopCapturing();
		this.doc.transact(() => change(this.doc), this.#origin);
		this.#undo?.stopCapturing();
		this.#flush();
		return true;
	}

	undo(): void {
		if (this.readOnly) return;
		this.#undo?.undo();
		this.#flush();
	}

	redo(): void {
		if (this.readOnly) return;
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

	/** `IN N CONTAINER(S)` for a block that containers link to; `LOCAL EDIT` on a container canvas for one changed only there. */
	badgeFor(block: Block): string | undefined {
		if (block.localEdit) return "LOCAL EDIT";
		const count = block.type === "container" ? 0 : (this.usage.get(block.id) ?? 0);
		return count > 0 ? `IN ${count} CONTAINER${count > 1 ? "S" : ""}` : undefined;
	}

	contextItems(contextId: string): ContextBoxItem[] {
		const extracting = this.extract?.id;
		return this.childrenOf(contextId).map((child): ContextBoxItem => {
			const base = { id: child.id, title: this.titleOf(child), lifted: child.id === extracting };
			switch (child.type) {
				case "note":
					return { ...base, kind: "note", text: this.notePreview(child.id).lines.slice(1, 4).join("\n") || undefined };
				case "image":
					return { ...base, kind: "image", src: child.file && !child.uploading ? this.host.fileUrl(child.file) : undefined };
				case "file":
					return { ...base, kind: "file", meta: `${formatBytes(child.size)} · ${fileKind(child.title, child.mime)}` };
				case "link":
					return { ...base, kind: "link", meta: hostOf(child.url) };
				case "repo":
					return { ...base, kind: "repo", meta: child.branch };
				case "code":
					return { ...base, kind: "code", meta: `${child.path}${child.from === undefined ? "" : `:${rangeText(child.from, child.to)}`}` };
				default:
					return { ...base, kind: "file" };
			}
		});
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
		const remove: BlockAction[] = this.readOnly ? [] : [...unlink, { id: "delete", label: "Delete", tone: "danger" }];
		switch (block.type) {
			case "container":
				return [{ id: "open", label: "Open container" }, { id: "terminal", label: "Terminal" }, ...(this.readOnly ? [] : [{ id: "delete-container", label: "Delete…", tone: "danger" } satisfies BlockAction])];
			case "chatlog":
				return [{ id: "chat", label: "Open chat" }];
			case "setup":
				return [];
			case "repo":
				return [{ id: "explore", label: "Explore files" }, { id: "ask", label: "Ask AI" }, ...remove];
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
			case "delete":
				return void this.deleteBlocks([blockId]);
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
				else this.host.toast("Open the container to delete it.");
		}
	}

	#openContainerOf(block: Block): void {
		if (block.type === "container") return this.host.openContainer(block.containerId, block.slug);
		if (block.type !== "chatlog") return;
		const container = this.blocks.find((b): b is BlockOf<"container"> => b.type === "container" && b.containerId === block.containerId);
		if (container) this.host.openContainer(container.containerId, container.slug);
		else this.host.toast("That container was deleted. Its chat log is all that is left.");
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
	#spot(width: number, height: number, at?: Point, near?: Point): Point {
		if (at) return freeSpot(this.blocks, at.x, at.y);
		const view = this.view;
		const zoom = this.viewport.zoom;
		const wanted = near ?? { x: view.x + (view.w - width) / 2, y: view.y + (view.h - height) / 2 - 20 / zoom };
		// Inside the view and clear of the controls along its top and bottom edges; around `near` when that is where it should go.
		const area = near
			? { left: near.x - 600, top: near.y - 400, right: near.x + 600 + width, bottom: near.y + 400 + height }
			: { left: view.x + 16 / zoom, top: view.y + 60 / zoom, right: view.x + view.w - 16 / zoom, bottom: view.y + view.h - 84 / zoom };
		const taken = this.topLevel.map((block) => this.rectOf(block));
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
		const spot = this.#spot(input.w ?? DEFAULT_WIDTH[input.type], input.h ?? DEFAULT_HEIGHT[input.type] ?? ESTIMATED_HEIGHT[input.type], at);
		const ok = this.#edit((doc) => {
			block = addBlock(doc, { ...input, x: spot.x, y: spot.y, by: firstName(this.host.user.name) } as NewBlock, this.#origin);
		});
		if (!ok || !block) return null;
		this.select([(block as Block).id]);
		return block;
	}

	addNote(at?: Point, markdown = ""): Block | null {
		if (this.readOnly) return null;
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
		return this.#add({ type: "link", x: 0, y: 0, url: href, title: title?.trim() || displayUrl(href) }, at) !== null;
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
		if (this.readOnly) return;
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

	/** Deletes the selected blocks. Containers are removed through their own confirm, never by a keystroke. */
	deleteSelection(): void {
		const blocks = this.selectedBlocks;
		if (blocks.some((block) => block.type === "container")) this.host.toast('Containers are deleted from their "Delete…" action.');
		this.deleteBlocks(blocks.filter((block) => block.type !== "container").map((block) => block.id));
	}

	nudge(dx: number, dy: number): void {
		const moves = this.selectedBlocks.filter((block) => !block.parent).map((block) => ({ id: block.id, x: block.x + dx, y: block.y + dy }));
		if (moves.length === 0 || this.readOnly) return;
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
		// A block the container already links is only being moved: it lands where it is let go.
		if (target.type === "container") return !target.links.includes(block.id);
		return target.type === "context" && block.type !== "context";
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
		this.pendingMove = { contextId: targetId, title: target.title, ids: blocks.map((b) => b.id) };
		return this.pendingMove;
	}

	confirmMove(): void {
		const move = this.pendingMove;
		this.pendingMove = null;
		if (!move) return;
		this.#edit((doc) => void moveIntoContext(doc, move.ids, move.contextId, this.#origin));
		this.select([]);
	}

	cancelMove(): void {
		this.pendingMove = null;
	}

	/** Takes a block back out of its context and puts it beside the context. */
	moveOut(blockId: string): void {
		const block = this.byId.get(blockId);
		const context = block?.parent ? this.byId.get(block.parent) : null;
		if (!block || !context) return;
		const rect = this.rectOf(context);
		const spot = this.#spot(block.w, block.h ?? ESTIMATED_HEIGHT[block.type], undefined, { x: rect.x + rect.w + 40, y: rect.y });
		this.#edit((doc) => moveOutOfContext(doc, blockId, spot.x, spot.y, this.#origin));
		if (this.expandedChildId === blockId) this.expandedChildId = null;
	}

	/** Lets go of a context's tile on another context, or on the canvas. */
	#contextAt(pointer: Point): string | null {
		let found: string | null = null;
		for (const block of this.topLevel) if (block.type === "context" && contains(this.rectOf(block), pointer)) found = block.id;
		return found;
	}

	/** Starts pulling a block out of its context. False when that is not possible. */
	beginExtract(childId: string): boolean {
		const child = this.byId.get(childId);
		const context = child?.parent ? this.byId.get(child.parent) : null;
		if (this.readOnly || !child || context?.type !== "context") return false;
		this.extract = { id: childId, from: context.id, x: child.x, y: child.y, w: child.w, h: child.h ?? ESTIMATED_HEIGHT[child.type], over: context.id };
		return true;
	}

	/** The pulled-out block follows the pointer (canvas px), held by its label row. */
	extractTo(pointer: Point): void {
		const extract = this.extract;
		if (!extract) return;
		const over = this.#contextAt(pointer);
		this.extract = { ...extract, x: Math.round(pointer.x - 24), y: Math.round(pointer.y - 16), over };
		this.dropTargetId = over && over !== extract.from ? over : null;
	}

	/**
	 * Lets go of the pulled-out block: on open canvas it becomes a block there,
	 * on another context it moves into that one, and back on its own context
	 * nothing changes.
	 */
	endExtract(commit: boolean): void {
		const extract = this.extract;
		this.extract = null;
		this.dropTargetId = null;
		if (!extract || !commit || extract.over === extract.from) return;
		const target = extract.over;
		if (target) {
			this.#edit((doc) => void moveIntoContext(doc, [extract.id], target, this.#origin));
			return;
		}
		if (!this.#edit((doc) => moveOutOfContext(doc, extract.id, extract.x, extract.y, this.#origin))) return;
		if (this.expandedChildId === extract.id) this.expandedChildId = null;
		this.select([extract.id]);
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

	/** "Create" on a context setup block: an empty context with the typed name. */
	createContext(setupId: string, name: string): void {
		this.#replaceSetup(setupId, () => ({ type: "context", title: name.trim() || "New context", w: DEFAULT_WIDTH.context, h: DEFAULT_HEIGHT.context }));
	}

	/** Reuses a context from another workspace: the setup block becomes the context and its blocks are copied in. */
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

	/** Mounts a repository and turns the setup block into its repo block. */
	async setRepo(setupId: string, option: RepoOption): Promise<boolean> {
		return this.#mountRepo(setupId, () => this.host.addRepo(option.id), option.label);
	}

	/** Creates a repository on GitHub, mounts it, and turns the setup block into its repo block. */
	async createRepo(setupId: string, name: string): Promise<boolean> {
		const create = this.host.createRepo?.bind(this.host);
		const trimmed = name.trim().replace(/\s+/g, "-");
		if (!create || !trimmed) return false;
		return this.#mountRepo(setupId, () => create(trimmed), trimmed);
	}

	async #mountRepo(setupId: string, mount: () => Promise<{ repoId: string; slug: string; title: string; branch: string }>, label: string): Promise<boolean> {
		if (this.readOnly) return false;
		try {
			const repo = await mount();
			return this.#replaceSetup(setupId, () => ({ type: "repo", title: repo.title, repoId: repo.repoId, slug: repo.slug, branch: repo.branch, highlights: [], w: DEFAULT_WIDTH.repo }));
		} catch (err) {
			this.host.toast(`${label} could not be added. ${(err as Error)?.message ?? ""}`.trim(), "error");
			return false;
		}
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
		if (this.#presenceTimer) clearTimeout(this.#presenceTimer);
		this.#presenceTimer = null;
		this.#stopEffects();
	}
}
