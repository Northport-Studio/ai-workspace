/**
 * Push to main, in the Changes tab: a project's direct checkout on the workspace branch is never pushed by Yard
 * itself. Its commits not on origin yet are listed, and a person pushes them. When the workspace asks before merging
 * to main the API answers `ask_before` and this asks in a dialog first; a push the remote refuses (branch protection)
 * comes back as `push_refused` and is said so, with what to do instead.
 */
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import type { ContainerDto, ContainerRepoDto, ContainersState } from "#lib/state/containers.svelte.ts";

export interface UnpushedCommit {
	sha: string;
	short: string;
	message: string;
	author: string;
	date: string;
}

export interface PushToMainDeps {
	containers: () => ContainersState;
	container: () => ContainerDto | null;
	toast: (text: string, tone?: "default" | "error") => void;
}

/** A direct checkout on the workspace branch itself (not a `ctr/<slug>` branch made in it). */
export const onWorkspaceBranch = (repo: Pick<ContainerRepoDto, "mode" | "directBranch">): boolean => repo.mode === "direct" && repo.directBranch !== "new";

export class PushToMain {
	/** Commits not on origin yet, per checkout slug; absent while loading. */
	commits = $state.raw<Record<string, UnpushedCommit[]>>({});
	errors = $state.raw<Record<string, string>>({});
	/** The checkout whose push runs. */
	pushing = $state<string | null>(null);
	/** The workspace asks before merging to main: the push waits for this dialog's yes. */
	asking = $state.raw<{ slug: string; branch: string; message: string } | null>(null);
	/** The checkout whose move to a worktree (`switch-to-worktree`) runs. */
	moving = $state<string | null>(null);
	/** The remote refused the push, per checkout slug: what it said. */
	refused = $state.raw<Record<string, string>>({});

	readonly #deps: PushToMainDeps;
	readonly repos: ContainerRepoDto[];

	constructor(deps: PushToMainDeps) {
		this.#deps = deps;
		this.repos = $derived((deps.container()?.repos ?? []).filter((repo) => onWorkspaceBranch(repo) && repo.checkedOut !== false && !repo.worktreeRemoved));
	}


	/** Reads each checkout's unpushed commits again whenever what the project knows of it moves. */
	follow(): void {
		$effect(() => {
			for (const repo of this.repos) {
				void `${repo.commits}/${repo.unpushed}/${repo.aheadBase}/${repo.pushed}`;
				void this.load(repo);
			}
		});
	}

	async load(repo: ContainerRepoDto): Promise<void> {
		const container = this.#deps.container();
		if (!container) return;
		try {
			const { commits } = await unwrap(api.GET("/v1/workspaces/{ws}/git/commits", { params: { path: { ws: container.workspaceId }, query: { scope: "worktree", container: container.slug, repo: repo.slug, base: repo.base } } }));
			this.commits = { ...this.commits, [repo.slug]: commits.map(({ sha, short, message, author, date }) => ({ sha, short, message: message.split("\n")[0] ?? "", author, date })) };
			this.errors = without(this.errors, repo.slug);
		} catch (err) {
			this.errors = { ...this.errors, [repo.slug]: (err as Error).message };
		}
	}

	/** Push to main; `confirm` is the person's yes to the Ask before dialog. */
	async push(repo: Pick<ContainerRepoDto, "slug" | "branch">, confirm = false): Promise<void> {
		const container = this.#deps.container();
		if (!container || this.pushing) return;
		this.asking = null;
		this.pushing = repo.slug;
		this.refused = without(this.refused, repo.slug);
		try {
			await unwrap(api.POST("/v1/containers/{id}/repos/{repo}/push-direct", { params: { path: { id: container.id, repo: repo.slug } }, body: { confirm } }));
			await this.#deps.containers().refresh(container.id);
			this.#deps.toast(`Pushed to ${repo.branch}`);
		} catch (err) {
			if (err instanceof ApiRequestError && err.code === "ask_before") this.asking = { slug: repo.slug, branch: repo.branch, message: err.message };
			else if (err instanceof ApiRequestError && err.code === "push_refused") this.refused = { ...this.refused, [repo.slug]: typeof err.body?.detail === "string" ? err.body.detail : err.message };
			else this.#deps.toast(`Nothing was pushed: ${(err as Error).message}`, "error");
		} finally {
			this.pushing = null;
		}
	}

	/**
	 * Move to a branch: the checkout's commits go to the project's own branch in a new worktree, and the repository's
	 * checkout goes back to the workspace branch. Refused (`checkout_dirty`) while it has uncommitted changes.
	 */
	async move(repo: Pick<ContainerRepoDto, "slug">): Promise<void> {
		const container = this.#deps.container();
		if (!container || this.moving || this.pushing) return;
		this.moving = repo.slug;
		try {
			await unwrap(api.POST("/v1/containers/{id}/repos/{repo}/switch-to-worktree", { params: { path: { id: container.id, repo: repo.slug } } }));
			this.refused = without(this.refused, repo.slug);
			await this.#deps.containers().refresh(container.id);
			this.#deps.toast("Moved to the project's branch: push it and open a pull request");
		} catch (err) {
			this.#deps.toast(`Nothing was moved: ${(err as Error).message}`, "error");
		} finally {
			this.moving = null;
		}
	}

	confirm = (): void => {
		const asked = this.asking;
		if (asked) void this.push({ slug: asked.slug, branch: asked.branch }, true);
	};

	cancel = (): void => {
		this.asking = null;
	};
}

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
	const { [key]: _gone, ...rest } = record;
	return rest;
}
