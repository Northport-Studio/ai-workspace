import { newId } from "@yard/shared";
import * as Y from "yjs";
import {
	addBlock,
	Block,
	blockTitle,
	deleteBlocks,
	emptySpot,
	freeSpot,
	getBlock,
	noteFragmentName,
	parseDocId,
	readBlocks,
	recordTakeBack,
	updateBlock,
	DEFAULT_HEIGHT,
	DEFAULT_WIDTH,
	type BlockOf,
	type NewBlock,
} from "@yard/shared/canvas";
import { applyMarkdownToFragment, applyNodeToFragment, docText, emptyNoteNode, fragmentToMarkdown, fragmentToNode, isEmptyNote, titleFromMarkdown } from "@yard/shared/doc";
import { canvasBlockOf, type DragItem } from "@yard/shared/ui";
import { ESTIMATED_HEIGHT, type Point } from "./geometry.ts";
import type { LinkPreviewInfo } from "./host.ts";
import { COPYABLE, displayUrl, EMPTY_NOTE_HEIGHT, LINK_PREVIEW_HEIGHT, normalizeUrl, PASTE_OFFSET, plainLine, previewPatch, URL_ONLY } from "./canvas-shared.ts";
import { CanvasView } from "./canvas-view.svelte.ts";

/** Adding blocks: notes, links, files and uploads, the workspace library they gather into, copy and paste. */
export abstract class CanvasAdd extends CanvasView {
	// Of canvas-moves.
	abstract focusBlock(blockId: string): void;

	// ── Adding blocks ──────────────────────────────────────────────────────

