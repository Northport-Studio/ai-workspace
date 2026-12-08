/**
 * What a canvas keeps for its repository blocks, beside the document: each block's branch panel, the window of pull
 * requests or branches that is open, the explorer of the expanded repository, and the picker of an older canvas's
 * repository placeholder. One per canvas, so the block components only draw them.
 */
import { untrack } from "svelte";
import type { BlockOf } from "@yard/shared/canvas";
import { ExplorerState } from "#lib/code/explorer.svelte.ts";
import type { CanvasState } from "./canvas.svelte.ts";
import { RepoBranchState } from "./repo-branch.svelte.ts";
import { RepoRefsState } from "./repo-refs.svelte.ts";
import { SetupState } from "./setup.svelte.ts";

export class RepoBlocks {
	#branches = new Map<string, RepoBranchState>();
	#setups = new Map<string, SetupState>();

	constructor(private readonly canvas: CanvasState) {}

	/** The block as the document has it now; the last one seen once it is gone, so a closing panel still reads. */
	#repo(first: BlockOf<"repo">): () => BlockOf<"repo"> {
		let last = first;
		return () => {
			const now = this.canvas.byId.get(first.id);
			if (now?.type === "repo") last = now;
			return last;
		};
	}

	/** Forgets what was kept for blocks no longer on the canvas. */
	#prune(map: Map<string, unknown>): void {
		const blocks = untrack(() => this.canvas.byId);
		for (const id of map.keys()) if (!blocks.has(id)) map.delete(id);
	}

	/** The "Main branch" panel of a repo block. */
	branch(block: BlockOf<"repo">): RepoBranchState {
		let found = this.#branches.get(block.id);
		if (!found) {
			this.#prune(this.#branches);
			this.#branches.set(block.id, (found = new RepoBranchState(this.canvas, this.#repo(block))));
		}
		return found;
	}

	/** The repository picker of an older canvas's placeholder block. */
	setup(blockId: string): SetupState {
		let found = this.#setups.get(blockId);
		if (!found) {
			this.#prune(this.#setups);
			this.#setups.set(blockId, (found = new SetupState(this.canvas, blockId)));
		}
		return found;
	}

	readonly #refsKey = $derived.by(() => {
		const open = this.canvas.repoWindow;
		return open ? `${open.blockId}\n${open.kind}` : null;
	});

	/** The block menu's "Pull requests" / "Branches" window that is open: a new list each time it opens. */
	readonly refs = $derived.by((): RepoRefsState | null => {
		if (!this.#refsKey) return null;
		return untrack(() => {
			const open = this.canvas.repoWindow;
			const block = open ? this.canvas.byId.get(open.blockId) : undefined;
			return open && block?.type === "repo" ? new RepoRefsState(this.canvas, this.#repo(block), open.kind) : null;
		});
	});

	readonly #explorerKey = $derived.by(() => {
		const block = this.canvas.expandedItem?.block;
		return block?.type === "repo" ? `${block.id}\n${block.slug}\n${block.branch}` : null;
	});

	/** The explorer of the expanded repository: a new one for another block, or when another branch is checked out. */
	readonly explorer = $derived.by((): ExplorerState | null => {
		if (!this.#explorerKey) return null;
		return untrack(() => {
			const block = this.canvas.expandedItem?.block;
			if (block?.type !== "repo") return null;
			const current = this.#repo(block);
			return new ExplorerState({
				workspaceId: this.canvas.host.workspaceId,
				repo: block.slug,
				highlights: () => {
					const shown = this.canvas.expandedItem?.block;
					return shown?.type === "repo" && shown.id === block.id ? shown.highlights : current().highlights;
				},
				onchange: (next) => this.canvas.setHighlights(block.id, next),
				initial: this.canvas.expandedFocus,
			});
		});
	});
}

const kept = new WeakMap<CanvasState, RepoBlocks>();

/** The repository blocks' state of this canvas. */
export function repoBlocksOf(canvas: CanvasState): RepoBlocks {
	let found = kept.get(canvas);
	if (!found) kept.set(canvas, (found = new RepoBlocks(canvas)));
	return found;
}
