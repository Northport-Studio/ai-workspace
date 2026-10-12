/** From this many branches on the list gets a search field. */
const SEARCH_FROM = 9;

/**
 * The branch each repository's worktree starts from in the Create project dialog: the workspace's branch unless one is
 * picked, and the list of branches that opens from a row (read each time it opens).
 */
export class BaseBranches {
	/** Picked per repository id. */
	picked = $state.raw<Record<string, string>>({});
	/** The row whose list is open, and the button it hangs from. */
	open = $state.raw<{ id: string; anchor: HTMLElement } | null>(null);
	loading = $state(false);
	error = $state<string | null>(null);
	query = $state("");
	#branches = $state.raw<string[]>([]);

	constructor(private readonly load: (repoId: string) => Promise<{ branches: string[]; current: string }>) {}

	get searchable(): boolean {
		return this.#branches.length >= SEARCH_FROM;
	}

	/** The branches that match the search (every word of it). */
	readonly branches = $derived.by(() => {
		const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
		return this.#branches.filter((branch) => words.every((word) => branch.toLowerCase().includes(word)));
	});

	/** Opens the list of a row, or closes it when it is the one open. */
	async toggle(id: string, anchor: HTMLElement): Promise<void> {
		if (this.open?.id === id) return this.close();
		this.open = { id, anchor };
		this.query = "";
		this.error = null;
		this.loading = true;
		this.#branches = [];
		try {
			const result = await this.load(id);
			if (this.open?.id === id) this.#branches = result.branches;
		} catch (err) {
			if (this.open?.id === id) this.error = `The branches could not be read. ${err instanceof Error ? err.message : ""}`.trim();
		} finally {
			if (this.open?.id === id) this.loading = false;
		}
	}

	close(): void {
		this.open = null;
	}

	pick(id: string, branch: string): void {
		this.picked = { ...this.picked, [id]: branch };
		this.close();
	}
}
