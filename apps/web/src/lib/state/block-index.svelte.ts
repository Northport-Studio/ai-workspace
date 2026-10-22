import { archivedIds, type Block, blockTitle, isContextual, isOnCanvas, noteFragmentName, readBlocks } from "@yard/shared/canvas";
import { fragmentToMarkdown, titleFromMarkdown } from "@yard/shared/doc";
import { DocProvider, type DocSyncState, type HubSocket } from "@yard/shared/realtime";
import * as Y from "yjs";
import type { SheetDto, SheetsState } from "./sheets.svelte.ts";
import { tabName } from "./sheets.svelte.ts";

/** A block with where it is. */
export interface BlockEntry {
	block: Block;
	/** What it is called in chips and lists (a note: its first line). */
	title: string;
	/** The document it is in: the workspace's own, a canvas, or a document of docs kept apart. */
	sheet: SheetDto;
	/** That document's name as shown ("Main" for the workspace's own). */
	tab: string;
	/** The person may change that tab. */
	canEdit: boolean;
}

/** A tab's document read by something else on the page (the canvas that shows it): the index takes its blocks from there. */
export interface LiveTab {
	docId: string;
	blocks: () => readonly Block[];
	titleOf: (block: Block) => string;
	synced: () => boolean;
}

interface Source {
	doc: Y.Doc;
	provider: DocProvider;
	state: DocSyncState;
	stop: () => void;
}

/**
 * Every block of the workspace that can be context, whatever document it is in: one document per tab, so this opens
 * each tab's document the way `MirrorSources` reads other sheets: one subscription per tab this person may open, for as
 * long as the workspace is open. The tab the canvas shows is not opened twice: its blocks come from the canvas itself
 * (`setLive`), since a second copy on the same connection would not hear the first one's edits. Reactive: a block added
 * or renamed anywhere shows here.
 */
export class BlockIndex {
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

	/** The tabs whose document could not be read (the runner is away, the connection dropped): their blocks are missing. */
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
		// What the canvas draws of it: a block inside an archived group, or on a project frame older documents still hold, is
		// not on any canvas, so it is not listed.
		const all = readBlocks(doc).filter(isOnCanvas);
		const archived = archivedIds(all);
		return { blocks: all.filter((block) => !archived.has(block.id)), titleOf: (block) => (block.type === "note" ? titleFromMarkdown(fragmentToMarkdown(doc.getXmlFragment(noteFragmentName(block.id))), "") || blockTitle(block) : block.type === "mirror" ? "Shown from another tab" : blockTitle(block)) };
	}

	/**
	 * Every block of every document this person can read that can be context and stands on its own (not inside a group),
	 * in the order of the documents: what the context picker lists under "Whole things" (the repositories, the monitors, the stats).
	 */
	readonly contextual = $derived.by((): BlockEntry[] => {
		void this.#revision;
		const sheets = this.sheets();
		if (!sheets) return [];
		const out: BlockEntry[] = [];
		for (const sheet of sheets.items) {
			const read = this.#blocksOf(sheet);
			if (!read) continue;
			for (const block of read.blocks) if (isContextual(block) && !block.parent) out.push({ block, title: read.titleOf(block) || "Untitled", sheet, tab: tabName(sheet), canEdit: sheet.role !== "viewer" });
		}
		return out;
	});

	/**
	 * The document a block is in: what a project's page says of a block it links ("On the canvas
	 * Context"). Undefined when no document that could be read holds it (it was deleted, or it is not this person's to open).
	 */
	placeOf(blockId: string): { sheet: SheetDto; tab: string } | undefined {
		void this.#revision;
		const sheets = this.sheets();
		for (const sheet of sheets?.items ?? []) {
			if (this.#blocksOf(sheet)?.blocks.some((block) => block.id === blockId)) return { sheet, tab: tabName(sheet) };
		}
		return undefined;
	}

	/** What a block standing on its own (not inside a group) is called on its tab; undefined for any other. */
	titleOf(blockId: string): string | undefined {
		return this.contextual.find((entry) => entry.block.id === blockId)?.title;
	}

	destroy(): void {
		this.#stopped = true;
		for (const source of this.#sources.values()) source.stop();
		this.#sources.clear();
		this.#live = null;
	}
}
