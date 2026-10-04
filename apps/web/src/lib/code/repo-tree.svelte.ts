/**
 * The top level of a repository's file tree, shared by every repo block that
 * shows it: one request per repository, and a fresh one when it changes
 * (`git.changed`).
 */
import { SvelteMap } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { treeRows } from "./roots.ts";

export interface RepoTop {
	status: "loading" | "ready" | "error";
	/** Folders first, then files, by name. */
	rows: { path: string; name: string; dir: boolean }[];
	error: string | null;
}

const LOADING: RepoTop = { status: "loading", rows: [], error: null };

class RepoTrees {
	readonly #tops = new SvelteMap<string, RepoTop>();
	readonly #inFlight = new Set<string>();
	readonly #watched = new Set<string>();

	/** The top level as it is known now. Read it in a `$derived`: it fills in when the request lands. */
	get(workspaceId: string, repo: string): RepoTop {
		const hit = this.#tops.get(`${workspaceId}\n${repo}`);
		if (hit) return hit;
		// Not in the map yet: start loading outside the current derivation.
		queueMicrotask(() => void this.#load(workspaceId, repo));
		return LOADING;
	}

	/** Reads a repository's top level again (another branch was checked out); what is on screen stays until it lands. */
	refresh(workspaceId: string, repo: string): void {
		if (this.#tops.has(`${workspaceId}\n${repo}`)) void this.#load(workspaceId, repo, true);
	}

	async #load(workspaceId: string, repo: string, refresh = false): Promise<void> {
		const key = `${workspaceId}\n${repo}`;
		if (this.#inFlight.has(key) || (!refresh && this.#tops.has(key))) return;
		this.#inFlight.add(key);
		this.#watch(workspaceId);
		if (!this.#tops.has(key)) this.#tops.set(key, LOADING);
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: workspaceId }, query: { scope: "repo", repo } } }));
			// Every folder keeps a row of its own: this is the top level, not a collapsed path.
			const { rows } = treeRows(list.files, () => false, "", () => true);
			this.#tops.set(key, { status: "ready", rows: rows.map((row) => ({ path: row.path, name: row.name, dir: row.dir })), error: null });
		} catch (err) {
			// A refresh that fails keeps what was on screen.
			if (!refresh || this.#tops.get(key)?.status !== "ready") this.#tops.set(key, { status: "error", rows: [], error: (err as Error)?.message || "Could not list the repository's files." });
		} finally {
			this.#inFlight.delete(key);
		}
	}

	#watch(workspaceId: string): void {
		if (this.#watched.has(workspaceId)) return;
		this.#watched.add(workspaceId);
		const reload = (repo: string | null) => {
			for (const key of [...this.#tops.keys()]) {
				const [ws, slug] = key.split("\n");
				if (ws === workspaceId && (!repo || slug === repo)) void this.#load(ws, slug!, true);
			}
		};
		hub.subscribe(
			`ws:${workspaceId}`,
			(event) => {
				if (event.name !== "git.changed") return;
				const payload = (event.payload ?? {}) as { container?: string | null; repo?: string | null };
				// Reference clones change on fetch; a container's worktree is not what a repo block shows.
				if (!payload.container) reload(payload.repo ?? null);
			},
			// Back after the socket dropped: what changed meanwhile was never announced to this tab.
			{ onReady: () => reload(null) },
		);
	}
}

export const repoTrees = new RepoTrees();
