/**
 * The Plain diff tab: exactly `git diff <merge base> <head>` of the digest's range (`between:` target), file by file
 * with the existing diff rows. Files open on demand; the first few open by themselves.
 */
import type { components } from "@yard/shared/client";
import type { DiffLine } from "@yard/shared/ui";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { highlightDiff, parseDiff } from "#lib/code/diff.ts";
import { errorText } from "#lib/format/nav.ts";

export type PlainFile = components["schemas"]["GitFileChange"];

export interface PlainFileDiff {
	lines: DiffLine[];
	truncated: boolean;
	loading: boolean;
	error: string | null;
}

const AUTO_OPEN = 4;

export class PlainDiff {
	files = $state.raw<PlainFile[]>([]);
	loading = $state(true);
	error = $state<string | null>(null);
	readonly open = new SvelteSet<string>();
	readonly diffs = new SvelteMap<string, PlainFileDiff>();

	constructor(
		private readonly workspaceId: string,
		private readonly container: string,
		private readonly repo: string,
		readonly baseSha: string,
		readonly headSha: string,
	) {}

	get #query() {
		return { scope: "worktree" as const, container: this.container, repo: this.repo, target: `between:${this.baseSha}..${this.headSha}` };
	}

	get additions(): number {
		return this.files.reduce((n, f) => n + f.additions, 0);
	}

	get deletions(): number {
		return this.files.reduce((n, f) => n + f.deletions, 0);
	}

	async load(): Promise<void> {
		this.loading = true;
		try {
			this.files = (await unwrap(api.GET("/v1/workspaces/{ws}/git/diff-files", { params: { path: { ws: this.workspaceId }, query: this.#query } }))).files;
			this.error = null;
			for (const file of this.files.slice(0, AUTO_OPEN)) if (!file.binary) this.toggle(file.path);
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

	/** Opens one file (from a change's "Plain diff"). */
	reveal(path: string): void {
		if (!this.open.has(path)) this.toggle(path);
	}

	async #loadDiff(path: string): Promise<void> {
		this.diffs.set(path, { lines: [], truncated: false, loading: true, error: null });
		try {
			const result = await unwrap(api.GET("/v1/workspaces/{ws}/git/diff", { params: { path: { ws: this.workspaceId }, query: { ...this.#query, path } } }));
			this.diffs.set(path, { lines: await highlightDiff(parseDiff(result.diff), path), truncated: result.truncated, loading: false, error: null });
		} catch (err) {
			this.diffs.set(path, { lines: [], truncated: false, loading: false, error: errorText(err) });
		}
	}
}
