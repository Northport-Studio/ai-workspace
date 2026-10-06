/**
 * The test baseline of each repository a repo block shows (`GET …/repos/{id}/tests/baseline`): what fails on the
 * workspace's branch, at which commit and since when. Read once per block and again on `tests.baseline` events;
 * "Refresh test baseline" in the block's menu takes a new one (`POST`).
 */
import { SvelteMap } from "svelte/reactivity";
import type { TestBaselineView } from "@yard/shared/contract";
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
					const repo = (event.payload as { repo?: string } | undefined)?.repo;
					for (const k of this.#users.keys()) if (k.startsWith(`${workspaceId}\n`)) void this.#load(k, repo);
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

/** The line a repo block shows: `baseline a1b2c3d · 2h old · 14 failing`, or why there is none. */
export function baselineLine(view: TestBaselineView | undefined, now: number): { text: string; tone: "plain" | "warn" | "busy" } | null {
	const b = view?.baseline;
	if (!view || !view.configured) return null;
	if (!b) return { text: "no test baseline yet", tone: "plain" };
	const sha = b.sha.slice(0, 7);
	if (b.status === "running") return { text: `taking test baseline at ${sha}…`, tone: "busy" };
	if (b.status === "failed") return { text: `no test baseline at ${sha}: ${b.error ?? "it failed"}`, tone: "warn" };
	const s = Math.max(0, Math.round((now - Date.parse(b.finishedAt ?? b.startedAt)) / 1000));
	const age = s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m old` : s < 86_400 ? `${Math.floor(s / 3600)}h old` : `${Math.floor(s / 86_400)}d old`;
	return { text: `baseline ${sha} · ${age} · ${b.failures.length} failing${b.stale ? " · stale" : ""}`, tone: b.stale ? "warn" : "plain" };
}
