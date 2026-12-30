/**
 * What a workspace has to read and edit code in: the repositories mounted in
 * it and its containers with their worktrees. One shared copy per workspace,
 * kept fresh from realtime events while anything on screen uses it.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";

export type MountedRepo = components["schemas"]["WorkspaceRepo"];
export type ContainerDto = components["schemas"]["Container"];

const REFRESH_MS = 250;

export class WorkspaceSources {
	repos = $state.raw<MountedRepo[]>([]);
	containers = $state.raw<ContainerDto[]>([]);
	/** Both lists have been loaded at least once. */
	loaded = $state(false);
	error = $state<string | null>(null);

	#users = 0;
	#off: (() => void) | null = null;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(readonly workspaceId: string) {}

	/** Starts following the workspace; call the returned function when done (it is what an `$effect` returns). */
	use(): () => void {
		if (this.#users++ === 0) {
			this.#off = hub.subscribe(`ws:${this.workspaceId}`, (event) => {
				if (event.name === "repo.progress") return this.progress(event.payload as { repo: string; phase: NonNullable<MountedRepo["progress"]>["phase"]; percent: number });
				if (event.name === "git.changed" || (event.name === "container.status" && !(event.payload as { tick?: boolean } | null)?.tick) || event.name === "runner.status") this.refresh();
			});
			void this.load();
		}
		let released = false;
		return () => {
			if (released) return;
			released = true;
			if (--this.#users > 0) return;
			this.#off?.();
			this.#off = null;
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = null;
		};
	}

	/** A clone said how far it is: its row shows it, with no request. */
	progress(p: { repo: string; phase: NonNullable<MountedRepo["progress"]>["phase"]; percent: number }): void {
		this.repos = this.repos.map((mounted) => (mounted.repo.slug === p.repo ? { ...mounted, progress: { phase: p.phase, percent: p.percent } } : mounted));
	}

	/** A project the API just answered (a worktree renamed or removed): in the list at once, before the next read. */
	putContainer(next: ContainerDto): void {
		this.containers = this.containers.map((c) => (c.id === next.id ? next : c));
	}

	/** Loads again shortly; several events in a row make one request. */
	refresh(): void {
		this.#timer ??= setTimeout(() => {
			this.#timer = null;
			void this.load();
		}, REFRESH_MS);
	}

	async load(): Promise<void> {
		const params = { path: { ws: this.workspaceId } };
		const [repos, containers] = await Promise.allSettled([unwrap(api.GET("/v1/workspaces/{ws}/repos", { params })), unwrap(api.GET("/v1/workspaces/{ws}/containers", { params }))]);
		if (repos.status === "fulfilled") this.repos = repos.value.repos;
		if (containers.status === "fulfilled") this.containers = containers.value.containers;
		const failed = repos.status === "rejected" ? repos.reason : containers.status === "rejected" ? containers.reason : null;
		this.error = failed ? (failed as Error).message || "Could not load the workspace's repositories." : null;
		this.loaded = true;
	}

	/** The mounted repository with this id, once known. */
	repo(repoId: string): MountedRepo | null {
		return this.repos.find((mounted) => mounted.repo.id === repoId) ?? null;
	}

	/** How many containers have a worktree of this repository. */
	worktreesOf(repoId: string): number {
		return this.containers.filter((container) => container.repos.some((repo) => repo.repoId === repoId && repo.mode === "worktree" && !repo.worktreeRemoved)).length;
	}
}

const sources = new Map<string, WorkspaceSources>();

/** The shared sources of a workspace. Call `.use()` from an `$effect` to keep them loaded. */
export function sourcesOf(workspaceId: string): WorkspaceSources {
	let found = sources.get(workspaceId);
	if (!found) {
		found = new WorkspaceSources(workspaceId);
		sources.set(workspaceId, found);
	}
	return found;
}
