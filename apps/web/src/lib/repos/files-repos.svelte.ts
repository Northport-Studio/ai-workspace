/**
 * Repositories in Files (A13): the repositories mounted in the project, each a folder `repos/<slug>` of its files, with
 * the branch checked out (the ref picker), Fetch and read-only. The Files page shows them in its column and, for the
 * open repository folder, in the inspector (`RepoInspector`). The client is injectable for the tests.
 */
import type { components } from "@yard/shared/client";
import type { Branch } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type WorkspaceRepo = components["schemas"]["WorkspaceRepo"];
export type RepoBranches = components["schemas"]["RepoBranches"];

export interface ReposClient {
	list(ws: string): Promise<WorkspaceRepo[]>;
	branches(ws: string, id: string): Promise<RepoBranches>;
	checkout(ws: string, id: string, branch: string): Promise<WorkspaceRepo>;
	fetch(ws: string, id: string): Promise<WorkspaceRepo>;
	readOnly(ws: string, id: string, readOnly: boolean): Promise<WorkspaceRepo>;
}

export const reposApi: ReposClient = {
	list: async (ws) => (await unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws } } }))).repos,
	branches: (ws, id) => unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/branches", { params: { path: { ws, id } } })),
	checkout: (ws, id, branch) => unwrap(api.PUT("/v1/workspaces/{ws}/repos/{id}/branch", { params: { path: { ws, id } }, body: { branch } })),
	fetch: (ws, id) => unwrap(api.POST("/v1/workspaces/{ws}/repos/{id}/fetch", { params: { path: { ws, id } } })),
	readOnly: (ws, id, readOnly) => unwrap(api.PUT("/v1/workspaces/{ws}/repos/{id}/read-only", { params: { path: { ws, id } }, body: { readOnly } })),
};

/** The folder of a repository's files in the workspace home. */
export const repoFolder = (slug: string): string => `repos/${slug}`;

/** The repository a Files folder is in (`repos/<slug>` or below), if any. */
export function repoOfFolder(repos: WorkspaceRepo[], path: string): WorkspaceRepo | null {
	const m = /^repos\/([^/]+)/.exec(path);
	return m ? (repos.find((r) => r.repo.slug === m[1]) ?? null) : null;
}

/** The branches as the ref picker draws them: the checked-out one marked, by their last commit. */
export function branchesOf(found: RepoBranches | undefined, current: string): Branch[] {
	if (!found) return current ? [{ name: current, current: true }] : [];
	const dates = new Map(found.details.map((d) => [d.name, d.date]));
	return found.branches.map((name) => ({ name, current: name === (found.current || current), ...(dates.get(name) ? { updated: dates.get(name) } : {}) }));
}

export class FilesRepos {
	repos = $state.raw<WorkspaceRepo[]>([]);
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The branches of each repository, read when its inspector opens. */
	branches = $state.raw<Record<string, RepoBranches>>({});
	/** The repository a checkout, fetch or read-only change is running on. */
	busy = $state<string | null>(null);

	constructor(
		private readonly workspaceId: () => string | null,
		private readonly opts: { notify: (text: string, tone?: "default" | "error") => void; client?: ReposClient },
	) {}

	private get client(): ReposClient {
		return this.opts.client ?? reposApi;
	}

	async load(): Promise<void> {
		const ws = this.workspaceId();
		if (!ws) return;
		this.loading = true;
		try {
			const repos = await this.client.list(ws);
			if (ws !== this.workspaceId()) return;
			this.repos = repos;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
			this.loaded = true;
		}
	}

	async loadBranches(id: string, force = false): Promise<void> {
		const ws = this.workspaceId();
		if (!ws || (this.branches[id] && !force)) return;
		try {
			this.branches = { ...this.branches, [id]: await this.client.branches(ws, id) };
		} catch (err) {
			this.opts.notify(`The branches could not be read: ${errorText(err)}`, "error");
		}
	}

	private put(next: WorkspaceRepo) {
		this.repos = this.repos.map((r) => (r.repo.id === next.repo.id ? next : r));
	}

	private async run(id: string, what: string, act: (ws: string) => Promise<WorkspaceRepo>, done?: string): Promise<boolean> {
		const ws = this.workspaceId();
		if (!ws || this.busy) return false;
		this.busy = id;
		try {
			this.put(await act(ws));
			if (done) this.opts.notify(done);
			return true;
		} catch (err) {
			this.opts.notify(`${what}: ${errorText(err)}`, "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	/** Checks a branch out in the workspace's copy; the folder's files are that branch's afterwards. */
	async checkout(id: string, branch: string): Promise<boolean> {
		const ok = await this.run(id, "The branch could not be checked out", (ws) => this.client.checkout(ws, id, branch), `Checked out ${branch}`);
		if (ok) void this.loadBranches(id, true);
		return ok;
	}

	fetch(id: string): Promise<boolean> {
		return this.run(id, "Fetch failed", (ws) => this.client.fetch(ws, id), "Fetched");
	}

	setReadOnly(id: string, readOnly: boolean): Promise<boolean> {
		return this.run(id, "The repository could not be changed", (ws) => this.client.readOnly(ws, id, readOnly), readOnly ? "Read-only: agents read, nobody writes" : "Editable again");
	}
}
