import { addBlock, type Block, blockTitle, DEFAULT_WIDTH, emptySpot, isContextual, noteFragmentName, readBlocks, updateBlock } from "@yard/shared/canvas";
import { fragmentToMarkdown, titleFromMarkdown } from "@yard/shared/doc";
import { DocProvider, type DocSyncState, type HubSocket } from "@yard/shared/realtime";
import * as Y from "yjs";
import type { BoardDto, SheetDto, SheetsState } from "./sheets.svelte.ts";
import { tabName } from "./sheets.svelte.ts";

/** A pinned block with where it is. */
export interface PinnedEntry {
	block: Block;
	/** What it is called in chips and lists (a note: its first line). */
	title: string;
	/** The tab it is on. */
	sheet: SheetDto;
	/** The tab's name as shown ("Main" for the workspace canvas). */
	tab: string;
	/** The board that tab belongs to; undefined only while the list is being read again. */
	board: BoardDto | undefined;
	/** The person may unpin it there. */
	canEdit: boolean;
}

/** A tab's document read by something else on the page (the canvas that shows it): the index takes its blocks from there. */
export interface LiveTab {
	docId: string;
	blocks: () => readonly Block[];
	titleOf: (block: Block) => string;
	/** Unpins on that document, as that canvas does it (undo, a toast). */
	unpin: (ids: string[]) => void;
	synced: () => boolean;
}

interface Source {
	doc: Y.Doc;
	provider: DocProvider;
	state: DocSyncState;
	stop: () => void;
}

/**
 * Every pinned block of the workspace, whatever board and tab it is on. Pins live on the blocks, one document per
 * tab, so this opens each tab's document the way `MirrorSources` reads other sheets: one subscription per tab this
 * person may open, for as long as the workspace is open. The tab the canvas shows is not opened twice: its blocks come
 * from the canvas itself (`setLive`), since a second copy on the same connection would not hear the first one's edits.
 * `entries` is reactive: a pin set or taken anywhere shows here.
 */
export class PinnedIndex {
	readonly #sources = new Map<string, Source>();
	/** Bumped whenever a document or its subscription changes. */
	#revision = $state(0);
	#live = $state.raw<LiveTab | null>(null);
	#stopped = false;

	constructor(
		private readonly socket: HubSocket,
		private readonly sheets: () => SheetsState | null,
	) {}

