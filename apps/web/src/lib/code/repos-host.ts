/**
 * The repository functions of a `CanvasHost`: what the "Add a repository"
 * setup block needs from the page. The workspace frame spreads these into
 * its host:
 *
 *   const repoHost = createRepoHost({ workspaceId: ws.id, org: ws.orgId, onCanvas: () => repoIdsOnTheCanvas });
 *   const host: CanvasHost = { …, ...repoHost };
 */
import type { components } from "@horus/shared/client";
import { api, unwrap } from "#lib/api.ts";
import type { CanvasHost, RepoOption } from "#lib/canvas/host.ts";

type Repo = components["schemas"]["Repo"];
type WorkspaceRepo = components["schemas"]["WorkspaceRepo"];
type MountedRepoInfo = Awaited<ReturnType<CanvasHost["addRepo"]>>;

export type RepoHost = Required<Pick<CanvasHost, "loadRepos" | "addRepo" | "createRepo">>;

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

const describe = (repo: Repo): string => repo.description?.trim() || `${repo.private ? "private" : "public"} · ${repo.defaultBranch}`;

export function createRepoHost(options: RepoHostOptions): RepoHost {
	const { workspaceId, org, pollMs = 600, timeoutMs = 10 * 60_000 } = options;

	const mounted = async (): Promise<WorkspaceRepo[]> => (await unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws: workspaceId } } }))).repos;

	/** Resolves once the runner has the clone; rejects with the clone error. */
	async function whenReady(first: WorkspaceRepo): Promise<MountedRepoInfo> {
		const deadline = Date.now() + timeoutMs;
		let current: WorkspaceRepo | undefined = first;
		for (;;) {
			if (current?.status === "ready") return { repoId: current.repo.id, slug: current.repo.slug, title: current.repo.fullName, branch: current.repo.defaultBranch };
			if (current?.status === "error") throw new Error(current.error || "The repository could not be cloned.");
			if (!current) throw new Error("The repository was removed from the workspace while it was being cloned.");
			if (Date.now() > deadline) throw new Error("Cloning is taking longer than expected. It continues on the runner; try adding the repository again later.");
			await new Promise((resolve) => setTimeout(resolve, pollMs));
			current = (await mounted()).find((entry) => entry.repo.id === first.repo.id);
		}
	}

	async function addRepo(id: string): Promise<MountedRepoInfo> {
		return whenReady(await unwrap(api.POST("/v1/workspaces/{ws}/repos", { params: { path: { ws: workspaceId } }, body: { repoId: id } })));
	}

	return {
		async loadRepos(): Promise<RepoOption[]> {
			const { repos } = await unwrap(api.GET("/v1/orgs/{org}/repos", { params: { path: { org } } }));
			const taken = new Set(options.onCanvas?.() ?? []);
			return repos.filter((repo) => !taken.has(repo.id)).map((repo) => ({ id: repo.id, label: repo.fullName, description: describe(repo) }));
		},
		addRepo,
		async createRepo(name: string): Promise<MountedRepoInfo> {
			const repo = await unwrap(api.POST("/v1/orgs/{org}/repos/new", { params: { path: { org } }, body: { name, private: true } }));
			return addRepo(repo.id);
		},
	};
}
