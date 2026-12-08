import { goto } from "$app/navigation";
import { SvelteSet } from "svelte/reactivity";
import * as Y from "yjs";
import {
	addBlock,
	ancestorsOf,
	Block,
	titleOfBlock,
	freeSpot,
	placeNew,
	contextual,
	isMonitorBlock,
	updateBlock,
	AUTO_HEIGHT_CAPPED,
	DEFAULT_HEIGHT,
	MAX_AUTO_HEIGHT,
	DEFAULT_WIDTH,
	isWebView,
	WEB_VIEW_SIZE,
	type BlockOf,
} from "@yard/shared/canvas";
import type { DocProvider } from "@yard/shared/realtime";
import type { CanvasMode } from "@yard/shared/ui";
import type { CodeRoot } from "#lib/code/roots.ts";
import { fileCache, type CachedFile } from "#lib/code/file-cache.svelte.ts";
import { clock } from "./repo-status.svelte.ts";
import { repoTrees, type RepoTop } from "#lib/code/repo-tree.svelte.ts";
import { repoUpdates } from "#lib/code/repo-updates.svelte.ts";
import { openPullCounts } from "./repo-pulls.svelte.ts";
import { framesAround } from "./frames.ts";
import { personColor } from "#lib/editor/caret.ts";
import { clampZoom, ESTIMATED_HEIGHT, intersects, nearestRect, toCanvas, zoomAbout, ZOOM_STEPS, type Point, type Rect } from "./geometry.ts";
import { authorsOf, blockAuthor, type Member } from "./ownership.ts";
import type { CanvasProject } from "./host.ts";
import { projectBadge } from "./project-badge.ts";
import { testBaselines } from "#lib/code/test-baselines.svelte.ts";
import { CLEAR, CULL_MARGIN, firstName, LINKED_EXPANDABLE, NARROW_PX, plainLine, saveOwnersChoice } from "./canvas-shared.ts";
import { CanvasDoc } from "./canvas-doc.svelte.ts";

/** What the canvas shows: derived views of the blocks, their boxes and badges, selection, expanding, and the viewport. */
export abstract class CanvasView extends CanvasDoc {
	// Of the layers above (canvas-add, canvas-moves).
	abstract readonly remoteMoved: ReadonlyMap<string, Point>;
	abstract isLinkedItem(block: Block): boolean;
	abstract linkedSource(block: Block): Block | null;
	abstract canResize(block: Block): boolean;
	abstract repoBlock(repoId: string): BlockOf<"repo"> | null;
	protected abstract presence(): void;

	/** The time the blocks' "2m ago" is read against: it moves on while a block on screen uses the clock. */
	get now(): number {
		return clock.now;
	}

	/** Keeps `now` moving while a block on screen shows a time; returns what lets it stop. */
	useClock(): () => void {
		return clock.use();
	}

	/** A repository's top level, for a tall Repository block (`repoTrees`). Read in a `$derived`. */
	repoTop(slug: string): RepoTop {
		return repoTrees.get(this.host.workspaceId, slug);
	}

	/** Watches a repository for new commits on its remote (`repoUpdates`); returns what stops it. */
	watchRepoUpdates(repoId: string): () => void {
		return repoUpdates.use(this.host.workspaceId, repoId);
	}

	/** Watches a repository's test baseline (`testBaselines`); returns what stops it. */
	watchTestBaseline(repoId: string, slug: string): () => void {
		return testBaselines.use(this.host.workspaceId, repoId, slug);
	}

	/** Counts a repository's open pull requests once (`openPullCounts`). */
	readOpenPulls(repoId: string, load: (repoId: string) => Promise<unknown[]>): Promise<void> {
		return openPullCounts.read(this.host.workspaceId, repoId, load);
	}

	/** How many open pull requests a repository has, once counted. */
	openPulls(repoId: string): number | null {
		return openPullCounts.get(this.host.workspaceId, repoId);
	}

	/** A file of the workspace a code block shows, read once and kept (`fileCache`). */
	file(root: CodeRoot, path: string): CachedFile {
		return fileCache.get(this.host.workspaceId, root, path);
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
	readonly archived = $derived(this.allBlocks.filter((block) => block.archived && !block.parent).sort((a, b) => (b.archived?.at ?? "").localeCompare(a.archived?.at ?? "")));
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
		this.edit((doc) => void updateBlock(doc, blockId, { h: Math.ceil(full) } as Partial<Block>, this.origin), "resize");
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
		this.presence();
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
		this.edit((doc) => void updateBlock(doc, repoBlockId, { highlights } as Partial<Block>, this.origin), "highlight");
	}

	/** "Extract to canvas": a read-only code block for a file (or some of its lines) beside its repo block. */
	extractCode(repoBlockId: string, excerpt: { path: string; from?: number; to?: number }): Block | null {
		const repo = this.byId.get(repoBlockId);
		if (repo?.type !== "repo") return null;
		const rect = this.rectOf(repo);
		const spot = this.spot(DEFAULT_WIDTH.code, ESTIMATED_HEIGHT.code, undefined, { x: rect.x + rect.w + 40, y: rect.y + 20 });
		let block: Block | null = null;
		this.edit((doc) => {
			block = addBlock(doc, { type: "code", x: spot.x, y: spot.y, repoBlockId: repo.id, repoId: repo.repoId, path: excerpt.path, from: excerpt.from, to: excerpt.to, ...this.author }, this.origin);
		}, "extract");
		if (!block) return null;
		this.select([(block as Block).id]);
		this.reveal({ x: spot.x, y: spot.y, w: DEFAULT_WIDTH.code, h: ESTIMATED_HEIGHT.code });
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
		const spot = this.spot(DEFAULT_WIDTH.code, ESTIMATED_HEIGHT.code, undefined, rect ? { x: rect.x + rect.w + 40, y: rect.y + 20 } : undefined);
		let block: Block | null = null;
		this.edit((doc) => {
			block = addBlock(doc, { type: "code", x: spot.x, y: spot.y, repoBlockId: anchor?.id ?? "", repoId: repo.repoId, ...(anchor ? {} : { repo: repo.slug }), path: excerpt.path, from: excerpt.from, to: excerpt.to, ...this.author }, this.origin);
		}, "add code");
		return block;
	}

	/** Pans just far enough for a box (canvas coordinates) to be on screen, clear of the controls along the edges. */
	protected reveal(rect: Rect): void {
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
		this.placeInitial();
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
	protected spot(width: number, height: number, at?: Point, near?: Point, without?: ReadonlySet<string>): Point {
		if (at) return freeSpot(this.blocks, at.x, at.y);
		// The same search the runner places an agent's blocks with (`placeNew`), with the heights as drawn here.
		const measure = (block: Block) => this.rectOf(block).h;
		if (this.layout !== "free" && !near) return placeNew(this.blocks, width, height, this.layout, { measure, without, gap: 20 });
		const view = this.view;
		const zoom = this.viewport.zoom;
		const wanted = near ?? { x: view.x + (view.w - width) / 2, y: view.y + (view.h - height) / 2 - 20 / zoom };
		return placeNew(this.blocks, width, height, "free", { near: wanted, measure, without, gap: 20 });
	}
}
