import { addBlock, type Block, type BlockOf, blocksMap, blockTitle, DEFAULT_WIDTH, emptySpot, getBlock, noteFragmentName, readBlocks } from "@yard/shared/canvas";
import { docText, fragmentToMarkdown, fragmentToNode, titleFromMarkdown } from "@yard/shared/doc";
import { DocProvider, type DocSyncState, type HubSocket } from "@yard/shared/realtime";
import * as Y from "yjs";
import type { CanvasSheet } from "./host.ts";

/** What a mirror shows: its source block, live from the source's own sheet, or why it cannot. */
export type MirrorView =
	| { status: "loading" }
	/** The person may not open the source's sheet: nothing of the source is shown, not even its title. */
	| { status: "no-access" }
	/** The source block was deleted on its sheet. The mirror stays until it is deleted too. */
	| { status: "removed" }
	| { status: "ok"; block: Block; doc: Y.Doc; provider: DocProvider; sheet: CanvasSheet; canEdit: boolean };

interface Source {
	doc: Y.Doc;
	provider: DocProvider;
	state: DocSyncState;
	stop: () => void;
}

/**
 * The documents the mirrors on a canvas come from, one subscription per source sheet for as long as a mirror of it is
 * on the canvas. Only sheets this person may open are subscribed to (`sheets`); a mirror of any other is "No access"
 * without asking the server. Reading is reactive: a change in a source document redraws the mirrors of it.
 */
export class MirrorSources {
	readonly #sources = new Map<string, Source>();
	/** Bumped whenever a source document changes or its subscription does: views of it are read again. */
	#revision = $state(0);

	constructor(
		private readonly socket: HubSocket,
		private readonly sheets: () => readonly CanvasSheet[] | undefined,
	) {}

	/** The sheet a document belongs to, among those this person may open. */
	sheetOf(docId: string): CanvasSheet | undefined {
		return this.sheets()?.find((sheet) => sheet.docId === docId);
	}

	/** Keeps a subscription to each of these documents and lets go of the others. */
	follow(docIds: ReadonlySet<string>): void {
		for (const [docId, source] of [...this.#sources]) {
			if (docIds.has(docId)) continue;
			source.stop();
			this.#sources.delete(docId);
		}
		for (const docId of docIds) {
			if (this.#sources.has(docId) || !this.sheetOf(docId)) continue;
			const doc = new Y.Doc();
			const provider = new DocProvider(this.socket, docId, doc);
			const source: Source = { doc, provider, state: provider.state, stop: () => {} };
			const bump = () => this.#revision++;
			const offState = provider.onState((state) => {
				source.state = state;
				bump();
			});
			blocksMap(doc).observe(bump);
			// A note's text is read by its editor directly; its title (for chips) follows any change.
			doc.on("update", bump);
			source.stop = () => {
				offState();
				blocksMap(doc).unobserve(bump);
				doc.off("update", bump);
				provider.destroy();
				doc.destroy();
			};
			this.#sources.set(docId, source);
		}
		this.#revision++;
	}

	/** A followed document once it is in sync, so what is added to it lands at once; null while it loads or when it is not followed. */
	synced(docId: string): { doc: Y.Doc; provider: DocProvider } | null {
		void this.#revision;
		const source = this.#sources.get(docId);
		return source?.state === "synced" ? { doc: source.doc, provider: source.provider } : null;
	}

	view(mirror: BlockOf<"mirror">): MirrorView {
		void this.#revision;
		const sheet = this.sheetOf(mirror.source.doc);
		if (!sheet) return this.sheets()?.length ? { status: "no-access" } : { status: "loading" };
		const source = this.#sources.get(mirror.source.doc);
		if (!source) return { status: "loading" };
		if (source.state === "unavailable") return source.provider.errorCode === "forbidden" ? { status: "no-access" } : { status: "loading" };
		if (source.state !== "synced") return { status: "loading" };
		const block = getBlock(source.doc, mirror.source.block);
		// A mirror of a mirror is not followed: what is shown is always an original.
		if (!block || block.type === "mirror") return { status: "removed" };
		return { status: "ok", block, doc: source.doc, provider: source.provider, sheet, canEdit: sheet.canEdit };
	}

	/** What a mirror is called in chips and lists: its source's name, or nothing that tells anything about it. */
	titleOf(mirror: BlockOf<"mirror">): string {
		const view = this.view(mirror);
		if (view.status === "no-access") return "No access";
		if (view.status === "removed") return "Removed";
		if (view.status === "loading") return "…";
		if (view.block.type === "note") {
			try {
				// Its first line as text: a bold or heading line reads without its marks.
				return docText(fragmentToNode(view.doc.getXmlFragment(noteFragmentName(view.block.id))))[0] || "Note";
			} catch {
				return titleFromMarkdown(fragmentToMarkdown(view.doc.getXmlFragment(noteFragmentName(view.block.id))), "") || "Note";
			}
		}
		return blockTitle(view.block);
	}

	/**
	 * Puts a mirror of `source` on another sheet, in a free spot there, the size it has here. The sheet's document is
	 * opened just for this when no mirror here follows it already. Resolves to the new mirror's id.
	 */
	async show(target: CanvasSheet, source: { doc: string; block: string }, size: { w: number; h?: number }, author: { by: string; byId: string }): Promise<string> {
		const followed = this.#sources.get(target.docId);
		const doc = followed?.doc ?? new Y.Doc();
		const provider = followed?.provider ?? new DocProvider(this.socket, target.docId, doc);
		try {
			await provider.whenSynced(15_000);
			const spot = emptySpot(readBlocks(doc), size.w ?? DEFAULT_WIDTH.mirror, size.h ?? 200);
			const block = addBlock(doc, { type: "mirror", x: spot.x, y: spot.y, w: size.w, h: size.h, source, ...author });
			return block.id;
		} finally {
			// The update is on its way the moment it is made: the document opened for it can go.
			if (!followed) {
				provider.destroy();
				doc.destroy();
			}
		}
	}

	destroy(): void {
		for (const source of this.#sources.values()) source.stop();
		this.#sources.clear();
	}
}
