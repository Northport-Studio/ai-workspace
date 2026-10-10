/**
 * Spec blocks on a board: adding one (alone, or from a selection it is then
 * connected to), the blocks it is about (connectors that touch it), the
 * panel it opens in, and what it shows.
 *
 * A spec is a draft of its own until "Write spec" makes a project from it:
 * its text is then the block's note fragment (`note:<id>`), saved by the
 * runner to `canvas/<id>.md`. Once it has a project, block and project show
 * one document: the project's spec (`spec` in `ctr:<ws>:<slug>`), read and
 * written here through a subscription to that document, kept for as long as
 * the block is on the canvas. Deleting the project gives the block its draft
 * back (the API copies the text and clears `containerId`).
 */
import { untrack } from "svelte";
import * as Y from "yjs";
import { newId } from "@yard/shared";
import { addBlock, blockTitle, connectBlocks, DEFAULT_WIDTH, disconnect, docIds, isContextual, placeNew, SPEC_FRAGMENT, specCountLine, specCounts, specLinks, specSummary, type Block, type BlockOf } from "@yard/shared/canvas";
import { applyMarkdownToFragment, applyNodeToFragment, emptyNoteNode, fragmentToMarkdown } from "@yard/shared/doc";
import { DocProvider, type DocSyncState } from "@yard/shared/realtime";
import type { CanvasEdge, SpecLink, StatusTone } from "@yard/shared/ui";
import { linkEdgePath } from "@yard/shared/ui";
import type { CanvasState } from "./canvas.svelte.ts";
import type { CanvasProject } from "./host.ts";
import type { Point } from "./geometry.ts";

/** How wide the opened spec is along the right of the board. */
export const SPEC_PANEL_WIDTH = 560;

/** The room a new spec block is given when it is placed: about what it takes once it has a title, a paragraph and a picture. */
const SPEC_HEIGHT = 400;

/** What kind a linked block is called on its chip. A file is called by its name alone. */
const CHIP_KIND: Partial<Record<Block["type"], string>> = {
	note: "Note",
	link: "Link",
	image: "Image",
	repo: "Repository",
	context: "Group",
	tree: "Tree",
	flow: "Flow",
	cron: "Cron monitor",
	insight: "Insight",
	environment: "Environment",
	spec: "Spec",
	prototype: "Prototype",
	stat: "Stat",
	mirror: "Block",
};

interface Source {
	doc: Y.Doc;
	provider: DocProvider;
	state: DocSyncState;
	stop: () => void;
}

/** A spec block as it is shown: on the canvas, in a list and in its panel. */
export interface SpecView {
	title: string;
	paragraph: string;
	/** The first picture, where the browser loads it from. */
	image: { src: string; alt: string } | null;
	/** "3 linked blocks, 4 criteria, 1 image". */
	counts: string;
	criteria: { done: number; total: number };
	/** The blocks it is about, as chips. */
	links: SpecLink[];
	/** The project made from it, while there is one; its status word is the block's state. */
	project: (CanvasProject & { label: string; tone: StatusTone }) | null;
	/** The text to edit: the block's own draft, or the project's spec. Null while that is not readable. */
	fragment: Y.XmlFragment | null;
	/** The connection of the document `fragment` is in. */
	provider: DocProvider | null;
	/** The project's slug when the text (and its pictures) live in the project. */
	container: string | null;
	/** The text may be changed here. */
	editable: boolean;
	loading: boolean;
	error: string | null;
}

export class SpecBlocks {
	/** The spec whose panel is open. */
	openId = $state<string | null>(null);
	/** "Link a block" was pressed in the panel of this spec: the next block pressed on the board is linked to it. */
	linkingFor = $state<string | null>(null);
	/** A connector being dragged out of a spec block: where the pointer is (canvas px) and the block under it. */
	drag = $state.raw<{ from: string; to: Point; over: string | null } | null>(null);
	/** A spec that was just added: its panel opens with the caret in its title. */
	focusId = $state<string | null>(null);

	readonly #sources = new Map<string, Source>();
	/** Bumped when a project's document changes or its subscription does. */
	#revision = $state(0);
	readonly #stop: () => void;

