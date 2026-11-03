/**
 * What the Repositories page and a repository's explorer read about a repository beyond its files: its branches,
 * open pull requests and commits. Read on demand, once per repository (and again on `reload`); read-only.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type RepoPull = components["schemas"]["RepoPull"];
export type RepoBranch = components["schemas"]["RepoBranch"];
export type RepoCommit = components["schemas"]["GitCommit"];

interface Slice<T> {
	loading: boolean;
	error: string | null;
	items: T[];
	/** The first answer has come. */
	loaded: boolean;
}

const empty = <T>(): Slice<T> => ({ loading: false, error: null, items: [], loaded: false });

export class RepoData {
	pulls = $state.raw<Record<string, Slice<RepoPull>>>({});
	branches = $state.raw<Record<string, Slice<RepoBranch>>>({});
	commits = $state.raw<Record<string, Slice<RepoCommit>>>({});

	constructor(private readonly workspaceId: () => string) {}

	pullsOf = (repoId: string): Slice<RepoPull> => this.pulls[repoId] ?? empty();
	branchesOf = (repoId: string): Slice<RepoBranch> => this.branches[repoId] ?? empty();
	commitsOf = (slug: string): Slice<RepoCommit> => this.commits[slug] ?? empty();

	async loadPulls(repoId: string, force = false): Promise<void> {
		const known = this.pulls[repoId];
		if (known && !force && (known.loading || known.loaded)) return;
		this.pulls = { ...this.pulls, [repoId]: { ...(known ?? empty()), loading: true, error: null } };
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/pulls", { params: { path: { ws: this.workspaceId(), id: repoId } } }));
			this.pulls = { ...this.pulls, [repoId]: { loading: false, error: null, items: found.pulls, loaded: true } };
		} catch (err) {
			this.pulls = { ...this.pulls, [repoId]: { loading: false, error: errorText(err), items: [], loaded: true } };
		}
	}

	async loadBranches(repoId: string, force = false): Promise<void> {
		const known = this.branches[repoId];
		if (known && !force && (known.loading || known.loaded)) return;
		this.branches = { ...this.branches, [repoId]: { ...(known ?? empty()), loading: true, error: null } };
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/branches", { params: { path: { ws: this.workspaceId(), id: repoId } } }));
			// An older runner gives names only.
			const items = found.details?.length ? found.details : found.branches.map((name) => ({ name, commit: "", date: "", subject: "" }));
			this.branches = { ...this.branches, [repoId]: { loading: false, error: null, items, loaded: true } };
		} catch (err) {
			this.branches = { ...this.branches, [repoId]: { loading: false, error: errorText(err), items: [], loaded: true } };
		}
	}

	async loadCommits(slug: string, force = false): Promise<void> {
		const known = this.commits[slug];
		if (known && !force && (known.loading || known.loaded)) return;
		this.commits = { ...this.commits, [slug]: { ...(known ?? empty()), loading: true, error: null } };
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/git/commits", { params: { path: { ws: this.workspaceId() }, query: { scope: "repo", repo: slug } } }));
			this.commits = { ...this.commits, [slug]: { loading: false, error: null, items: found.commits, loaded: true } };
		} catch (err) {
			this.commits = { ...this.commits, [slug]: { loading: false, error: errorText(err), items: [], loaded: true } };
		}
	}
}