	#add(input: NewBlock, at?: Point, label = "add"): Block | null {
		let block: Block | null = null;
		const estimate = input.type === "link" && this.host.linkPreview ? LINK_PREVIEW_HEIGHT : ESTIMATED_HEIGHT[input.type];
		const spot = this.spot(input.w ?? DEFAULT_WIDTH[input.type], input.h ?? DEFAULT_HEIGHT[input.type] ?? estimate, at);
		const ok = this.edit((doc) => {
			block = addBlock(doc, { ...input, x: spot.x, y: spot.y, ...this.author } as NewBlock, this.origin);
		}, label);
		if (!ok || !block) return null;
		this.select([(block as Block).id]);
		// The nearest free place can be past the edge of a crowded view: a block that was not put at a point is brought
		// into view, with the room its action bar takes above it.
		if (!at && !(block as Block).parent && this.size.w > 0) this.reveal(this.rectOf(block));
		return block;
	}

	// ── Gathering into the workspace ───────────────────────────────────────

	/** The library this canvas's document gathers into (`host.gathersInto`), or null. */
	get #gathersInto(): string | null {
		return this.host.gathersInto?.(this.host.docId) ?? null;
	}

	/** What this canvas makes in the workspace's library: no undo here tracks it, so Undo takes back only the link. */
	protected readonly libraryOrigin = { canvas: "gather" };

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
	protected get library(): { docId: string; doc: Y.Doc } | null {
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
		const library = this.library;
		if (!library || items.length === 0) return null;
		const author = this.author;
		const made: Block[] = [];
		library.doc.transact(() => {
			for (const item of items) {
				const spot = emptySpot(readBlocks(library.doc), item.input.w ?? DEFAULT_WIDTH[item.input.type], ESTIMATED_HEIGHT[item.input.type]);
				const block = addBlock(library.doc, { ...item.input, x: spot.x, y: spot.y, ...author } as NewBlock, this.libraryOrigin);
				if (item.note !== undefined) {
					const fragment = library.doc.getXmlFragment(noteFragmentName(block.id));
					if (isEmptyNote(item.note)) applyNodeToFragment(fragment, emptyNoteNode(), this.libraryOrigin);
					else applyMarkdownToFragment(fragment, item.note, this.libraryOrigin);
				}
				made.push(block);
			}
		}, this.libraryOrigin);
		const links: string[] = [];
		this.edit((doc) => {
			made.forEach((block, i) => {
				const at = items[i]!.at;
				links.push(addBlock(doc, { type: "mirror", x: at.x, y: at.y, w: block.w, source: { doc: library.docId, block: block.id }, ...author }, this.origin).id);
			});
		}, label);
		return { links, made };
	}

	/** Links items the workspace already has (blocks of its library) here, side by side from `at` or a free place. One undo step. */
	linkItems(blockIds: string[], at?: Point): string[] {
		const docId = this.#gathersInto;
		const library = this.library;
		if (!docId || !library || this.readOnly) {
			if (this.readOnly) this.refused();
			return [];
		}
		const author = this.author;
		const links: string[] = [];
		let offset = 0;
		this.edit((doc) => {
			for (const id of blockIds) {
				const source = getBlock(library.doc, id);
				if (!source || source.type === "mirror") continue;
				const w = source.w || DEFAULT_WIDTH[source.type];
				const spot = at ? freeSpot(this.blocks, at.x + offset, at.y + offset) : this.spot(w, source.h ?? ESTIMATED_HEIGHT[source.type]);
				offset += 28;
				const link = addBlock(doc, { type: "mirror", x: spot.x, y: spot.y, w, ...(source.h ? { h: source.h } : {}), source: { doc: docId, block: id }, ...author }, this.origin);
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
		return new Set(this.allBlocks.flatMap((block) => (block.type === "mirror" && this.isLinkedItem(block) ? [block.source.block] : [])));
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
		const library = this.library;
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
		if (patch) updateBlock(library.doc, blockId, patch as Partial<Block>, this.libraryOrigin);
	}

	/** Uploads a file into a block made in the library; one that fails goes, with its links here. */
	async #uploadInto(library: Y.Doc, blockId: string, file: File): Promise<void> {
		try {
			const result = await this.host.upload(file, (fraction) => this.uploads.set(blockId, fraction));
			updateBlock(library, blockId, { file: result.path, size: result.size, uploading: undefined } as Partial<Block>, this.libraryOrigin);
		} catch (err) {
			deleteBlocks(library, [blockId], this.libraryOrigin);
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
	protected blankNotesOf(ids: string[]): string[] {
		const library = this.library;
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
		const fragment = this.scope(id);
		const empty = isEmptyNote(markdown);
		const spot = this.spot(DEFAULT_WIDTH.note, empty ? EMPTY_NOTE_HEIGHT : ESTIMATED_HEIGHT.note, at);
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
		this.edit((doc) => {
			block = addBlock(doc, { type: "note", id, x: spot.x, y: spot.y, title: titleFromMarkdown(markdown, ""), ...this.author }, this.origin);
			if (empty) applyNodeToFragment(fragment, emptyNoteNode(), this.origin);
			else applyMarkdownToFragment(fragment, markdown, this.origin);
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
			const spot = this.spot(DEFAULT_WIDTH.link, this.host.linkPreview ? LINK_PREVIEW_HEIGHT : ESTIMATED_HEIGHT.link, at);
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
		const step = made ? (this.undoManager?.undoStack.at(-1) ?? null) : null;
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
		const undo = this.undoManager;
		undo?.stopCapturing();
		// Still the latest thing this person did: the preview becomes part of making the block.
		if (undo && step && undo.undoStack.at(-1) === step) undo.lastChange = Date.now();
		this.label = "preview";
		try {
			updateBlock(doc, blockId, patch as Partial<Block>, this.origin);
		} finally {
			this.label = null;
		}
		undo?.stopCapturing();
		this.blocksDirty = true;
		this.flush();
		return true;
	}

	/** A block for one of the workspace's monitors (see `MonitorBlocks`), selected and brought into view. One undo step. */
	addMonitorBlock(input: NewBlock, at?: Point): Block | null {
		const block = this.#add(input, at, `add ${input.type === "cron" ? "cron monitor" : input.type}`);
		if (block) this.reveal(this.rectOf(block));
		return block;
	}

	/** A change to the connectors (or anything else in the document) as this person's own step. */
	editEdges(change: (doc: Y.Doc, origin: unknown) => void, label: string): boolean {
		return this.edit((doc) => change(doc, this.origin), label);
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
		return this.edit((doc) => change(doc, this.origin, this.author), label);
	}

	/**
	 * A board: runs a change like `editLibrary`, kept so that exactly it can be taken back later (a toast's Undo), whatever
	 * was done since. `scope` names the types it changes (`docsScope`, `blocksScope`). Taking it back also takes its step
	 * off the toolbar's Undo, so it is not undone twice; once another document is shown here it can no longer be taken
	 * back. The function says whether it was; null when the change changed nothing.
	 */
	editLibraryUndoable(change: (doc: Y.Doc, origin: unknown, author: { by: string; byId: string }) => boolean, label: string, scope: (doc: Y.Doc) => Y.AbstractType<any>[]): (() => boolean) | null {
		const opened = this.shown;
		const undo = this.undoManager;
		if (!opened) return null;
		const doc = this.doc;
		let step: Y.UndoManager["undoStack"][number] | undefined;
		const back = recordTakeBack(doc, scope(doc), this.origin, () => {
			const before = undo?.undoStack.length ?? 0;
			let changed = false;
			this.edit((d) => void (changed = change(d, this.origin, this.author)), label);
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
			this.syncHistory();
			this.blocksDirty = true;
			this.flush();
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
			const start = this.spot(first ? DEFAULT_WIDTH.image : DEFAULT_WIDTH.file, ESTIMATED_HEIGHT[first ? "image" : "file"], at);
			const items = list.map((file, i) => {
				const title = file.name || (file.type.startsWith("image/") ? "image.png" : "file");
				const kept = { filed: false, cameFrom: { via: "canvas" as const, ...(sheetId ? { sheetId } : {}) } };
				const input = file.type.startsWith("image/") ? { type: "image" as const, x: 0, y: 0, title, file: "", uploading: true, ...kept } : { type: "file" as const, x: 0, y: 0, title, file: "", size: file.size, mime: file.type || undefined, uploading: true, ...kept };
				return { input: input as NewBlock, at: { x: start.x + i * 28, y: start.y + i * 28 } };
			});
			const library = this.library;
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
		const { by, byId } = this.author;
		this.edit((doc) => {
			for (const file of list) {
				const image = file.type.startsWith("image/");
				const width = image ? DEFAULT_WIDTH.image : DEFAULT_WIDTH.file;
				const spot = this.spot(width, ESTIMATED_HEIGHT[image ? "image" : "file"], at ? { x: at.x + offset, y: at.y + offset } : undefined);
				offset += 28;
				const title = file.name || (image ? "image.png" : "file");
				const block = addBlock(
					doc,
					{
						...(image ? { type: "image" as const, x: spot.x, y: spot.y, title, file: "", uploading: true, by, byId } : { type: "file" as const, x: spot.x, y: spot.y, title, file: "", size: file.size, mime: file.type || undefined, uploading: true, by, byId }),
						...(board ? { filed: false, cameFrom: board.cameFrom } : {}),
					},
					this.origin,
				);
				// Taken up by the next free place: several files do not land on each other.
				this.blocks = [...this.blocks, block];
				made.push({ id: block.id, file });
			}
		}, list.length === 1 ? "upload" : `upload of ${list.length} files`);
		if (made.length === 0) return;
		board?.onadded?.(made.map((entry) => entry.id));
		// The step knows its uploads, so a finished one can join it (see `finishUpload`).
		this.undoManager?.undoStack.at(-1)?.meta.set("uploads", made.map((entry) => entry.id));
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
		const { by, byId } = this.author;
		let block: Block | null = null;
		this.edit((doc) => {
			block = addBlock(doc, file.image ? { type: "image", x: spot.x, y: spot.y, title, file: file.path, by, byId } : { type: "file", x: spot.x, y: spot.y, title, file: file.path, size: file.size, by, byId }, this.origin);
		}, "add file");
		if (!block) return null;
		this.select([(block as Block).id]);
		// Not while the canvas is off screen (a project's Files tab): there is no view to pan.
		if (this.size.w > 0) this.reveal({ x: spot.x, y: spot.y, w: width, h: height });
		return block;
	}

	async #upload(blockId: string, file: File): Promise<void> {
		const doc = this.doc;
		try {
			const result = await this.host.upload(file, (fraction) => this.uploads.set(blockId, fraction));
			this.uploads.delete(blockId);
			if (doc === this.doc) this.finishUpload(doc, blockId, { path: result.path, size: result.size });
			else updateBlock(doc, blockId, { file: result.path, size: result.size, uploading: undefined } as Partial<Block>, "upload");
		} catch (err) {
			this.uploads.delete(blockId);
			if (doc === this.doc) this.finishUpload(doc, blockId, "failed");
			else deleteBlocks(doc, [blockId], "upload");
			this.host.toast(`${file.name || "The file"} could not be uploaded. ${(err as Error)?.message ?? ""}`.trim(), "error");
		} finally {
			this.uploads.delete(blockId);
			if (doc === this.doc) {
				this.blocksDirty = true;
				this.flush();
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
		this.edit((doc) => {
			for (const block of kept) {
				const id = ids.get(block.id)!;
				const parent = block.parent ? ids.get(block.parent) : undefined;
				const { id: _old, parent: _parent, origin: _origin, localEdit: _local, pinned: _pinned, ...rest } = block as Block & { origin?: string; localEdit?: boolean; pinned?: boolean };
				addBlock(doc, { ...rest, id, ...(parent ? { parent } : { x: block.x + PASTE_OFFSET, y: block.y + PASTE_OFFSET }), ...this.author, createdAt: new Date().toISOString() } as NewBlock, this.origin);
				if (!parent) roots.push(id);
				const markdown = payload.notes?.[block.id];
				if (block.type === "note" && markdown?.trim()) applyMarkdownToFragment(this.scope(id), markdown, this.origin);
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
}
