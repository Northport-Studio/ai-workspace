import * as Y from "yjs";
import { blocksMap, blockTitle, noteFragmentName, readBlocks, type Block } from "@yard/shared/canvas";
import { fragmentToMarkdown, referencesAsText } from "@yard/shared/doc";
import { DocProvider, type DocSyncState, type HubSocket } from "@yard/shared/realtime";

/** How long the first sync may take before the document is asked for again; doubles each time, up to the maximum. */
const RETRY_MS = 3000;
const RETRY_MAX_MS = 30_000;

const byCreation = (a: Block, b: Block) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || a.id.localeCompare(b.id);

const plain = (line: string): string =>
	referencesAsText(line)
		.replace(/^\s*(#{1,6}\s+|>\s+|[-*]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, "")
		.replace(/(\*\*|__|~~|`)/g, "")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.trim();

/**
 * A project's own canvas, read live for its frame on the workspace canvas.
 * Read-only: nothing here writes to the document. One per project on
 * screen; `destroy()` leaves the document's room, so a frame that scrolls
 * out of view costs nothing.
 */
export class ProjectPreview {
	state = $state<DocSyncState>("connecting");
	/** The project's blocks, oldest first. */
	blocks = $state.raw<Block[]>([]);
	/** Bumped when any text in the document changes, so note previews recompute. */
	#revision = $state(0);

	#doc = new Y.Doc();
	#provider: DocProvider | null = null;
	#stop: (() => void)[] = [];
	#frame = 0;
	#timer: ReturnType<typeof setTimeout> | null = null;
	#tries = 0;
	#destroyed = false;

	constructor(
		private readonly socket: HubSocket,
		readonly docId: string,
	) {
		this.#open();
	}

	#open(): void {
		const doc = new Y.Doc();
		const provider = new DocProvider(this.socket, this.docId, doc);
		const refresh = () => {
			if (this.#frame) return;
			this.#frame = requestAnimationFrame(() => {
				this.#frame = 0;
				this.#read();
			});
		};
		doc.on("update", refresh);
		this.#doc = doc;
		this.#provider = provider;
		this.#stop = [
			provider.onState((state) => this.#settle(state)),
			() => doc.off("update", refresh),
			() => provider.destroy(),
			() => doc.destroy(),
		];
		this.#settle(provider.state);
	}

	#settle(state: DocSyncState): void {
		if (this.#destroyed) return;
		this.state = state;
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		if (state === "synced") {
			this.#tries = 0;
			this.#read();
			return;
		}
		// No answer, or the project is not there yet (it is still being created): ask again, less and less often.
		this.#timer = setTimeout(
			() => {
				this.#timer = null;
				this.#tries++;
				this.#close();
				this.#open();
			},
			Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** this.#tries),
		);
	}

	#read(): void {
		if (this.#destroyed) return;
		this.blocks = readBlocks(this.#doc).sort(byCreation);
		this.#revision++;
	}

	#close(): void {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		for (const stop of this.#stop.splice(0)) stop();
		this.#provider = null;
	}

	/** The first lines of a note as plain text. */
	noteLines(noteId: string): string[] {
		void this.#revision;
		if (!blocksMap(this.#doc).has(noteId)) return [];
		try {
			return fragmentToMarkdown(this.#doc.getXmlFragment(noteFragmentName(noteId)))
				.split("\n")
				.map(plain)
				.filter(Boolean)
				.slice(0, 6);
		} catch {
			// An empty or half-synced note has no text yet.
			return [];
		}
	}

	titleOf(block: Block): string {
		if (block.type === "note") return this.noteLines(block.id)[0] || plain(block.title) || "Note";
		return blockTitle(block);
	}

	destroy(): void {
		this.#destroyed = true;
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		this.#close();
	}
}
