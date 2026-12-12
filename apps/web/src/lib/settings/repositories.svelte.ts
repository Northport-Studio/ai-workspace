import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type WorkspaceRepo = components["schemas"]["WorkspaceRepo"];
type Repo = components["schemas"]["Repo"];

/** The repositories of a workspace, and the organization's other ones that can be added to it. */
export class WorkspaceRepositories {
	repos = $state.raw<WorkspaceRepo[]>([]);
	/** The organization's connected repositories that are not in this workspace yet. */
	others = $state.raw<Repo[]>([]);
	loading = $state(true);
	error = $state<string | null>(null);
	/** The repository being added. */
	adding = $state<string | null>(null);

	constructor(
		private readonly workspaceId: string,
		private readonly org: string,
	) {}

	async load(): Promise<void> {
		try {
			const [mounted, all] = await Promise.all([
				unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws: this.workspaceId } } })),
				unwrap(api.GET("/v1/orgs/{org}/repos", { params: { path: { org: this.org } } })).catch(() => ({ repos: [] as Repo[] })),
			]);
			this.repos = mounted.repos;
			const have = new Set(mounted.repos.map((entry) => entry.repo.id));
			this.others = all.repos.filter((repo) => !have.has(repo.id));
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	/** Adds a repository to the workspace: the runner clones it, and the list shows how that goes. */
	async add(repoId: string): Promise<boolean> {
		this.adding = repoId;
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/repos", { params: { path: { ws: this.workspaceId } }, body: { repoId } }));
			await this.load();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.adding = null;
		}
	}

	/** The repository being tried again (`retry`). */
	retrying = $state<string | null>(null);

	/** "Try again" / "Restart clone": clones or fetches it again now. A refusal (one is still running) says why. */
	async retry(entry: WorkspaceRepo): Promise<void> {
		this.retrying = entry.repo.id;
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/repos/{id}/retry", { params: { path: { ws: this.workspaceId, id: entry.repo.id } } }));
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.retrying = null;
		}
		await this.load();
	}

	/** While a clone runs, reads the list again every few seconds so its progress and timing stay current. Returns the stop. */
	watch(everyMs = 5000): () => void {
		const timer = setInterval(() => {
			if (this.repos.some((entry) => entry.state === "cloning" || entry.state === "fetching")) void this.load();
		}, everyMs);
		return () => clearInterval(timer);
	}

	/** The repository whose branches are offered, its branches (null while listed) and the one chosen. */
	branching = $state<{ entry: WorkspaceRepo; branches: string[] | null; picked: string; busy: boolean } | null>(null);
	/** The repository whose removal is being confirmed, and then carried out (`busy`). */
	removing = $state<{ entry: WorkspaceRepo; busy: boolean } | null>(null);

	/** "Change branch…": lists the repository's branches, fetched from its remote first. */
	async askBranch(entry: WorkspaceRepo): Promise<void> {
		const current = entry.branch || entry.repo.defaultBranch;
		this.branching = { entry, branches: null, picked: current, busy: false };
		try {
			const listed = await unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/branches", { params: { path: { ws: this.workspaceId, id: entry.repo.id } } }));
			if (this.branching?.entry.repo.id === entry.repo.id) this.branching = { ...this.branching, branches: [...new Set([current, ...listed.branches])] };
		} catch (err) {
			this.error = errorText(err);
			this.branching = null;
		}
	}

	/** Reads the repository at the branch chosen: projects start from it from now on. */
	async confirmBranch(): Promise<boolean> {
		const asked = this.branching;
		if (!asked || asked.busy) return false;
		this.branching = { ...asked, busy: true };
		try {
			await unwrap(api.PUT("/v1/workspaces/{ws}/repos/{id}/branch", { params: { path: { ws: this.workspaceId, id: asked.entry.repo.id } }, body: { branch: asked.picked } }));
			this.branching = null;
			await this.load();
			return true;
		} catch (err) {
			this.error = errorText(err);
			this.branching = null;
			return false;
		}
	}

	/** Takes the repository out of the workspace. Refused while a project works in it; the reason is shown. */
	async confirmRemove(): Promise<boolean> {
		const asked = this.removing;
		if (!asked || asked.busy) return false;
		this.removing = { ...asked, busy: true };
		try {
			await unwrap(api.DELETE("/v1/workspaces/{ws}/repos/{id}", { params: { path: { ws: this.workspaceId, id: asked.entry.repo.id } } }));
			await this.load();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.removing = null;
		}
	}
}