	/** The canvas on screen reads this tab's document: take the blocks from it. Returns the release function. */
	setLive(live: LiveTab): () => void {
		this.#live = live;
		this.sync();
		return () => {
			if (this.#live !== live) return;
			this.#live = null;
			this.sync();
		};
	}

	/** Follows the tabs the list has now, and lets go of the ones it no longer has. Call when the list or the live tab changes. */
	sync(): void {
		if (this.#stopped) return;
		const wanted = new Set((this.sheets()?.items ?? []).map((sheet) => sheet.docId));
		const live = this.#live?.docId;
		if (live) wanted.delete(live);
		for (const [docId, source] of [...this.#sources]) {
			// One that could not be read (the runner was away) is opened again: its subscription does not come back by itself.
			if (wanted.has(docId) && source.state !== "unavailable") continue;
			source.stop();
			this.#sources.delete(docId);
		}
		for (const docId of wanted) {
			if (this.#sources.has(docId)) continue;
			const doc = new Y.Doc();
			const provider = new DocProvider(this.socket, docId, doc);
			const source: Source = { doc, provider, state: provider.state, stop: () => {} };
			const bump = () => this.#revision++;
			const offState = provider.onState((state) => {
				source.state = state;
				bump();
			});
			// A note's title follows its text, so any update counts, not only one to the blocks.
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

	/** The tab list was read and every tab's document has answered (synced, or refused). */
	get loaded(): boolean {
		void this.#revision;
		const sheets = this.sheets();
		if (!sheets?.loaded) return false;
		return sheets.items.every((sheet) => {
			if (sheet.docId === this.#live?.docId) return this.#live.synced();
			const source = this.#sources.get(sheet.docId);
			return !!source && source.state !== "connecting";
		});
	}

	/** The tabs whose document could not be read (the runner is away, the connection dropped): their pins are missing from `entries`. */
	get unread(): string[] {
		void this.#revision;
		return (this.sheets()?.items ?? []).filter((sheet) => sheet.docId !== this.#live?.docId && this.#sources.get(sheet.docId)?.state === "unavailable" && this.#sources.get(sheet.docId)?.provider.errorCode !== "forbidden").map(tabName);
	}

	/** Why nothing can be listed at all; null when at least the list of tabs was read. */
	get error(): string | null {
		return this.sheets()?.loaded ? null : (this.sheets()?.error ?? null);
	}

	#blocksOf(sheet: SheetDto): { blocks: readonly Block[]; titleOf: (block: Block) => string } | null {
		const live = this.#live;
		if (live && live.docId === sheet.docId) return live.synced() ? { blocks: live.blocks(), titleOf: live.titleOf } : null;
		const source = this.#sources.get(sheet.docId);
		if (!source || source.state !== "synced") return null;
		const doc = source.doc;
		return { blocks: readBlocks(doc), titleOf: (block) => (block.type === "note" ? titleFromMarkdown(fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(block.id))), "") || blockTitle(block) : block.type === "mirror" ? "Shown from another tab" : blockTitle(block)) };
	}

	/**
	 * Every pinned block, in board order, then tab order, then top to bottom on its tab. `inside` holds the blocks in
	 * the pinned groups (and in groups inside those), so a list can show a group with what it brings.
	 */
	readonly all = $derived.by((): { entries: PinnedEntry[]; inside: PinnedEntry[] } => {
		void this.#revision;
		const sheets = this.sheets();
		const entries: PinnedEntry[] = [];
		const inside: PinnedEntry[] = [];
		if (!sheets) return { entries, inside };
		const order = new Map(sheets.boards.map((board, index) => [board.id, index]));
		const tabs = [...sheets.items].sort((a, b) => (order.get(a.boardId) ?? 0) - (order.get(b.boardId) ?? 0));
		for (const sheet of tabs) {
			const read = this.#blocksOf(sheet);
			if (!read) continue;
			const board = sheets.boards.find((b) => b.id === sheet.boardId);
			const entry = (block: Block): PinnedEntry => ({ block, title: read.titleOf(block) || "Untitled", sheet, tab: tabName(sheet), board, canEdit: sheet.role !== "viewer" });
			const pinned = read.blocks.filter((block) => block.pinned && isContextual(block)).sort((a, b) => a.y - b.y || a.x - b.x);
			const taken = new Set(pinned.map((block) => block.id));
			entries.push(...pinned.map(entry));
			for (let grew = true; grew; ) {
				grew = false;
				for (const block of read.blocks) {
					if (!block.parent || !taken.has(block.parent) || taken.has(block.id) || !isContextual(block)) continue;
					taken.add(block.id);
					inside.push(entry(block));
					grew = true;
				}
			}
		}
		return { entries, inside };
	});

	/**
	 * Every block of every tab this person can read that can be context and stands on its own (not inside a group), in
	 * board order: what the context picker lists under "Whole things" (the repositories, the monitors, the stats).
	 */
	readonly contextual = $derived.by((): PinnedEntry[] => {
		void this.#revision;
		const sheets = this.sheets();
		if (!sheets) return [];
		const order = new Map(sheets.boards.map((board, index) => [board.id, index]));
		const out: PinnedEntry[] = [];
		for (const sheet of [...sheets.items].sort((a, b) => (order.get(a.boardId) ?? 0) - (order.get(b.boardId) ?? 0))) {
			const read = this.#blocksOf(sheet);
			if (!read) continue;
			const board = sheets.boards.find((b) => b.id === sheet.boardId);
			for (const block of read.blocks) if (isContextual(block) && !block.parent) out.push({ block, title: read.titleOf(block) || "Untitled", sheet, tab: tabName(sheet), board, canEdit: sheet.role !== "viewer" });
		}
		return out;
	});

	/**
	 * The tab and board a block is on, pinned or not: what a project's page says of a block it links ("On Dev, tab
	 * Context"). Undefined when no tab that could be read holds it (it was deleted, or its tab is not this person's to open).
	 */
	placeOf(blockId: string): { sheet: SheetDto; tab: string; board: BoardDto | undefined } | undefined {
		void this.#revision;
		const sheets = this.sheets();
		for (const sheet of sheets?.items ?? []) {
			if (this.#blocksOf(sheet)?.blocks.some((block) => block.id === blockId)) return { sheet, tab: tabName(sheet), board: sheets!.boards.find((board) => board.id === sheet.boardId) };
		}
		return undefined;
	}

	/** What a pinned block (or one in a pinned group) is called on its tab; undefined for any other block. */
	titleOf(blockId: string): string | undefined {
		return (this.all.entries.find((entry) => entry.block.id === blockId) ?? this.all.inside.find((entry) => entry.block.id === blockId))?.title;
	}

	get entries(): PinnedEntry[] {
		return this.all.entries;
	}

	/** The pinned blocks of one board: what a chat message or a new project from that board reads (boards are kept apart). */
	entriesOn(boardId: string | undefined): PinnedEntry[] {
		return this.entries.filter((entry) => entry.sheet.boardId === boardId);
	}

	/** What the chat's context line and "Write spec" name on a board: one per pinned block of it, with the repository it brings. */
	refsOn(boardId: string | undefined): { id: string; label: string; repoId?: string }[] {
		return this.entriesOn(boardId).map(({ block, title }) => ({ id: block.id, label: title, ...((block.type === "repo" || block.type === "code") && block.repoId ? { repoId: block.repoId } : {}) }));
	}

	/** Unpins a block in its own document. False when it is not there any more, or the person may not change that tab. */
	unpin(blockId: string): boolean {
		const entry = this.entries.find((e) => e.block.id === blockId);
		if (!entry || !entry.canEdit) return false;
		const live = this.#live;
		if (live && live.docId === entry.sheet.docId) {
			live.unpin([blockId]);
			return true;
		}
		const source = this.#sources.get(entry.sheet.docId);
		if (!source || source.state !== "synced") return false;
		// `pinned` is left out rather than false, as the canvas writes it.
		return !!updateBlock(source.doc, blockId, { pinned: undefined } as Partial<Block>, this);
	}

	/** Pins it again (the Undo of an unpin from the Pinned page). */
	pin(blockId: string, docId: string): boolean {
		const source = this.#sources.get(docId);
		if (!source || source.state !== "synced") return false;
		return !!updateBlock(source.doc, blockId, { pinned: true } as Partial<Block>, this);
	}

	/**
	 * Pins a repository: the block it already has on some tab, or a new one on the workspace's first tab. Resolves to
	 * what was done; null when that tab's document cannot be changed from here right now.
	 */
	pinRepo(repo: { repoId: string; slug: string; title: string; branch: string }, author: { by: string; byId: string }): "pinned" | "added" | "already" | null {
		const sheets = this.sheets();
		if (!sheets) return null;
		for (const sheet of sheets.items) {
			const source = this.#sources.get(sheet.docId);
			if (!source || source.state !== "synced") continue;
			const existing = readBlocks(source.doc).find((block) => block.type === "repo" && block.repoId === repo.repoId && !block.archived);
			if (!existing) continue;
			if (existing.pinned) return "already";
			if (sheet.role === "viewer") return null;
			return updateBlock(source.doc, existing.id, { pinned: true } as Partial<Block>, this) ? "pinned" : null;
		}
		const first = sheets.items.find((sheet) => sheet.id === null);
		const source = first ? this.#sources.get(first.docId) : undefined;
		if (!first || first.role === "viewer" || !source || source.state !== "synced") return null;
		const spot = emptySpot(readBlocks(source.doc), DEFAULT_WIDTH.repo, 200);
		addBlock(source.doc, { type: "repo", x: spot.x, y: spot.y, title: repo.title, repoId: repo.repoId, slug: repo.slug, branch: repo.branch, highlights: [], pinned: true, ...author }, this);
		return "added";
	}

	destroy(): void {
		this.#stopped = true;
		for (const source of this.#sources.values()) source.stop();
		this.#sources.clear();
		this.#live = null;
	}
}
