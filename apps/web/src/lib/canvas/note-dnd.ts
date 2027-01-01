/**
 * Blocks travel between notes and the canvas.
 *
 *   out of a note   A block dragged by its handle and let go on the open
 *                   canvas becomes a canvas block there: an image, a file or
 *                   a link block for an attachment, a new note for text.
 *   between notes   Let go over another note, it moves into that note.
 *   into a note     An image, file, link or note block dragged over a note
 *                   while Alt (Option) is held shows a line where it would
 *                   go; let go there, it becomes part of that note (a note's
 *                   whole text is merged in) and leaves the canvas. Without
 *                   the key it is only moved: a label by the pointer says
 *                   how to put it in.
 *   into a spec     A spec points at things instead of holding them. A block
 *                   dragged over the spec beside the canvas shows the same
 *                   line; let go there, a reference to it is put in and the
 *                   block stays where it was.
 *
 * Each is one change to the collaborative document, made as the person's
 * own canvas edit: it reaches everyone at once and Undo on the canvas takes
 * all of it back.
 */
import type { Node as PmNode } from "@tiptap/pm/model";
import { addBlock, deleteBlocks, getBlock, linkable, SPEC_FRAGMENT, type Block, type NewBlock } from "@yard/shared/canvas";
import { kindOf } from "@yard/shared/entity";
import { newId } from "@yard/shared";
import { applyNodeToFragment, blockLabel, docSchema, fragmentToNode, insertBlocks, isBlank, isRepoSlug, isWebUrl, isWorkspacePath, referenceNode, takeBlock, baseName, type Reference } from "@yard/shared/doc";
import { githubLinksOf } from "#lib/github/links.svelte.ts";
import type { EditorFiles } from "#lib/editor/attachments.svelte.ts";
import { BlockDnd, MERGE_DELAY_MS, type BlockSource, type BlockTarget, type ScreenPoint } from "#lib/editor/block-dnd.svelte.ts";
import { canvasSettings } from "./aids.svelte.ts";
import type { CanvasState } from "./canvas.svelte.ts";
import { toScreen, type Point } from "./geometry.ts";

/** What a note's empty title and the empty line under it say, in its editor and on its block. */
export const NOTE_PLACEHOLDERS = { title: "Title", body: "Write something…" } as const;

/** What `CanvasState` asks while a canvas block is dragged, so the drag can end inside a note. */
export interface NoteDropHook {
	/**
	 * The dragged blocks are held at `pointer` (canvas px). True while letting go would put them into a note
	 * (only with `into`, the Alt key, held) or reference them in a spec (with or without it).
	 */
	aim(ids: ReadonlySet<string>, pointer: Point, into: boolean): boolean;
	/** The drag ended. True when the blocks went into a note (and are gone from the canvas) or were referenced in a spec (and are back where they were): either way they are not moved. */
	drop(ids: string[]): boolean;
	cancel(): void;
}

