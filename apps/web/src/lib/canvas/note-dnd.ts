/**
 * Blocks travel between notes and the canvas.
 *
 *   out of a note   A block dragged by its handle and let go on the open
 *                   canvas becomes a canvas block there: an image, a file or
 *                   a link block for an attachment, a new note for text.
 *   between notes   Let go over another note, it moves into that note.
 *   into a note     An image, file, link or note block dragged over a note
 *                   shows a line where it would go; let go there, it becomes
 *                   part of that note (a note's whole text is merged in) and
 *                   leaves the canvas.
 *
 * Each is one change to the collaborative document, made as the person's
 * own canvas edit: it reaches everyone at once and Undo on the canvas takes
 * all of it back.
 */
import type { Node as PmNode } from "@tiptap/pm/model";
import { addBlock, deleteBlocks, getBlock, type Block, type NewBlock } from "@yard/shared/canvas";
import { newId } from "@yard/shared";
import { applyNodeToFragment, blockLabel, docSchema, fragmentToNode, insertBlocks, isBlank, isWebUrl, isWorkspacePath, takeBlock, baseName } from "@yard/shared/doc";
import type { EditorFiles } from "#lib/editor/attachments.svelte.ts";
import { BlockDnd, type BlockSource, type ScreenPoint } from "#lib/editor/block-dnd.svelte.ts";
import type { CanvasState } from "./canvas.svelte.ts";
import { toScreen, type Point } from "./geometry.ts";

/** What `CanvasState` asks while a canvas block is dragged, so the drag can end inside a note. */
export interface NoteDropHook {
	/** The dragged blocks are held at `pointer` (canvas px). True while letting go would put them into a note. */
	aim(ids: ReadonlySet<string>, pointer: Point): boolean;
	/** The drag ended. True when the blocks went into a note (and are gone from the canvas). */
	drop(ids: string[]): boolean;
	cancel(): void;
}

const shortUrl = (url: string): string => url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** The canvas block an attachment becomes; null for text, which becomes a note. */
function blockOf(node: PmNode): NewBlock | "invalid" | null {
	const attrs = node.attrs as Record<string, unknown>;
	switch (node.type.name) {
		case "noteImage":
			return isWorkspacePath(attrs.path) ? { type: "image", x: 0, y: 0, title: text(attrs.title) || baseName(attrs.path), file: attrs.path } : "invalid";
		case "noteFile":
			return isWorkspacePath(attrs.path) ? { type: "file", x: 0, y: 0, title: text(attrs.title) || baseName(attrs.path), file: attrs.path, size: typeof attrs.size === "number" ? attrs.size : undefined } : "invalid";
		case "noteLink":
			return isWebUrl(attrs.url) ? { type: "link", x: 0, y: 0, title: text(attrs.title) || shortUrl(attrs.url), url: attrs.url } : "invalid";
		default:
			return null;
	}
}

/** What a canvas block is inside a note; null for one that cannot go into a note. */
function nodesOf(canvas: CanvasState, block: Block): PmNode[] | null {
	const nodes = docSchema.nodes;
	switch (block.type) {
		case "image":
			return !block.uploading && isWorkspacePath(block.file) ? [nodes.noteImage!.create({ path: block.file, title: block.title })] : null;
		case "file":
			return !block.uploading && isWorkspacePath(block.file) ? [nodes.noteFile!.create({ path: block.file, title: block.title, size: block.size !== undefined && Number.isSafeInteger(block.size) && block.size >= 0 ? block.size : null })] : null;
		case "link":
			return isWebUrl(block.url) ? [nodes.noteLink!.create({ url: block.url, title: block.title })] : null;
		case "note": {
			const doc = fragmentToNode(canvas.noteFragment(block.id));
			const out: PmNode[] = [];
			if (!isBlank(doc)) doc.forEach((child) => out.push(child));
			return out;
		}
		default:
			return null;
	}
}

const canGoIntoNote = (block: Block | undefined): boolean => !!block && !block.parent && (block.type === "note" || block.type === "link" || ((block.type === "image" || block.type === "file") && !block.uploading && !!block.file));

