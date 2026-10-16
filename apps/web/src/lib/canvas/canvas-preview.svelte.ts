/**
 * A canvas placed in a doc (`[[canvas:<sheet id>]]`): what its one row says (how many blocks, when it last changed),
 * and its quick view, a small read-only copy that pans but cannot be edited. Both read the canvas's live document
 * while the runner is there, and the copy the runner last stored (`GET …/snapshot?sheet=`) while it is not.
 */
import { SvelteMap } from "svelte/reactivity";
import { blocksMap, docIds, type Block, type CanvasSnapshot } from "@yard/shared/canvas";
import { DocProvider } from "@yard/shared/realtime";
import * as Y from "yjs";
import { api, unwrap } from "#lib/api.ts";
import { pickerHost } from "#lib/container/picker-host.ts";
import { MiniBoard } from "#lib/container/mini-board.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { CanvasState } from "./canvas.svelte.ts";
import type { CanvasHost } from "./host.ts";

/** Blocks a canvas shows as its own: not the setup card, not a project's own block. */
const counted = (block: Pick<Block, "type">) => block.type !== "setup" && block.type !== "container";

/** The copy of a canvas the runner last stored, or null when there is none (no storage, never synced, not allowed). */
export async function loadSheetSnapshot(workspaceId: string, sheetId: string): Promise<CanvasSnapshot | null> {
	try {
		const link = await unwrap(api.GET("/v1/workspaces/{ws}/snapshot", { params: { path: { ws: workspaceId }, query: { sheet: sheetId } } }));
		if (!link.url) return null;
		const response = await fetch(link.url);
		return response.ok ? ((await response.json()) as CanvasSnapshot) : null;
	} catch {
		return null;
	}
}

/** What a canvas's row says: its blocks, and when it last changed (null when that is not known). */
export interface CanvasSummary {
	blocks: number;
	updatedAt: string | null;
}

/**
 * The rows of the canvases in one doc: each canvas is read once, from its stored copy when there is one, else from
 * its live document (kept open, so the count follows the canvas). `dispose` lets go of what was opened.
 */
export class CanvasSummaries {
	readonly #summaries = new SvelteMap<string, CanvasSummary | "loading" | "none">();
	readonly #live = new Map<string, { doc: Y.Doc; provider: DocProvider }>();

	constructor(readonly session: WorkspaceSession) {}

	/** Read reactively: undefined until something is known. */
	of(sheetId: string): CanvasSummary | undefined {
		const known = this.#summaries.get(sheetId);
		if (known === undefined) {
			this.#summaries.set(sheetId, "loading");
			void this.#read(sheetId);
			return undefined;
		}
		return typeof known === "object" ? known : undefined;
	}

	/** A quick view counted the canvas's blocks itself: the row says the same. */
	seen(sheetId: string, blocks: number): void {
		const known = this.#summaries.get(sheetId);
		if (typeof known === "object" && known.blocks === blocks) return;
		this.#summaries.set(sheetId, { blocks, updatedAt: typeof known === "object" ? known.updatedAt : null });
	}

	async #read(sheetId: string): Promise<void> {
		const workspaceId = this.session.workspace?.id;
		if (!workspaceId) return;
		const snapshot = await loadSheetSnapshot(workspaceId, sheetId);
		if (snapshot) {
			this.#summaries.set(sheetId, { blocks: snapshot.blocks.filter(counted).length, updatedAt: snapshot.updatedAt });
			return;
		}
		if (this.session.canvasHost.runnerOffline || this.#live.has(sheetId)) {
			this.#summaries.set(sheetId, "none");
			return;
		}
		// No stored copy: the live document says how many blocks there are, and keeps saying it.
		const doc = new Y.Doc();
		const provider = new DocProvider(this.session.canvasHost.socket, docIds.sheet(workspaceId, sheetId), doc);
		this.#live.set(sheetId, { doc, provider });
		const count = () => {
			if (provider.state !== "synced") return;
			let blocks = 0;
			for (const block of blocksMap(doc).values()) if (counted(block as Block)) blocks++;
			this.#summaries.set(sheetId, { blocks, updatedAt: null });
		};
		provider.onState((state) => (state === "unavailable" ? this.#summaries.set(sheetId, "none") : count()));
		doc.on("update", count);
	}

	dispose(): void {
		for (const { doc, provider } of this.#live.values()) {
			provider.destroy();
			doc.destroy();
		}
		this.#live.clear();
	}
}

/**
 * One quick view of a canvas: its document, read-only, fitted into the frame once it has a size; a drag pans it. Made
 * when the embed is expanded or put full screen, destroyed when it is folded again.
 */
export class CanvasPreviewState {
	readonly board = new MiniBoard();
	readonly canvas: CanvasState;
	/** The stored copy, while the runner is offline. */
	snapshot = $state.raw<CanvasSnapshot | null>(null);
	/** The runner is offline and no copy of the canvas was stored: there is nothing to show. */
	missing = $state(false);

	constructor(
		readonly session: WorkspaceSession,
		readonly sheetId: string,
	) {
		const base = session.canvasHost;
		const offline = base.runnerOffline === true;
		const inner = pickerHost(base, docIds.sheet(session.workspace!.id, sheetId));
		const host = new Proxy(inner, {
			get: (target, key, receiver) => (key === "snapshot" ? this.snapshot : key === "selectionChanged" || key === "sendPresence" ? () => {} : Reflect.get(target, key, receiver)),
		}) as CanvasHost;
		this.canvas = new CanvasState(host);
		if (offline)
			void loadSheetSnapshot(session.workspace!.id, sheetId).then((snapshot) => {
				if (snapshot) this.snapshot = snapshot;
				else this.missing = true;
			});
	}

	/** Frames first, so what is in a frame is drawn over it. */
	get blocks(): Block[] {
		const canvas = this.canvas;
		return canvas.blocks
			.filter((block) => block.type !== "setup")
			.map((block) => ({ block, depth: canvas.depthOf(block) }))
			.sort((a, b) => a.depth - b.depth)
			.map((entry) => entry.block);
	}

	get count(): number {
		return this.canvas.blocks.filter(counted).length;
	}

	get loading(): boolean {
		return !this.missing && this.canvas.sync !== "synced" && !this.snapshot;
	}

	destroy(): void {
		this.canvas.destroy();
	}
}
