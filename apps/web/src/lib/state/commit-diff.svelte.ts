/**
 * What one commit of the canvas history changed: its files and, for each
 * file that is open, the diff against the commit before it. Made when a
 * commit in the history list is clicked; thrown away when the overlay closes.
 */
import type { components } from "@yard/shared/client";
import type { DiffLine } from "@yard/shared/ui";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { highlightDiff, parseDiff } from "#lib/code/diff.ts";
import { errorText } from "#lib/format/nav.ts";

export type CommitFile = components["schemas"]["GitFileChange"];

export interface CommitFileDiff {
	lines: DiffLine[];
	truncated: boolean;
	loading: boolean;
	error: string | null;
}

/** Files whose diff is opened without being asked for. */
const AUTO_OPEN = 6;

export class CommitDiff {
	files = $state.raw<CommitFile[]>([]);
	loading = $state(true);
	error = $state<string | null>(null);
	readonly open = new SvelteSet<string>();
	readonly diffs = new SvelteMap<string, CommitFileDiff>();

	constructor(
		private readonly workspaceId: string,
		private readonly container: string | null,
		readonly sha: string,
		/** The repository of a project's worktree: the commit is of its branch, not of the canvas history. */
		private readonly repo: string | null = null,
	) {}

	get #params() {
		return { path: { ws: this.workspaceId }, query: this.container && this.repo ? { scope: "worktree" as const, container: this.container, repo: this.repo } : this.container ? { scope: "container" as const, container: this.container } : { scope: "workspace" as const } };
	}

	get additions(): number {
		return this.files.reduce((sum, file) => sum + file.additions, 0);
	}

	get deletions(): number {
		return this.files.reduce((sum, file) => sum + file.deletions, 0);
	}

	async load(): Promise<void> {
		this.loading = true;
		try {
			const params = this.#params;
			this.files = (await unwrap(api.GET("/v1/workspaces/{ws}/git/diff-files", { params: { path: params.path, query: { ...params.query, target: this.sha } } }))).files;
			this.error = null;
			for (const file of this.files.slice(0, AUTO_OPEN)) this.toggle(file.path);
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	toggle(path: string): void {
		if (this.open.delete(path)) return;
		this.open.add(path);
		if (!this.diffs.has(path)) void this.#loadDiff(path);
	}

	async #loadDiff(path: string): Promise<void> {
		this.diffs.set(path, { lines: [], truncated: false, loading: true, error: null });
		try {
			const params = this.#params;
			const result = await unwrap(api.GET("/v1/workspaces/{ws}/git/diff", { params: { path: params.path, query: { ...params.query, target: this.sha, path } } }));
			this.diffs.set(path, { lines: await highlightDiff(parseDiff(result.diff), path), truncated: result.truncated, loading: false, error: null });
		} catch (err) {
			this.diffs.set(path, { lines: [], truncated: false, loading: false, error: errorText(err) });
		}
	}
}