function create(canvas: CanvasState): BlockDnd {
	/** Moves a block from one note into another. */
	const transfer = (from: BlockSource, to: { fragment: BlockSource["fragment"]; gap: number }): boolean => {
		if (from.fragment.doc !== canvas.doc || to.fragment.doc !== canvas.doc) return false;
		let done = false;
		canvas.editNotes(({ origin }) => {
			const taken = takeBlock(fragmentToNode(from.fragment), from.pos);
			const put = taken && insertBlocks(fragmentToNode(to.fragment), to.gap, taken.nodes);
			if (!taken || !put) return;
			applyNodeToFragment(from.fragment, taken.tr.doc, origin);
			applyNodeToFragment(to.fragment, put.tr.doc, origin);
			done = true;
		});
		return done;
	};

	/** A block let go outside every note: on this canvas's open surface it becomes a canvas block. */
	const outside = (from: BlockSource, point: ScreenPoint): boolean => {
		if (from.fragment.doc !== canvas.doc || canvas.expandedId) return false;
		const under = document.elementFromPoint(point.x, point.y);
		const surface = under?.closest<HTMLElement>("[data-canvas-surface]");
		// Open canvas: not on another block (or the note's own card), and the canvas the note is on, not another one on the page.
		if (!under || !surface || under.closest("[data-bid]") || !surface.closest("[data-canvas]")?.contains(from.element)) return false;
		const frame = surface.getBoundingClientRect();
		// Under the pointer, held by its top-left corner as a block's label row would be.
		const at = canvas.toCanvas({ x: point.x - frame.left, y: point.y - frame.top });
		const spot = { x: Math.round(at.x - 24), y: Math.round(at.y - 16) };
		let made: string | null = null;
		let invalid = false;
		canvas.editNotes(({ doc, origin, by, fragment }) => {
			const taken = takeBlock(fragmentToNode(from.fragment), from.pos);
			const node = taken?.nodes[0];
			if (!taken || !node) return;
			const attachment = blockOf(node);
			if (attachment === "invalid") {
				invalid = true;
				return;
			}
			if (attachment) made = addBlock(doc, { ...attachment, ...spot, by } as NewBlock, origin).id;
			else {
				// Text: a note of its own, holding the block as it was.
				const id = newId("blk");
				const body = fragment(id);
				addBlock(doc, { type: "note", id, ...spot, title: blockLabel(node), by }, origin);
				applyNodeToFragment(body, docSchema.topNodeType.create(null, taken.nodes), origin);
				made = id;
			}
			applyNodeToFragment(from.fragment, taken.tr.doc, origin);
		});
		if (invalid) canvas.host.toast("That attachment does not point at a file in this workspace, so it cannot become a block.", "error");
		if (made) canvas.select([made]);
		return made !== null;
	};

	const dnd = new BlockDnd({ transfer, outside });

	/** The note the dragged canvas block would go into, and where. */
	let aimed: { fragment: BlockSource["fragment"]; gap: number } | null = null;

	const hook: NoteDropHook = {
		aim(ids, pointer) {
			aimed = null;
			const id = ids.size === 1 ? [...ids][0]! : null;
			if (!id || canvas.readOnly || !canGoIntoNote(canvas.byId.get(id))) {
				dnd.clear();
				return false;
			}
			// The block follows the pointer, so it is what the pointer is over; look through it.
			const carried = document.querySelector(`[data-canvas-layer] > [data-bid="${CSS.escape(id)}"]`);
			const frame = carried?.closest("[data-canvas-surface]")?.getBoundingClientRect();
			const local = toScreen(canvas.viewport, pointer);
			const target = frame ? dnd.aim({ x: frame.left + local.x, y: frame.top + local.y }, carried) : null;
			if (!target || target.zone.fragment.doc !== canvas.doc || target.zone.fragment === canvas.noteFragment(id)) {
				dnd.clear();
				return false;
			}
			aimed = { fragment: target.zone.fragment, gap: target.gap };
			return true;
		},
		drop(ids) {
			const target = aimed;
			aimed = null;
			dnd.clear();
			const id = ids.length === 1 ? ids[0]! : null;
			if (!target || !id) return false;
			let done = false;
			canvas.editNotes(({ doc, origin }) => {
				const block = getBlock(doc, id);
				const nodes = block && canGoIntoNote(block) ? nodesOf(canvas, block) : null;
				if (!nodes) return;
				if (nodes.length) {
					const put = insertBlocks(fragmentToNode(target.fragment), target.gap, nodes);
					if (!put) return;
					applyNodeToFragment(target.fragment, put.tr.doc, origin);
				}
				deleteBlocks(doc, [id], origin);
				done = true;
			});
			if (!done) return false;
			const into = canvas.blocks.find((block) => block.type === "note" && canvas.noteFragment(block.id) === target.fragment);
			canvas.select(into ? [into.id] : []);
			// A block that was only meant to be moved past a note would otherwise vanish without a word.
			canvas.host.toast(`Moved into ${into ? `"${canvas.titleOf(into)}"` : "the note"}. Undo brings it back.`);
			return true;
		},
		cancel() {
			aimed = null;
			dnd.clear();
		},
	};
	canvas.noteDrop = hook;
	return dnd;
}

const shared = new WeakMap<CanvasState, BlockDnd>();
const hosts = new WeakMap<CanvasState, EditorFiles>();

/** Workspace files for the note editors of a canvas: uploads go the way canvas uploads go. */
export function noteFiles(canvas: CanvasState): EditorFiles {
	let files = hosts.get(canvas);
	if (!files) {
		files = {
			url: (path) => canvas.host.fileUrl(path),
			upload: (file, onProgress) => canvas.host.upload(file, onProgress),
			failed: (name, err) => canvas.host.toast(`${name} could not be uploaded. ${(err as Error)?.message ?? ""}`.trim(), "error"),
		};
		hosts.set(canvas, files);
	}
	return files;
}

/** The drag and drop the note editors of one canvas share. */
export function noteDnd(canvas: CanvasState): BlockDnd {
	let dnd = shared.get(canvas);
	if (!dnd) {
		dnd = create(canvas);
		shared.set(canvas, dnd);
	}
	return dnd;
}