	constructor(private readonly canvas: CanvasState) {
		this.#stop = $effect.root(() => {
			// One subscription per project a spec block here mirrors, while that project's document can be opened.
			$effect(() => {
				const wanted = new Set<string>();
				for (const block of canvas.blocks) {
					if (block.type !== "spec") continue;
					const project = this.projectOf(block);
					if (project && !project.closed && project.openable !== false) wanted.add(docIds.container(canvas.host.workspaceId, project.slug));
				}
				untrack(() => this.#follow(wanted));
			});
			// The open spec, or the one being linked, was deleted.
			$effect(() => {
				if (this.openId && !canvas.byId.has(this.openId) && canvas.sync === "synced") untrack(() => this.close());
				if (this.linkingFor && !canvas.byId.has(this.linkingFor)) this.linkingFor = null;
			});
		});
	}

	#follow(docIdsWanted: ReadonlySet<string>): void {
		for (const [docId, source] of [...this.#sources]) {
			if (docIdsWanted.has(docId)) continue;
			source.stop();
			this.#sources.delete(docId);
		}
		for (const docId of docIdsWanted) {
			if (this.#sources.has(docId)) continue;
			const doc = new Y.Doc();
			const provider = new DocProvider(this.canvas.host.socket, docId, doc);
			const source: Source = { doc, provider, state: provider.state, stop: () => {} };
			const bump = () => this.#revision++;
			const offState = provider.onState((state) => {
				source.state = state;
				bump();
			});
			doc.on("update", bump);
			source.stop = () => {
				offState();
				doc.off("update", bump);
				provider.destroy();
				doc.destroy();
			};
			this.#sources.set(docId, source);
		}
		this.#revision++;
	}

	/** The project a spec block was made into, while it exists (a deleted one leaves the block a draft again). */
	projectOf(block: BlockOf<"spec">): CanvasProject | null {
		if (!block.containerId) return null;
		return this.canvas.host.projects?.find((project) => project.id === block.containerId) ?? null;
	}

	/** The Markdown a spec block shows right now, and where it is read from. */
	#text(block: BlockOf<"spec">): { markdown: string; fragment: Y.XmlFragment | null; provider: DocProvider | null; container: string | null; loading: boolean; error: string | null; live: boolean } {
		const canvas = this.canvas;
		const project = this.projectOf(block);
		const own = () => ({ markdown: canvas.noteMarkdown(block.id), fragment: canvas.noteFragment(block.id), provider: canvas.provider });
		// No project, or one whose document is in the archive: the block's own text (what the spec said when it was closed).
		if (!project || project.closed) return { ...own(), container: null, loading: false, error: null, live: !project };
		void this.#revision;
		const source = this.#sources.get(docIds.container(canvas.host.workspaceId, project.slug));
		// Being set up on the runner: the draft it starts from is shown meanwhile, read-only.
		if (!source || source.state === "connecting") return { ...own(), container: null, loading: project.openable !== false && !canvas.noteMarkdown(block.id).trim(), error: null, live: false };
		if (source.state === "unavailable") return { ...own(), container: null, loading: false, error: canvas.noteMarkdown(block.id).trim() ? null : "The project's spec cannot be opened right now.", live: false };
		const fragment = source.doc.getXmlFragment(SPEC_FRAGMENT);
		return { markdown: fragmentToMarkdown(fragment), fragment, provider: source.provider, container: project.slug, loading: false, error: null, live: true };
	}

	/** The blocks a spec is about: the other end of each of its connectors, in the order they were drawn. */
	linksOf(specId: string): Block[] {
		return specLinks(this.canvas.connectors, specId).flatMap((id) => this.canvas.byId.get(id) ?? []);
	}

	titleOf(block: BlockOf<"spec">): string {
		return specSummary(this.#text(block).markdown).title || block.title || "Untitled spec";
	}

	view(block: BlockOf<"spec">): SpecView {
		const canvas = this.canvas;
		const text = this.#text(block);
		const project = this.projectOf(block);
		const summary = specSummary(text.markdown);
		const counts = specCounts(text.markdown);
		const links = this.linksOf(block.id);
		return {
			title: summary.title,
			paragraph: summary.paragraph,
			image: summary.image ? { src: canvas.host.fileUrl(summary.image.path, text.container ?? undefined), alt: summary.image.title || "Picture in the spec" } : null,
			counts: specCountLine({ links: links.length, criteria: counts.criteria, images: counts.images }),
			criteria: { done: counts.done, total: counts.criteria },
			links: links.map((other) => ({ id: other.id, kind: other.type === "file" || other.type === "code" ? undefined : (CHIP_KIND[other.type] ?? undefined), title: canvas.titleOf(other) || blockTitle(other), mono: other.type === "file" || other.type === "code" || other.type === "repo" })),
			project: project ? { ...project, label: project.statusLabel, tone: project.tone ?? "neutral" } : null,
			fragment: text.loading || text.error ? null : text.fragment,
			provider: text.provider,
			container: text.container,
			editable: !canvas.readOnly && text.live,
			loading: text.loading,
			error: text.error,
		};
	}

	// ── Adding ─────────────────────────────────────────────────────────────

	/**
	 * Adds a spec block: at `at`, else next to `near` (the blocks it is made from), else in a free place in view.
	 * It starts as an empty title and an empty line (which say what to write), is connected to each of `links`, and
	 * opens to be written in, the caret in its title. One undo step. Nothing is made on the server but the block.
	 */
	add(options: { at?: Point; links?: Block[]; markdown?: string; open?: boolean } = {}): Block | null {
		const canvas = this.canvas;
		if (canvas.readOnly) {
			canvas.refused();
			return null;
		}
		// A block inside a group is linked through its group.
		const links = [...new Map((options.links ?? []).map((block) => this.#top(block)).filter(isContextual).map((block) => [block.id, block])).values()];
		const w = DEFAULT_WIDTH.spec;
		const measure = (block: Block) => canvas.rectOf(block).h;
		// Next to what it is about: to the right of the selection, level with its top.
		const boxes = links.map((block) => canvas.rectOf(block));
		const near = boxes.length ? { x: Math.max(...boxes.map((box) => box.x + box.w)) + 60, y: Math.min(...boxes.map((box) => box.y)) } : undefined;
		const view = canvas.view;
		const spot = options.at ?? placeNew(canvas.blocks, w, SPEC_HEIGHT, near ? "free" : canvas.layout, { near: near ?? (canvas.layout === "free" ? { x: view.x + (view.w - w) / 2, y: view.y + (view.h - SPEC_HEIGHT) / 2 - 20 } : undefined), measure, gap: 20 });
		const id = newId("blk");
		let made: Block | null = null;
		canvas.editNotes(({ doc, origin, by, byId, fragment }) => {
			const text = fragment(id);
			made = addBlock(doc, { type: "spec", id, x: spot.x, y: spot.y, title: "", by, byId }, origin);
			if (options.markdown?.trim()) applyMarkdownToFragment(text, options.markdown, origin);
			else applyNodeToFragment(text, emptyNoteNode(), origin);
			for (const other of links) connectBlocks(doc, id, other.id, { by, byId }, origin);
		}, "add spec");
		if (!made) return null;
		canvas.select([id]);
		canvas.revealBlock(id);
		if (options.open !== false) {
			this.focusId = options.markdown?.trim() ? null : id;
			this.open(id);
		}
		return made;
	}

	/** "Create spec" on a selection: a spec block next to it, connected to each selected block, opened to be written in. */
	createFrom(blocks: Block[]): Block | null {
		return this.add({ links: blocks.filter((block) => block.type !== "spec") });
	}

	// ── The panel ──────────────────────────────────────────────────────────

	open(id: string): void {
		const block = this.canvas.byId.get(id);
		if (block?.type !== "spec") return;
		// One thing open over the board at a time.
		if (this.canvas.expandedId) this.canvas.collapse();
		if (this.linkingFor && this.linkingFor !== id) this.linkingFor = null;
		this.openId = id;
	}

	close(): void {
		this.openId = null;
		this.linkingFor = null;
		this.focusId = null;
	}

	/**
	 * A plain press on a block of the board. While a spec waits for a block to link, the block pressed is linked to
	 * it; a spec block opens. True when the press did something here.
	 */
	pressed(blockId: string): boolean {
		const block = this.canvas.byId.get(blockId);
		if (!block) return false;
		if (this.linkingFor && this.linkingFor !== blockId) {
			const spec = this.linkingFor;
			if (this.link(spec, blockId)) this.canvas.select([spec]);
			return true;
		}
		if (block.type === "spec") {
			this.open(blockId);
			return true;
		}
		return false;
	}

	// ── Links ──────────────────────────────────────────────────────────────

	/** The block on the canvas itself that holds this one: the outermost group it is in, or the block. */
	#top(block: Block): Block {
		let top = block;
		for (let hops = 0; top.parent && hops < 20; hops++) {
			const up = this.canvas.byId.get(top.parent);
			if (!up) break;
			top = up;
		}
		return top;
	}

	/** Whether a block can be what a spec is about. */
	linkable(specId: string, block: Block | undefined): boolean {
		return !!block && block.id !== specId && isContextual(block) && !block.parent;
	}

	/** Connects a spec to a block it is about, from the spec, so the line is drawn thin. False when it cannot be. */
	link(specId: string, blockId: string): boolean {
		const canvas = this.canvas;
		const picked = canvas.byId.get(blockId);
		if (canvas.byId.get(specId)?.type !== "spec") return false;
		// A block inside a group is linked through its group.
		const other = picked ? this.#top(picked) : undefined;
		if (!other || !this.linkable(specId, other)) {
			canvas.host.toast("That block cannot be linked to a spec.");
			return false;
		}
		if (other.id !== blockId) canvas.host.toast(`Linked the group "${canvas.titleOf(other)}": a block inside a group is linked through its group.`);
		if (specLinks(canvas.connectors, specId).includes(other.id)) return true;
		return canvas.editEdges((doc, origin) => {
			connectBlocks(doc, specId, other.id, { by: canvas.host.user.name, byId: canvas.host.user.id }, origin);
		}, "link to spec");
	}

	/** Removes the connector between a spec and a block. The block stays. */
	unlink(specId: string, blockId: string): void {
		this.canvas.editEdges((doc, origin) => void disconnect(doc, { from: specId, to: blockId }, origin), "unlink from spec");
	}

	/** "Link a block" in the panel: on, or off again. */
	togglePicking(specId: string): void {
		this.linkingFor = this.linkingFor === specId ? null : specId;
	}

	// ── Dragging a connector out of the block ──────────────────────────────

	/** The topmost block under a point of the canvas that `specId` can be linked to. */
	#under(specId: string, at: Point): Block | null {
		const hit = (block: Block) => {
			const rect = this.canvas.rectOf(block);
			return at.x >= rect.x && at.x <= rect.x + rect.w && at.y >= rect.y && at.y <= rect.y + rect.h;
		};
		const candidates = this.canvas.topLevel.filter((block) => this.linkable(specId, block) && hit(block));
		// Over a group's member the group is what gets linked: the members are not top-level blocks.
		// A block lies over the frame it stands on.
		return candidates.find((block) => block.type !== "context") ?? candidates[0] ?? null;
	}

	dragFrom(specId: string, at: Point): void {
		if (this.canvas.readOnly) return this.canvas.refused();
		this.drag = { from: specId, to: at, over: null };
	}

	dragTo(at: Point): void {
		if (!this.drag) return;
		this.drag = { ...this.drag, to: at, over: this.#under(this.drag.from, at)?.id ?? null };
	}

	/** The connector was let go: over a block it links it, anywhere else nothing happens. */
	dragEnd(commit: boolean): void {
		const drag = this.drag;
		this.drag = null;
		if (commit && drag?.over) this.link(drag.from, drag.over);
	}

	/** The connector being dragged, as a dashed thin line to the pointer (or to the block under it). */
	get pendingEdge(): CanvasEdge | null {
		const drag = this.drag;
		const from = drag ? this.canvas.byId.get(drag.from) : undefined;
		if (!drag || !from) return null;
		const over = drag.over ? this.canvas.byId.get(drag.over) : undefined;
		const target = over ? this.canvas.rectOf(over) : { x: drag.to.x, y: drag.to.y, w: 0, h: 0 };
		return { id: "spec-link-drag", kind: "link", thin: true, pending: true, ...linkEdgePath(this.canvas.rectOf(from), target) };
	}

	destroy(): void {
		this.#stop();
		for (const source of this.#sources.values()) source.stop();
		this.#sources.clear();
	}
}
