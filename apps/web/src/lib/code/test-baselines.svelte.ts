/**
 * The test baseline of each repository a repo block shows (`GET …/repos/{id}/tests/baseline`): what fails on the
 * workspace's branch, at which commit and since when. Read once per block and again on `tests.baseline` events (one
 * that only says how far the running commands are is taken as it is, without reading anything again);
 * "Refresh test baseline" in the block's menu takes a new one (`POST`).
 */
import { SvelteMap } from "svelte/reactivity";
import type { TestBaselineView, TestRun } from "@yard/shared/contract";
import { hasCounts, testRunCount } from "@yard/shared/tests";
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

/** A baseline's running commands in a few words: "e2e: 42 of 118, 2 failed"; a command without counts is only named. */
export function baselineProgress(runs: TestRun[]): string {
	return runs
		.filter((run) => run.state === "running")
		.map((run) => (hasCounts(run) ? `${run.label}: ${testRunCount(run)}${run.failed ? `, ${run.failed} failed` : ""}` : `${run.label} running`))
		.join("; ");
}

/**
 * The line a repo block shows: `Baseline a1b2c3d, 2h old, 14 failing`, while one is taken the command that runs and
 * its counts (`Taking test baseline at a1b2c3d, e2e: 42 of 118`), or why there is none.
 */
export function baselineLine(view: TestBaselineView | undefined, now: number): { text: string; tone: "plain" | "warn" | "busy" } | null {
	const b = view?.baseline;
	if (!view || !view.configured) return null;
	if (!b) return { text: "No test baseline yet", tone: "plain" };
	const sha = b.sha.slice(0, 7);
	if (b.status === "running") {
		const far = baselineProgress(view.progress ?? []);
		return { text: far ? `Taking test baseline at ${sha}, ${far}` : `Taking test baseline at ${sha}…`, tone: "busy" };
	}
	if (b.status === "failed") return { text: `No test baseline at ${sha}: ${b.error ?? "it failed"}`, tone: "warn" };
	const s = Math.max(0, Math.round((now - Date.parse(b.finishedAt ?? b.startedAt)) / 1000));
	const age = s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m old` : s < 86_400 ? `${Math.floor(s / 3600)}h old` : `${Math.floor(s / 86_400)}d old`;
	return { text: `Baseline ${sha}, ${age}, ${b.failures.length} failing${b.stale ? ", stale" : ""}`, tone: b.stale ? "warn" : "plain" };
}
