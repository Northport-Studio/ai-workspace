/**
 * The test baseline of each repository a repo block shows (`GET …/repos/{id}/tests/baseline`): what fails on the
 * workspace's branch, at which commit and since when. Read once per block and again on `tests.baseline` events (one
 * that only says how far the running commands are is taken as it is, without reading anything again);
 * "Refresh test baseline" in the block's menu takes a new one (`POST`).
 */
import { SvelteMap } from "svelte/reactivity";
import type { TestBaselineView, TestRun } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";

class TestBaselines {
	readonly #views = new SvelteMap<string, TestBaselineView>();
	readonly #users = new Map<string, number>();
	readonly #offs = new Map<string, () => void>();
	/** Workspaces whose events are followed, with how many repositories use them. */
	readonly #workspaces = new Map<string, number>();

	/** What is known of a repository's baseline, or undefined before it was read. */
	get(workspaceId: string, repoId: string): TestBaselineView | undefined {
		return this.#views.get(`${workspaceId}\n${repoId}`);
	}

	/** Reads a repository's baseline and follows it; call the returned function when done (what an `$effect` returns). */
	use(workspaceId: string, repoId: string, slug: string): () => void {
		const key = `${workspaceId}\n${repoId}`;
		this.#users.set(key, (this.#users.get(key) ?? 0) + 1);
		if (!this.#offs.has(workspaceId)) {
			this.#offs.set(
				workspaceId,
				hub.subscribe(`ws:${workspaceId}`, (event) => {
					if (event.name !== "tests.baseline") return;
					const { repo, progress } = (event.payload ?? {}) as { repo?: string; progress?: TestRun[] };
					for (const k of this.#users.keys()) {
						if (!k.startsWith(`${workspaceId}\n`)) continue;
						const view = this.#views.get(k);
						// The running commands moved on: nothing else about the baseline changed.
						if (progress && view?.baseline?.status === "running" && this.#slugs.get(k) === repo) this.#views.set(k, { ...view, progress });
						else if (!progress) void this.#load(k, repo);
					}
				}),
			);
		}
		this.#workspaces.set(workspaceId, (this.#workspaces.get(workspaceId) ?? 0) + 1);
		this.#slugs.set(key, slug);
		void this.#load(key);
		let released = false;
		return () => {
			if (released) return;
			released = true;
			const left = (this.#users.get(key) ?? 1) - 1;
			if (left > 0) this.#users.set(key, left);
			else this.#users.delete(key);
			const ws = (this.#workspaces.get(workspaceId) ?? 1) - 1;
			if (ws > 0) return void this.#workspaces.set(workspaceId, ws);
			this.#workspaces.delete(workspaceId);
			this.#offs.get(workspaceId)?.();
			this.#offs.delete(workspaceId);
		};
	}

	readonly #slugs = new Map<string, string>();

	/** Takes a new baseline at the branch's head. Throws what the API said (no test config, an old runner). */
	async refresh(workspaceId: string, repoId: string): Promise<TestBaselineView> {
		const view = await unwrap(api.POST("/v1/workspaces/{ws}/repos/{id}/tests/baseline", { params: { path: { ws: workspaceId, id: repoId } } }));
		this.#views.set(`${workspaceId}\n${repoId}`, view);
		return view;
	}

	async #load(key: string, onlySlug?: string): Promise<void> {
		if (onlySlug && this.#slugs.get(key) !== onlySlug) return;
		const [ws, id] = key.split("\n") as [string, string];
		try {
			this.#views.set(key, await unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/tests/baseline", { params: { path: { ws, id } } })));
		} catch {
			// Offline, or no access: the block simply shows no baseline line.
		}
	}
}

export const testBaselines = new TestBaselines();

export { baselineLine, baselineProgress } from "./baseline-line.ts";
