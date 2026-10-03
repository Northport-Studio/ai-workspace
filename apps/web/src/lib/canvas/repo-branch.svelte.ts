import type { BlockOf } from "@yard/shared/canvas";
import { fileCache } from "#lib/code/file-cache.svelte.ts";
import { repoTrees } from "#lib/code/repo-tree.svelte.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import type { CanvasState } from "./canvas.svelte.ts";

/** From this many branches on the list gets a search field. */
const SEARCH_FROM = 9;

const message = (err: unknown): string => (err instanceof Error ? err.message : "").trim();

/**
 * The branch dropdown of one repo block: the repository's branches (read
 * when it opens), the search, and the switch itself. Choosing a branch has
 * the runner check it out in the workspace's copy; the block shows that
 * while it happens, then names the branch, and everything that reads the
 * repository (the block's file list, code blocks, the explorer) reads it again.
 */
export class RepoBranchState {
	open = $state(false);
	loading = $state(false);
	query = $state("");
	error = $state<string | null>(null);
	/** The branch the runner is checking out right now. */
	switching = $state<string | null>(null);
	#all = $state.raw<string[]>([]);
	#current = $state<string | null>(null);

	constructor(
		private readonly canvas: CanvasState,
		private readonly block: () => BlockOf<"repo">,
	) {}

	/** The page can list and switch branches here (the workspace canvas; on a project's canvas the branch is plain text). */
	get available(): boolean {
		return !!this.canvas.host.loadBranches && !!this.canvas.host.setBranch;
	}

	/** Not while the canvas is read-only (a viewer, the runner offline) or a switch is under way. */
	get disabled(): boolean {
		return this.canvas.readOnly || this.switching !== null;
	}

	/** The branch that is checked out: what the runner said last, else what the block says. */
	get current(): string {
		return this.#current ?? this.block().branch;
	}

	get searchable(): boolean {
		return this.#all.length >= SEARCH_FROM;
	}

	/** The branches that match the search (every word of it), the checked-out one first. */
	readonly branches = $derived.by((): string[] => {
		const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
		const current = this.current;
		return this.#all.filter((branch) => words.every((word) => branch.toLowerCase().includes(word))).sort((a, b) => Number(b === current) - Number(a === current));
	});

	toggle(): void {
		if (this.open) this.close();
		else this.show();
	}

	show(): void {
		if (!this.available) return;
		if (this.canvas.readOnly) return this.canvas.refused();
		if (this.switching) return;
		this.open = true;
		this.query = "";
		this.error = null;
		void this.load();
	}

	close(): void {
		this.open = false;
	}

	async load(): Promise<void> {
		const load = this.canvas.host.loadBranches?.bind(this.canvas.host);
		if (!load) return;
		const block = this.block();
		// What was listed last time shows at once; the fresh list replaces it.
		this.loading = true;
		try {
			const result = await load(block.repoId);
			this.#all = result.branches;
			this.#current = result.current;
			// Checked out by someone else, or before this block knew: the block follows the runner.
			if (result.current && result.current !== block.branch) this.canvas.setRepoBranch(block.id, result.current);
		} catch (err) {
			this.error = `The branches could not be read. ${message(err)}`.trim();
		} finally {
			this.loading = false;
		}
	}

	/** Has the runner check `branch` out. The list closes; the block shows the checkout and then the branch. */
	async pick(branch: string): Promise<void> {
		const set = this.canvas.host.setBranch?.bind(this.canvas.host);
		if (!set || this.switching) return;
		if (this.canvas.readOnly) {
			this.close();
			return this.canvas.refused();
		}
		if (branch === this.current) return this.close();
		const block = this.block();
		this.switching = branch;
		this.close();
		try {
			const result = await set(block.repoId, branch);
			this.#current = result.branch;
			this.canvas.setRepoBranch(block.id, result.branch);
			this.reread();
			this.canvas.host.toast(`${block.title} is on ${result.branch} now. New projects start from it.`);
		} catch (err) {
			this.canvas.host.toast(`${block.title} could not be switched to ${branch}. ${message(err)}`.trim(), "error");
		} finally {
			this.switching = null;
		}
	}

	/** The repository's files are another branch's now: the block's file list, the code blocks and the mounted-repo facts are read again. */
	reread(): void {
		const { workspaceId } = this.canvas.host;
		const { slug } = this.block();
		repoTrees.refresh(workspaceId, slug);
		fileCache.refresh(workspaceId, slug);
		sourcesOf(workspaceId).refresh();
	}
}
