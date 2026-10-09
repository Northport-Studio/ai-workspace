import { SvelteMap } from "svelte/reactivity";

/**
 * How many open pull requests each repository has, for its repo block. Read once per page when someone selects the
 * block (each read costs GitHub calls per pull request, and fails for people without access to the repository), and
 * again whenever its "Pull requests" window lists them.
 */
class OpenPullCounts {
	readonly #counts = new SvelteMap<string, number>();
	readonly #asked = new Set<string>();

	get(workspaceId: string, repoId: string): number | null {
		return this.#counts.get(`${workspaceId}:${repoId}`) ?? null;
	}

	set(workspaceId: string, repoId: string, count: number): void {
		this.#counts.set(`${workspaceId}:${repoId}`, count);
	}

	/** Reads the count unless it was asked for already on this page. A failure leaves it unknown. */
	async read(workspaceId: string, repoId: string, load: (repoId: string) => Promise<unknown[]>): Promise<void> {
		const key = `${workspaceId}:${repoId}`;
		if (this.#asked.has(key)) return;
		this.#asked.add(key);
		try {
			this.set(workspaceId, repoId, (await load(repoId)).length);
		} catch {
			// No access on GitHub, or GitHub is away: the block says nothing about pull requests.
		}
	}
}

export const openPullCounts = new OpenPullCounts();
