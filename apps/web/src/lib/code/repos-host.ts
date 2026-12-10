/**
 * The repository functions of a `CanvasHost`: what the canvas's repository
 * menu needs from the page. The workspace frame spreads these into
 * its host:
 *
 *   const repoHost = createRepoHost({ workspaceId: ws.id, org: ws.orgId, onCanvas: () => repoIdsOnTheCanvas });
 *   const host: CanvasHost = { …, ...repoHost };
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import type { CanvasHost, MountOptions, MountedRepoInfo, RepoOption } from "#lib/canvas/host.ts";

type Repo = components["schemas"]["Repo"];
type WorkspaceRepo = components["schemas"]["WorkspaceRepo"];

export type RepoHost = Required<Pick<CanvasHost, "loadRepos" | "addRepo" | "releaseRepo" | "createRepo" | "loadBranches" | "setBranch" | "loadPulls">> & { setReadOnly: NonNullable<CanvasHost["setRepoReadOnly"]> };

export interface RepoHostOptions {
	workspaceId: string;
	/** Organization id or slug. */
	org: string;
	/**
	 * Ids of the repositories that already have a block on this canvas; they
	 * are left out of the list. Without it every connected repository is offered.
	 */
	onCanvas?: () => Iterable<string>;
	/** How often a clone in progress is checked. */
	pollMs?: number;
	/** How long a clone may take before `addRepo` gives up waiting. */
	timeoutMs?: number;
}

const describe = (repo: Repo): string => repo.description?.trim() || `${repo.private ? "Private" : "Public"}, ${repo.defaultBranch}`;

export function createRepoHost(options: RepoHostOptions): RepoHost {
	const { workspaceId, org, pollMs = 600, timeoutMs = 10 * 60_000 } = options;

	const mounted = async (): Promise<WorkspaceRepo[]> => (await unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws: workspaceId } } }))).repos;

	/** The branch the workspace reads is the one that was chosen for it, the repository's default until then. */
	const infoOf = (mount: WorkspaceRepo): MountedRepoInfo => ({ repoId: mount.repo.id, slug: mount.repo.slug, title: mount.repo.fullName, branch: mount.branch || mount.repo.defaultBranch });

	/** Resolves once the runner has the clone; rejects with the clone error. */
	async function whenReady(first: WorkspaceRepo): Promise<MountedRepoInfo> {
		const deadline = Date.now() + timeoutMs;
		let current: WorkspaceRepo | undefined = first;
		for (;;) {
			if (current?.status === "ready") return infoOf(current);
			if (current?.status === "error") throw new Error(current.error || "The repository could not be cloned.");
			if (!current) throw new Error("The repository was removed from the canvas while it was being cloned.");
			if (Date.now() > deadline) throw new Error("Cloning is taking longer than expected. It continues on the computer; try adding the repository again later.");
			await new Promise((resolve) => setTimeout(resolve, pollMs));
			current = (await mounted()).find((entry) => entry.repo.id === first.repo.id);
		}
	}


	async function addRepo(id: string, mountOptions: MountOptions = {}): Promise<MountedRepoInfo> {
		const mount = await unwrap(api.POST("/v1/workspaces/{ws}/repos", { params: { path: { ws: workspaceId } }, body: { repoId: id } }));
		// Not waiting: the repo block is on the canvas while the runner clones, and shows how that goes.
		if (mountOptions.wait === false && mount.status !== "error") return infoOf(mount);
		return whenReady(mount);
	}

	return {
		async loadRepos(): Promise<RepoOption[]> {
			const { repos } = await unwrap(api.GET("/v1/orgs/{org}/repos", { params: { path: { org } } }));
			const taken = new Set(options.onCanvas?.() ?? []);
			return repos
				.filter((repo) => !taken.has(repo.id))
				.map((repo) => ({ id: repo.id, label: repo.fullName, description: describe(repo), private: repo.private, about: repo.description?.trim() || undefined, branch: repo.defaultBranch }));
		},
		addRepo,
		releaseRepo: (id: string) => unwrap(api.POST("/v1/workspaces/{ws}/repos/{id}/release", { params: { path: { ws: workspaceId, id } } })),
		async createRepo(name: string, mountOptions?: MountOptions): Promise<MountedRepoInfo> {
			const repo = await unwrap(api.POST("/v1/orgs/{org}/repos/new", { params: { path: { org } }, body: { name, private: true } }));
			return addRepo(repo.id, mountOptions);
		},
		loadBranches: (id: string) => unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/branches", { params: { path: { ws: workspaceId, id } } })),
		loadPulls: async (id: string) => (await unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/pulls", { params: { path: { ws: workspaceId, id } } }))).pulls,
		async setReadOnly(id: string, readOnly: boolean): Promise<void> {
			await unwrap(api.PUT("/v1/workspaces/{ws}/repos/{id}/read-only", { params: { path: { ws: workspaceId, id } }, body: { readOnly } }));
		},
		/** Resolves once the runner has checked the branch out. */
		async setBranch(id: string, branch: string): Promise<{ branch: string }> {
			const mount = await unwrap(api.PUT("/v1/workspaces/{ws}/repos/{id}/branch", { params: { path: { ws: workspaceId, id } }, body: { branch } }));
			if (mount.status === "error") throw new Error(mount.error || `${branch} could not be checked out.`);
			return { branch: mount.branch || branch };
		},
	};
}
