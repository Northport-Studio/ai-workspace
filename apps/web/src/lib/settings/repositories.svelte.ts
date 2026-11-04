import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

type WorkspaceRepo = components["schemas"]["WorkspaceRepo"];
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
}
