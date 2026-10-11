/**
 * Repositories follow the boards. A repository is connected to the organization once; on a board it is added and
 * removed like any other block. The workspace's copy of it (the clone the runner keeps) is not something people
 * manage: adding the block makes it, and this gives it back once the block is gone. The API decides whether it
 * really goes (another board may still show it, a project may work in it).
 */
export interface BoardReposOptions {
	/** The repository has no block on this tab any more. Resolves to whether the workspace's copy went. */
	release(repoId: string): Promise<{ released: boolean }>;
	/** A block of a repository that was given back is here again (an undo, a paste): the workspace gets its copy again. */
	mount(repoId: string): Promise<unknown>;
	/** How long a removed block may come back (undo) before the copy is given back. */
	graceMs?: number;
}

export class BoardRepos {
	#doc: string | null = null;
	/** The repositories with a block on the tab when it was last looked at; null until it has been read once. */
	#seen: Set<string> | null = null;
	readonly #released = new Set<string>();
	readonly #pending = new Map<string, ReturnType<typeof setTimeout>>();

	constructor(private readonly options: BoardReposOptions) {}

	/**
	 * Call with the repositories that have a block on the open tab, whenever they change. `ready`: the tab's document
	 * is in sync and this person may change it; until then nothing is concluded from what is missing.
	 */
	watch(docId: string, repoIds: Iterable<string>, ready: boolean): void {
		if (docId !== this.#doc) {
			this.#doc = docId;
			this.#seen = null;
		}
		if (!ready) return;
		const now = new Set(repoIds);
		for (const id of this.#seen ?? []) if (!now.has(id)) this.#schedule(id);
		for (const id of now) {
			const timer = this.#pending.get(id);
			if (timer) {
				clearTimeout(timer);
				this.#pending.delete(id);
			}
			if (this.#released.delete(id)) void this.options.mount(id).catch(() => {});
		}
		this.#seen = now;
	}

	#schedule(repoId: string): void {
		if (this.#pending.has(repoId)) return;
		this.#pending.set(
			repoId,
			setTimeout(() => {
				this.#pending.delete(repoId);
				void this.#release(repoId);
			}, this.options.graceMs ?? 10_000),
		);
	}

	async #release(repoId: string): Promise<void> {
		try {
			if ((await this.options.release(repoId)).released) this.#released.add(repoId);
		} catch {
			// The runner is away or the workspace is read-only now: the copy stays, which costs nothing but disk.
		}
	}

	/** The workspace is being left: what was removed a moment ago is given back now. */
	destroy(): void {
		for (const [repoId, timer] of this.#pending) {
			clearTimeout(timer);
			void this.#release(repoId);
		}
		this.#pending.clear();
	}
}
