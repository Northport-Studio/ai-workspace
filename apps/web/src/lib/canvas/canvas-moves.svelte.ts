import * as Y from "yjs";
import {
	addBlock,
	ancestorsOf,
	Block,
	blocksMap,
	deleteBlocks,
	emptySpot,
	freeSpot,
	treeNodes,
	type TreeNode,
	getBlock,
	readBlocks,
	blocksScope,
	updateBlock,
	DEFAULT_HEIGHT,
	DEFAULT_WIDTH,
	NEW_HEIGHT,
	isWebView,
	MIN_SIZE,
	type BlockOf,
} from "@yard/shared/canvas";
import { avatarColor, type ResizeGrip } from "@yard/shared/ui";
import { undoDeletes } from "#lib/state/undo-delete.svelte.ts";
import { boundsOf, frameFixes, framesAround, type Box } from "./frames.ts";
import { personColor } from "#lib/editor/caret.ts";
import { planTakeFiles } from "#lib/files/take-blocks.ts";
import { ESTIMATED_HEIGHT, toScreen, type Point, type Rect } from "./geometry.ts";
import { remoteDragTargets } from "./remote-drag.ts";
import { Smoother } from "./smooth.svelte.ts";
import type { CanvasPerson, MountOptions, MountedRepoInfo, RepoOption } from "./host.ts";
import { firstName, PRESENCE_MS, type RemotePerson } from "./canvas-shared.ts";
import { CanvasMenus } from "./canvas-menus.svelte.ts";

/** Changing blocks: delete, drag, frames and groups, take into the workspace, resize, repositories, and others' presence. */
export abstract class CanvasMoves extends CanvasMenus {
	/** The resize in progress: the box it started from and the grip that is held. */
	#resize: { origin: Rect; handle: ResizeGrip; moved: boolean } | null = null;
	#cursor: Point | null = null;
	#presenceAt = 0;
	protected presenceTimer: ReturnType<typeof setTimeout> | null = null;

	// ── Changing blocks ────────────────────────────────────────────────────

	deleteBlocks(ids: string[]): boolean {
		if (ids.length === 0) return false;
		// A linked item leaves this canvas only: it stays in the workspace, unless it is a note just made and left empty.
		const blank = this.blankNotesOf(ids);
		const ok = this.edit((doc) => void deleteBlocks(doc, ids, this.origin), "delete");
		const library = this.library;
		if (ok && library && blank.length) library.doc.transact(() => void deleteBlocks(library.doc, blank, this.libraryOrigin), this.libraryOrigin);
		return ok;
	}

	deleteSelection(): void {
		this.deleteBlocks(this.selectedBlocks.map((block) => block.id));
	}