/** Alt as the person's keyboard names it. */
const ALT = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌥" : "Alt";
/** A note's title in a toast or a label: its first line can be a whole paragraph. */
const TITLE_MAX = 40;
export const clip = (title: string): string => (title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1).trimEnd()}…` : title);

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

/**
 * What a document writes to point at a canvas block; null for one that
 * cannot be pointed at (a container, a block still uploading). A picture, a
 * file, a link and a repository are named by what they are (a path, an
 * address, a directory): that is what an agent reading the text can open.
 * Everything else is named by its block id.
 */
export function referenceTo(block: Block, title: string): Reference | null {
	switch (block.type) {
		case "image":
		case "file":
			return !block.uploading && isWorkspacePath(block.file) ? { kind: block.type, target: block.file, title: title || baseName(block.file) } : null;
		case "link":
			return isWebUrl(block.url) ? { kind: "link", target: block.url, title: title || shortUrl(block.url) } : null;
		case "repo":
			return isRepoSlug(block.slug) ? { kind: "repo", target: block.slug, title: block.title || block.slug } : null;
		default: {
			// Any other block is what its kind becomes in a doc of its own document: the block itself, by its id.
			if (!linkable(block)) return null;
			const node = kindOf({ kind: "block", blockType: block.type })?.becomes?.docNode?.({ kind: "block", blockType: block.type, id: block.id, label: title });
			return node?.node === "reference" ? (node.attrs as unknown as Reference) : null;
		}
	}
}

const canGoIntoNote = (block: Block | undefined): boolean => !!block && !block.parent && (block.type === "note" || block.type === "link" || ((block.type === "image" || block.type === "file") && !block.uploading && !!block.file));

function create(canvas: CanvasState): BlockDnd {
	/** Moves a block from one note into another. */
	const transfer = (from: BlockSource, to: { fragment: BlockSource["fragment"]; gap: number }): boolean => {
		if (from.fragment.doc !== canvas.doc || to.fragment.doc !== canvas.doc) return false;
		// The canvas's undo does not reach into a spec: taking a block out of one this way could not be taken back whole.
		if (canvas.host.container && from.fragment === canvas.doc.getXmlFragment(SPEC_FRAGMENT)) {
			canvas.host.toast("A block of the spec stays in the spec. Copy its text into the note instead.");
			return false;
		}
		let done = false;
		canvas.editNotes(({ origin }) => {
			const taken = takeBlock(fragmentToNode(from.fragment), from.pos);
			const put = taken && insertBlocks(fragmentToNode(to.fragment), to.gap, taken.nodes);
			if (!taken || !put) return;
			applyNodeToFragment(from.fragment, taken.tr.doc, origin);
			applyNodeToFragment(to.fragment, put.tr.doc, origin);
			done = true;
		}, "move between notes");
		return done;
	};

	/** A block let go outside every note: on this canvas's open surface it becomes a canvas block. */
	const outside = (from: BlockSource, point: ScreenPoint): boolean => {
		if (from.fragment.doc !== canvas.doc) return false;
		const under = document.elementFromPoint(point.x, point.y);
		// The scrim around an expanded note covers the canvas: let go there, the block lands on the canvas under it.
		const scrim = under?.closest("[data-expand-scrim]")?.closest("[data-canvas]");
		const surface = under?.closest<HTMLElement>("[data-canvas-surface]") ?? scrim?.querySelector<HTMLElement>("[data-canvas-surface]");
		// Open canvas: not on another block (or the note's own card), and the canvas the note is on, not another one on the page.
		// An expanded note's window lives at the end of the page (it floats over the canvas), so it counts as this canvas's.
		const home = surface?.closest("[data-canvas]");
		if (!under || !surface || under.closest("[data-bid]") || !(home?.contains(from.element) || (from.element.closest("[data-expand-pane]") && home?.matches("[data-expanded]")))) return false;
		const frame = surface.getBoundingClientRect();
		// Under the pointer, held by its top-left corner as a block's label row would be.
		const at = canvas.toCanvas({ x: point.x - frame.left, y: point.y - frame.top });
		const spot = { x: Math.round(at.x - 24), y: Math.round(at.y - 16) };
		let made: string | null = null;
		let link = false;
		let invalid = false;
		canvas.editNotes(({ doc, origin, by, byId, fragment }) => {
			const taken = takeBlock(fragmentToNode(from.fragment), from.pos);
			const node = taken?.nodes[0];
			if (!taken || !node) return;
			const attachment = blockOf(node);
			if (attachment === "invalid") {
				invalid = true;
				return;
			}
			if (attachment) {
				made = addBlock(doc, { ...attachment, ...spot, by, byId } as NewBlock, origin).id;
				link = attachment.type === "link";
			}
			else {
				// Text: a note of its own, holding the block as it was.
				const id = newId("blk");
				const body = fragment(id);
				addBlock(doc, { type: "note", id, ...spot, title: blockLabel(node), by, byId }, origin);
				applyNodeToFragment(body, docSchema.topNodeType.create(null, taken.nodes), origin);
				made = id;
			}
			applyNodeToFragment(from.fragment, taken.tr.doc, origin);
		}, "take out of note");
		if (invalid) canvas.host.toast("That attachment does not point at a file in this workspace, so it cannot become a block.", "error");
		if (made) {
			canvas.select([made]);
			// A canvas step: the keys (Ctrl/Cmd+Z above all) are the canvas's now, not the note editor's it came from.
			surface.closest<HTMLElement>("[data-canvas]")?.focus({ preventScroll: true });
		}
		// A link card that became a link block picks up its page's preview, as one made on the canvas does.
		if (made && link) void canvas.previewLink(made, true);
		return made !== null;
	};

	const dnd = new BlockDnd({ transfer, outside }, { reach: () => canvasSettings().mergeReach });

	const noteOf = (fragment: BlockSource["fragment"]): Block | undefined => canvas.blocks.find((block) => block.type === "note" && canvas.noteFragment(block.id) === fragment);
	const noteTitle = (fragment: BlockSource["fragment"]): string => {
		const note = noteOf(fragment);
		return note ? canvas.titleOf(note) : "";
	};

	/** The note (or spec) the dragged canvas block would go into, and where. */
	let aimed: BlockTarget | null = null;

	const hook: NoteDropHook = {
		aim(ids, pointer, into) {
			aimed = null;
			dnd.carried = null;
			const id = ids.size === 1 ? [...ids][0]! : null;
			const block = id ? canvas.byId.get(id) : undefined;
			const referable = !!block && !block.parent && referenceTo(block, "") !== null;
			if (!id || canvas.readOnly || !(canGoIntoNote(block) || referable)) {
				dnd.clear();
				return false;
			}
			// The block follows the pointer, so it is what the pointer is over; look through it.
			const carried = document.querySelector(`[data-canvas-layer] > [data-bid="${CSS.escape(id)}"]`);
			const frame = carried?.closest("[data-canvas-surface]")?.getBoundingClientRect();
			const local = toScreen(canvas.viewport, pointer);
			const point = frame ? { x: frame.left + local.x, y: frame.top + local.y } : null;
			// The merge line waits a moment: a block only moved past a note does not flash one on the way.
			// Aimed again where the pointer is by then, not where it entered the note: it may have moved on since.
			const retry = () => {
				const drag = canvas.drag;
				if (drag?.ids.has(id)) canvas.dragTo(drag.dx, drag.dy, drag.pointer ?? pointer, drag.projectId, drag.into);
			};
			const target = point ? dnd.aim(point, carried, { ms: MERGE_DELAY_MS, retry }) : null;
			// A spec takes anything that can be pointed at; a note only what can become part of it.
			if (!target || target.zone.fragment.doc !== canvas.doc || target.zone.fragment === canvas.noteFragment(id) || !(target.zone.references ? referable && target.zone.put : canGoIntoNote(block))) {
				dnd.clear(!target);
				return false;
			}
			if (target.zone.references) {
				aimed = target;
				// Over the spec the block is out of sight (the canvas ends where the spec begins): its name is shown instead.
				if (point && block) dnd.carried = { ...point, zone: target.zone, icon: "link", text: `Reference ${canvas.titleOf(block)}` };
				return true;
			}
			// Into a note only on purpose: a block merely moved across a note would otherwise vanish into it.
			const name = noteTitle(target.zone.fragment);
			const quoted = name ? `“${clip(name)}”` : "the note";
			if (point) dnd.carried = { ...point, zone: target.zone, icon: "sticky-note", text: into ? `Put into ${quoted}` : `Hold ${ALT} to put it into ${quoted}` };
			if (!into) {
				dnd.clear();
				return false;
			}
			aimed = target;
			return true;
		},
		drop(ids) {
			const target = aimed;
			aimed = null;
			dnd.carried = null;
			dnd.clear();
			const id = ids.length === 1 ? ids[0]! : null;
			if (!target || !id) return false;
			if (target.zone.references) {
				// Referenced, not moved: the spec's own change (it can undo it), and the block goes back to where it was picked up.
				const block = canvas.byId.get(id);
				const ref = block && !canvas.readOnly ? referenceTo(block, canvas.titleOf(block)) : null;
				const node = ref && referenceNode(docSchema, ref);
				if (!block || !node || !target.zone.put?.(target.gap, [node])) return false;
				canvas.host.toast(`Referenced “${canvas.titleOf(block)}” in the spec. It stays on the canvas.`);
				return true;
			}
			const fragment = target.zone.fragment;
			let done = false;
			canvas.editNotes(({ doc, origin }) => {
				const block = getBlock(doc, id);
				const nodes = block && canGoIntoNote(block) ? nodesOf(canvas, block) : null;
				if (!nodes) return;
				if (nodes.length) {
					const put = insertBlocks(fragmentToNode(fragment), target.gap, nodes);
					if (!put) return;
					applyNodeToFragment(fragment, put.tr.doc, origin);
				}
				deleteBlocks(doc, [id], origin);
				done = true;
			}, "move into note");
			if (!done) return false;
			const into = noteOf(fragment);
			canvas.select(into ? [into.id] : []);
			// Said even though it was asked for: the block is gone from where it was.
			canvas.host.toast(`Moved into ${into ? `"${clip(canvas.titleOf(into))}"` : "the note"}. Undo brings it back.`);
			return true;
		},
		cancel() {
			aimed = null;
			dnd.carried = null;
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
			codeHref: (repo, path, line) => {
				const target = canvas.host.repoFile?.(repo, path, line);
				if (!target) return { href: "", known: false };
				// Known here: the project's worktree, or a repo block of this canvas (the workspace has it mounted).
				return { href: target.href, known: target.worktree || canvas.blocks.some((b) => b.type === "repo" && b.slug === repo) };
			},
			github: githubLinksOf(canvas.host.workspaceId),
			githubInApp: (url) => {
				const match = githubLinksOf(canvas.host.workspaceId).match(url);
				if (match?.ref.kind !== "file") return null;
				return canvas.host.repoFile?.(match.repo.slug, match.ref.path, match.ref.from)?.href ?? null;
			},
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
