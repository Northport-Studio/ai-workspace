/**
 * The repositories of a goal's Settings: those of the workspace, ticked when the goal builds in them, each with its base
 * branch. The branches of a repository are read when its picker opens.
 */
import type { components } from "@yard/shared/client";
import type { PickerItem } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { GoalDto } from "#lib/state/goals.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

type UpdateBody = components["schemas"]["UpdateGoalBody"];

export const KEPT_WORDS: Record<GoalDto["context"][number]["keptAs"], string> = { live: "Live", copy: "Copy", link: "Link", commit: "Fixed at a commit" };
export const reposNote = "Each project in this goal gets a worktree from these branches and opens its pull requests into them. Yard creates a branch that does not exist yet.";

export class GoalSettingsState {
	mounted = $state.raw<{ repoId: string; slug: string }[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	#branches = $state.raw<Record<string, string[]>>({});

	private session!: WorkspaceSession;
	private goal!: () => GoalDto;

	constructor(session: WorkspaceSession, goal: () => GoalDto) {
		this.session = session;
		this.goal = goal;
	}

	private get workspaceId(): string {
		return this.session.workspace!.id;
	}

	/** Changes the goal; a refusal is said. */
	async save(body: UpdateBody): Promise<void> {
		try {
			await this.session.goals!.update(this.goal().id, body);
		} catch (err) {
			this.session.toast(errorText(err), "error");
		}
	}

	follow(): void {
		$effect(() => void this.load());
	}

	async load(): Promise<void> {
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws: this.workspaceId } } }));
			this.mounted = found.repos.map(({ repo }) => ({ repoId: repo.id, slug: repo.slug }));
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** Its repositories first, then the workspace's others. */
	readonly rows = $derived.by(() => {
		const own = this.goal().repos;
		const others = this.mounted.filter((repo) => !own.some((row) => row.repoId === repo.repoId));
		return [...own.map((row) => ({ repoId: row.repoId, slug: row.slug, on: true, branch: row.branch })), ...others.map((repo) => ({ ...repo, on: false, branch: null as string | null }))];
	});

	async loadBranches(repoId: string): Promise<void> {
		if (this.#branches[repoId]) return;
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/branches", { params: { path: { ws: this.workspaceId, id: repoId } } }));
			this.#branches = { ...this.#branches, [repoId]: found.branches };
		} catch (err) {
			this.error = errorText(err);
		}
	}

	branchItems(repoId: string, current: string | null): PickerItem[] {
		const names = this.#branches[repoId] ?? [];
		return [...new Set([...(current ? [current] : []), ...names])].map((name) => ({ value: name, label: name, mono: true }));
	}

	#list() {
		return this.goal().repos.map((row) => ({ repoId: row.repoId, branch: row.branch }));
	}

	toggle(repoId: string, on: boolean): Promise<void> {
		return this.save({ repos: on ? [...this.#list(), { repoId, branch: null }] : this.#list().filter((row) => row.repoId !== repoId) });
	}

	pick(repoId: string, branch: string): Promise<void> {
		return this.save({ repos: this.#list().map((row) => (row.repoId === repoId ? { repoId, branch } : row)) });
	}
}
