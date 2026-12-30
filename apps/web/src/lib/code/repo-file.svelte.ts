/**
 * A repository's file at a branch or in a project's worktree, for the file tab: what it says there, the places it can
 * be read at, and the lines selected. Branches come through `git.show`; a worktree is read as it is, uncommitted work too.
 */
import type { PickerItem } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { LineRange } from "./CodeEditor.svelte";

/** A place to read at: `branch:<name>`, or `worktree:<project slug>`. */
export type FileAt = string;

export class RepoFileState {
	#session: WorkspaceSession;
	#request = 0;

	slug = $state("");
	path = $state("");
	at = $state<FileAt>("");
	status = $state<"loading" | "ready" | "missing" | "too-large" | "error">("loading");
	error = $state<string | null>(null);
	text = $state("");
	branches = $state.raw<string[]>([]);
	lines = $state.raw<LineRange | null>(null);

	constructor(session: WorkspaceSession) {
		this.#session = session;
	}

	/** The projects with a worktree of this repository. */
	readonly worktrees = $derived.by(() => this.#session.containers.filter((c) => c.repos.some((repo) => repo.slug === this.slug && repo.mode === "worktree" && !repo.worktreeRemoved)));

	readonly places = $derived.by<PickerItem[]>(() => [
		...this.branches.map((name) => ({ value: `branch:${name}`, label: name, icon: "git-branch" as const, group: "Branches", mono: true })),
		...this.worktrees.map((c) => ({ value: `worktree:${c.slug}`, label: c.title || c.slug, hint: c.repos.find((repo) => repo.slug === this.slug)?.branch ?? undefined, icon: "layers" as const, group: "Worktrees" })),
	]);

	readonly branchName = $derived(this.at.startsWith("branch:") ? this.at.slice(7) : (this.worktrees.find((c) => `worktree:${c.slug}` === this.at)?.repos.find((repo) => repo.slug === this.slug)?.branch ?? ""));
	readonly placeLabel = $derived(this.at.startsWith("worktree:") ? (this.worktrees.find((c) => `worktree:${c.slug}` === this.at)?.title ?? this.at.slice(9)) : this.branchName);
	readonly name = $derived(this.path.split("/").pop() ?? this.path);

	/** The branches this repository has: the picker's list. */
	async readBranches(repoId: string): Promise<void> {
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/branches", { params: { path: { ws: this.#session.workspace!.id, id: repoId } } }));
			this.branches = found.branches;
		} catch {
			// The place on screen stays; the list is a help.
		}
	}

	/** Reads the file at a place. A later read wins over one still under way. */
	async read(slug: string, path: string, at: FileAt): Promise<void> {
		this.slug = slug;
		this.path = path;
		this.at = at;
		this.lines = null;
		const request = ++this.#request;
		const ws = this.#session.workspace!.id;
		this.status = "loading";
		this.error = null;
		try {
			if (at.startsWith("worktree:")) {
				const file = await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws }, query: { scope: "worktree", container: at.slice(9), repo: slug, path } } }));
				if (request !== this.#request) return;
				this.text = file.content;
				this.status = file.binary || file.truncated ? "too-large" : "ready";
			} else {
				const file = await unwrap(api.GET("/v1/workspaces/{ws}/git/show", { params: { path: { ws }, query: { scope: "repo", repo: slug, ref: at.slice(7), path } } }));
				if (request !== this.#request) return;
				this.text = file.text ?? "";
				this.status = !file.exists ? "missing" : file.text === null || file.truncated ? "too-large" : "ready";
			}
		} catch (err) {
			if (request !== this.#request) return;
			this.status = "error";
			this.error = err instanceof Error ? err.message : "The file could not be read";
		}
	}
}
