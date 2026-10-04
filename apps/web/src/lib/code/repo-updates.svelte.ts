/**
 * Asks the API to fetch a workspace's copy of a repository now and then while
 * a repo block shows it, so pushes made elsewhere reach the canvas where no
 * GitHub webhook announces them. Nothing is read from the answer: a copy that
 * moved is announced as `git.changed`, which the file lists already follow.
 */
import { ApiRequestError, api, unwrap } from "#lib/api.ts";

/** How often a repository on screen is fetched. */
const FETCH_MS = 120_000;
/** The shortest gap between two fetches of one repository, also when the tab comes back. */
const STALE_MS = 60_000;

class RepoUpdates {
	readonly #users = new Map<string, number>();
	readonly #lastAsked = new Map<string, number>();
	/** Repositories this person may not fetch (a viewer), or that are gone. */
	readonly #refused = new Set<string>();
	#timer: ReturnType<typeof setInterval> | null = null;

	readonly #onVisible = () => this.#askAll();

	/** Starts fetching a repository now and then; call the returned function when done (it is what an `$effect` returns). */
	use(workspaceId: string, repoId: string): () => void {
		const key = `${workspaceId}\n${repoId}`;
		this.#users.set(key, (this.#users.get(key) ?? 0) + 1);
		if (!this.#timer) {
			this.#timer = setInterval(() => this.#askAll(), FETCH_MS);
			document.addEventListener("visibilitychange", this.#onVisible);
		}
		void this.#ask(key);
		let released = false;
		return () => {
			if (released) return;
			released = true;
			const left = (this.#users.get(key) ?? 1) - 1;
			if (left > 0) return void this.#users.set(key, left);
			this.#users.delete(key);
			if (this.#users.size || !this.#timer) return;
			clearInterval(this.#timer);
			this.#timer = null;
			document.removeEventListener("visibilitychange", this.#onVisible);
		};
	}

	#askAll(): void {
		for (const key of this.#users.keys()) void this.#ask(key);
	}

	async #ask(key: string): Promise<void> {
		if (document.visibilityState !== "visible" || this.#refused.has(key)) return;
		if (Date.now() - (this.#lastAsked.get(key) ?? 0) < STALE_MS) return;
		this.#lastAsked.set(key, Date.now());
		const [ws, id] = key.split("\n") as [string, string];
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/repos/{id}/fetch", { params: { path: { ws, id } } }));
		} catch (err) {
			if (err instanceof ApiRequestError && (err.status === 403 || err.status === 404)) this.#refused.add(key);
		}
	}
}

export const repoUpdates = new RepoUpdates();
