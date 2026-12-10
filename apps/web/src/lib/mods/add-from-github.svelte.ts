/**
 * Add mods from GitHub (plan 04), the system behind the Add a mod page (`add/add-mod.svelte.ts` extends it): the search for repos with the `yard-mod`
 * topic (the org's own first), the repo opened with its mods, the ones ticked, and the install for the workspace, for
 * me or for the org. Made each time the dialog opens, so it starts empty.
 */
import type { ModRepoDto, ModRepoSearch } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** `project` needs the project (`projectId`): the Add a mod page opened from one. */
export type InstallFor = "workspace" | "me" | "org" | "project";

/** `owner/repo`, typed whole: opened, not searched. */
export const isRepo = (q: string) => /^[\w.-]+\/[\w.-]+$/.test(q.trim());

export class AddFromGitHubState {
	query = $state("");
	found = $state.raw<ModRepoSearch["repos"]>([]);
	repo = $state.raw<ModRepoDto | null>(null);
	picked = $state<string[]>([]);
	forWhom = $state<InstallFor>("workspace");
	/** A tag, branch or commit to open the repo at; empty for its default branch. */
	ref = $state("");
	/** Needs the person unticked (`network: x`, …): left out of the installed manifest. */
	without = $state<string[]>([]);
	busy = $state<string | null>(null);
	readonly workspaceId: string;
	readonly projectId: string | null;
	#timer: ReturnType<typeof setTimeout> | undefined;

	constructor(workspaceId: string, projectId: string | null = null) {
		this.workspaceId = workspaceId;
		this.projectId = projectId;
	}

	get #path() {
		return { ws: this.workspaceId };
	}

	/** The first search, with nothing typed; the returned function stops a search still waiting to run. */
	open(): () => void {
		void this.search("");
		return () => clearTimeout(this.#timer);
	}

	async search(q: string): Promise<void> {
		this.busy = "search";
		try {
			this.found = (await unwrap(api.GET("/v1/workspaces/{ws}/mod-repos/search", { params: { path: this.#path, query: { q } } }))).repos;
		} catch (err) {
			this.found = [];
			// GitHub's own words ("Not Found") say nothing about what failed, so name it first.
			const said = (err as Error).message;
			toasts.show(said && said !== "Not Found" ? `GitHub could not be searched: ${said}` : "GitHub could not be searched. Check that GitHub is connected for this org, or paste a repo address.", "error");
		} finally {
			this.busy = null;
		}
	}

	async inspect(name: string): Promise<void> {
		this.busy = `inspect:${name}`;
		try {
			const ref = this.ref.trim();
			const repo = await unwrap(api.POST("/v1/workspaces/{ws}/mod-repos/inspect", { params: { path: this.#path }, body: { repo: name, ...(ref ? { ref } : {}) } }));
			this.repo = repo;
			this.without = [];
			this.picked = repo.mods.filter((m) => !m.installed && !m.problems.length && !m.missing.length).map((m) => m.path);
		} catch (err) {
			toasts.show((err as Error).message || "That repo could not be read.", "error");
		} finally {
			this.busy = null;
		}
	}

	/** True when the mods are installed (the dialog then closes). */
	async install(): Promise<boolean> {
		const repo = this.repo;
		if (!repo) return false;
		this.busy = "install";
		try {
			const project = this.forWhom === "project" && this.projectId ? { project: this.projectId } : {};
			const out = await unwrap(api.POST("/v1/workspaces/{ws}/mod-repos/install", { params: { path: this.#path }, body: { repo: repo.repo, ref: repo.ref, mods: this.picked, for: this.forWhom, ...project, without: this.without } }));
			toasts.show(`Installed ${out.installed.join(", ")}${out.lock.written ? ". .yard/mods.lock is written" : ""}.`);
			return true;
		} catch (err) {
			toasts.show((err as Error).message || "Installing did not work.", "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	/** What is typed: a search a moment after, unless it names a repo. */
	type(v: string): void {
		this.query = v;
		clearTimeout(this.#timer);
		if (!isRepo(v)) this.#timer = setTimeout(() => void this.search(v.trim()), 300);
	}

	toggle(path: string, on: boolean): void {
		this.picked = on ? [...this.picked, path] : this.picked.filter((x) => x !== path);
	}

	back(): void {
		this.repo = null;
	}
}