	/**
	 * The selection bar's "Remove from sheet": the blocks go at once, as one step, and the toast's Undo (or ⌘Z) puts
	 * exactly them back. What only ends with them (a stat's saved query, a note just made and left empty) goes once Undo
	 * is no longer offered. Blocks that stand for monitors ask first (`askDelete`): whether the monitors go too.
	 */
	removeWithUndo(ids: string[]): void {
		if (this.readOnly) return this.refused();
		const blocks = ids.flatMap((id) => this.byId.get(id) ?? []);
		if (!blocks.length) return;
		if (this.monitors.monitorsOf(blocks).length) return this.askDelete(ids);
		const blank = this.blankNotesOf(ids);
		const undo = this.editLibraryUndoable((doc, origin) => deleteBlocks(doc, ids, origin).length > 0, "delete", blocksScope);
		if (!undo) return;
		const library = this.library;
		const linked = blocks.every((block) => this.isLinkedItem(block));
		const noun = (n: number) => `${n} ${linked ? (n === 1 ? "item" : "items") : n === 1 ? "block" : "blocks"}`;
		undoDeletes.offer({
			text: `${noun(blocks.length)} ${linked ? "removed from the sheet" : "deleted"}`,
			noun,
			parts: [
				{
					count: blocks.length,
					undo,
					lostWhy: "the sheet is no longer open here. Its history has them.",
					commit: async () => {
						this.stats.deleteCards(blocks);
						if (library && blank.length) library.doc.transact(() => void deleteBlocks(library.doc, blank, this.libraryOrigin), this.libraryOrigin);
						return [];
					},
				},
			],
		});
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
		// Not through edit: a run of arrow presses is one undo step.
		this.label = "move";
		try {
			this.doc.transact(() => this.#place(this.doc, moves), this.origin);
		} finally {
			this.label = null;
		}
		this.flush();
	}

	beginDrag(ids: Iterable<string>): void {
		this.drag = { ids: new Set(ids), dx: 0, dy: 0, pointer: null, into: false, projectId: null };
		this.presence();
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
		this.presence();
		this.projectDropId = projectId && this.canLink && this.projects.some((project) => project.id === projectId && !project.closed) && [...this.drag.ids].some((id) => this.linkable(this.byId.get(id))) ? projectId : null;
		this.projectBlockDrop = null;
		if (!projectId) {
			// Over a block that stands for a project: that project takes them.
			const over = this.projectBlockAt(pointer, this.drag.ids);
			if (over) {
				const ids = [...this.drag.ids].filter((id) => this.linkable(this.byId.get(id)));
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
		if (had) this.presence();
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
			this.edit((doc) => this.#place(doc, plan), joined.length ? "move into frame" : left.length ? "take out of frame" : "move");
			return;
		}
		this.drag = null;
	}

	// ── Frames ─────────────────────────────────────────────────────────────

	/** The frames on the canvas that blocks could go into, with where they are drawn (a drag in progress included). */

	/**
	 * Where moving `ids` by `dx`,`dy` puts each of them: its place on the canvas and the frame it is then in (the
	 * innermost one its centre lies in, never itself or one inside it). Members of a frame that moves too go with it
	 * and are left out. Nothing can be dropped into a frame any more: a block keeps the one it had.
	 */
	#dropPlan(ids: ReadonlySet<string>, dx: number, dy: number): { id: string; x: number; y: number; from: string | null; parent: string | null }[] {
		const roots = [...ids].filter((id) => this.byId.has(id) && !framesAround(this.byId, id).some((frame) => ids.has(frame)));
		return roots.map((id) => {
			const block = this.byId.get(id)!;
			const x = Math.round(block.x + dx);
			const y = Math.round(block.y + dy);
			const parent = block.parent ?? null;
			return { id, x, y, from: block.parent ?? null, parent };
		});
	}

	/** Writes the older frames' members where they are drawn, before a change that touches a frame (`frameFixes`). */
	#fixFrames(doc: Y.Doc): void {
		for (const fix of frameFixes([...this.stored.values()], this.frames)) {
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
	 * frame they left or joined grow to hold its members. Part of a change (`edit`).
	 */
	#place(doc: Y.Doc, plan: { id: string; x: number; y: number; parent: string | null }[]): void {
		this.#fixFrames(doc);
		for (const place of plan) {
			const current = getBlock(doc, place.id);
			if (!current) continue;
			const frame = place.parent ? this.#frameBox(doc, place.parent) : null;
			const { parent: _parent, ...rest } = current;
			const next = frame ? { ...rest, parent: place.parent!, x: Math.round(place.x - frame.x), y: Math.round(place.y - frame.y) } : { ...rest, x: Math.round(place.x), y: Math.round(place.y) };
			blocksMap(doc).set(place.id, next as Block);
		}
	}


	/**
	 * Groups went: a frame from an older sheet goes the first time someone who may edit opens it, its members staying where
	 * they are on screen. Not an undo step: there is nothing to go back to.
	 */
	protected dissolveGroups(): void {
		if (this.readOnly || this.sync !== "synced") return;
		const groups = [...this.byId.values()].filter((block) => block.type === "context");
		if (!groups.length) return;
		queueMicrotask(() => {
			const doc = this.doc;
			doc.transact(() => {
				for (const group of groups) {
					this.#place(doc, this.childrenOf(group.id).map((block) => ({ id: block.id, x: block.x, y: block.y, parent: null })));
					blocksMap(doc).delete(group.id);
				}
			});
		});
	}

	/** The frame goes; every block in it stays where it is on screen, in the frame around it (or on the canvas). */
	ungroup(groupId: string): boolean {
		const group = this.byId.get(groupId);
		if (group?.type !== "context") return false;
		const members = this.childrenOf(groupId);
		const ok = this.edit((doc) => {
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
		this.edit((doc) => void updateBlock(doc, groupId, { title: next } as Partial<Block>, this.origin), "rename");
	}


	// ── Taking a project's blocks into the workspace ───────────────────────

	/**
	 * "Take into workspace" on a project's own canvas, for one block or for the selection: asks first. A group
	 * goes with everything inside it, however deep.
	 */
	askTake(chosen?: string[]): void {
		if (this.readOnly) return this.refused();
		const ids = chosen ?? this.takeableSelection.map((block) => block.id);
		const blocks = ids.flatMap((id) => this.byId.get(id) ?? []).filter((block) => this.takeable(block));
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
			this.edit((doc) => {
				// A frame's blocks stay where they are; a member's place is kept relative to its frame, which grows to hold it.
				if (block?.type === "context") return this.#setFrameRect(doc, rect.id, rect);
				this.#fixFrames(doc);
				const frame = block?.parent ? this.#frameBox(doc, block.parent) : null;
				updateBlock(doc, rect.id, { x: Math.round(rect.x - (frame?.x ?? 0)), y: Math.round(rect.y - (frame?.y ?? 0)), ...size }, this.origin);
			}, "resize");
		}
		this.resizing = null;
	}

	/** Double-click on a grip: the height goes back to what the content asks for (a frame fits its blocks). */
	resetSize(blockId: string): void {
		const block = this.byId.get(blockId);
		if (!block || !this.canResize(block)) return;
		const h = DEFAULT_HEIGHT[block.type];
		if (block.h === h) return;
		this.edit((doc) => void updateBlock(doc, blockId, { h } as Partial<Block>, this.origin), "resize");
	}

	// ── Repositories ───────────────────────────────────────────────────────

	/** The block of a repository that is already on this canvas. */
	repoBlock(repoId: string): BlockOf<"repo"> | null {
		return this.topLevel.find((block): block is BlockOf<"repo"> => block.type === "repo" && block.repoId === repoId) ?? null;
	}

	/** Folds or unfolds a branch of a tree block, for everyone (it is part of the block). */
	toggleTreeNode(blockId: string, nodeId: string): void {
		const flip = (nodes: TreeNode[]): TreeNode[] => nodes.map((node) => (node.id === nodeId ? { ...node, collapsed: !node.collapsed } : node.children.length ? { ...node, children: flip(node.children) } : node));
		this.edit((doc) => {
			const block = getBlock(doc, blockId);
			if (block?.type === "tree") updateBlock(doc, blockId, { nodes: flip(block.nodes) } as Partial<Block>, this.origin);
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
		if (this.shown) this.placed = this.shown.docId;
		this.select([blockId]);
		this.reveal(this.rectOf(block));
	}

	/** Pans a block into view, leaving the selection as it is. */
	revealBlock(blockId: string): void {
		const block = this.byId.get(blockId);
		if (block && !block.parent) this.reveal(this.rectOf(block));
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
		this.edit((doc) => {
			block = addBlock(doc, { type: "repo", x: spot.x, y: spot.y, title: repo.title, repoId: repo.repoId, slug: repo.slug, branch: repo.branch, highlights: [], ...this.author }, this.origin);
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
		this.blocksDirty = true;
		this.flush();
	}

	// ── Repository placeholders (older canvases) ───────────────────────────

	/** Swaps a repository placeholder for the repo block, keeping its id and place. */
	#replaceSetup(setupId: string, build: (setup: BlockOf<"setup">) => Record<string, unknown>): boolean {
		const setup = this.byId.get(setupId);
		if (setup?.type !== "setup") return false;
		return this.edit((doc) => {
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
		this.presence();
	}

	/** Announces cursor and selection, at most every `PRESENCE_MS`; the last state always goes out. */
	protected presence(): void {
		const wait = PRESENCE_MS - (Date.now() - this.#presenceAt);
		if (wait > 0) {
			this.presenceTimer ??= setTimeout(() => {
				this.presenceTimer = null;
				this.presence();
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
}
