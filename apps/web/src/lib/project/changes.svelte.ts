/**
 * The Changes tab: which worktree it is on (cards, in deploy order), that worktree's git (`WorktreeGit`), Changed or All
 * files, and the deploy order and follow-ups, which are the project's. Holds one `WorktreeGit` per worktree, so going
 * back to one keeps what was selected.
 */
import { untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import type { CommitPickerItem, ProofCheck, RepoCardItem, BranchRow } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { baseName } from "#lib/container/git-ladder.ts";
import { worktreeLine } from "#lib/container/project-page.ts";
import { WorktreeGit, type GitFileChange } from "#lib/code/git.svelte.ts";
import { projectTestRuns, type ContainerDto, type ContainerRepoDto, type ContainersState } from "#lib/state/containers.svelte.ts";
import { PushToMain } from "./push-to-main.svelte.ts";

export type FilesMode = "changed" | "all";

export interface ChangesDeps {
	containers: () => ContainersState;
	container: () => ContainerDto | null;
	toast: (text: string, tone?: "default" | "error") => void;
}

/** The worktrees in the order they deploy: the order set, else as attached. */
export function inDeployOrder<T extends { deployOrder: number | null }>(repos: T[]): T[] {
	return repos.map((repo, index) => ({ repo, index })).sort((a, b) => (a.repo.deployOrder ?? 1e6) - (b.repo.deployOrder ?? 1e6) || a.index - b.index).map(({ repo }) => repo);
}

/** A branch with what follows on it, oldest first, from the one given in either end of the chain. */
export function chainOf(repos: Pick<ContainerRepoDto, "linkId" | "followsId">[], linkId: string): string[] {
	const byId = new Map(repos.map((repo) => [repo.linkId, repo]));
	let head = byId.get(linkId);
	while (head?.followsId && byId.has(head.followsId)) head = byId.get(head.followsId);
	const chain: string[] = [];
	for (let at = head; at; at = repos.find((repo) => repo.followsId === at!.linkId)) chain.push(at.linkId);
	return chain;
}

export class ChangesSystem {
	/** The worktree picked; null: the first in the order. */
	picked = $state<string | null>(null);
	filesMode = $state<FilesMode>("changed");
	allFiles = $state.raw<{ path: string; status: "A" | "M" | "D" | "U" | "R"; additions: number; deletions: number; binary: boolean }[] | null>(null);
	allFilesError = $state<string | null>(null);
	busy = $state<"order" | "follow-up" | "auto-rebase" | null>(null);
	/** A commit asked to be reverted, waiting for its confirm. */
	reverting = $state<{ sha: string; short: string; message: string } | null>(null);
	/** Order while it is being saved. */
	#order = $state.raw<string[] | null>(null);
	#gits = new Map<string, WorktreeGit>();
	/** The direct checkouts on the workspace branch, and the person's Push to main. */
	readonly pushToMain: PushToMain;

	constructor(private readonly deps: ChangesDeps) {
		this.pushToMain = new PushToMain(deps);
	}

	get #container(): ContainerDto | null {
		return this.deps.container();
	}

	readonly worktrees = $derived.by(() => {
		const repos = (this.#container?.repos ?? []).filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved);
		const order = this.#order;
		return order ? order.flatMap((id) => repos.filter((repo) => repo.linkId === id)) : inDeployOrder(repos);
	});

	/** Cleaned up after merging or finishing: what is left to show is the branch and its pull request. */
	readonly removed = $derived((this.#container?.repos ?? []).filter((repo) => repo.mode === "worktree" && repo.worktreeRemoved));

	readonly current = $derived.by(() => this.worktrees.find((repo) => repo.linkId === this.picked) ?? this.worktrees[0] ?? null);

	readonly git = $derived.by((): WorktreeGit | null => {
		const repo = this.current;
		const container = this.#container;
		// Nothing is checked out until the work starts.
		if (!repo || !container || repo.checkedOut === false) return null;
		const key = `${container.id}:${repo.linkId}`;
		let git = this.#gits.get(key);
		if (!git) {
			git = untrack(() => new WorktreeGit({ workspaceId: container.workspaceId, container: { slug: container.slug, title: container.title }, repo, toast: this.deps.toast }));
			this.#gits.set(key, git);
		}
		return git;
	});

	// ── Reading the diff ──────────────────────────────────────────────
	/** The commits and the file list beside the diff: put away unless asked for. */
	listOpen = $state(false);
	/** Files marked Viewed, per worktree, while the page is there. */
	readonly #viewed = new SvelteSet<string>();
	#key = (path: string) => `${this.current?.linkId ?? ""}:${path}`;
	isViewed = (path: string) => this.#viewed.has(this.#key(path));
	readonly viewedCount = $derived((this.git?.files ?? []).filter((file) => this.isViewed(file.path)).length);
	/** Viewed folds the file; unticked, it stays as it is. */
	toggleViewed = (path: string) => {
		const key = this.#key(path);
		if (this.#viewed.delete(key)) return;
		this.#viewed.add(key);
		if (this.git?.open.has(path)) this.git.toggleFile(path);
	};
	foldAll = () => {
		const git = this.git;
		if (git) for (const path of [...git.open]) git.toggleFile(path);
	};
	/** The next file not viewed yet, after `after`, wrapping round; opened. Null when every one is viewed. */
	nextFile = (after: string | null): string | null => {
		const git = this.git;
		if (!git) return null;
		const files = git.files.map((file) => file.path);
		const from = after ? files.indexOf(after) + 1 : 0;
		const next = [...files.slice(from), ...files.slice(0, from)].find((path) => !this.isViewed(path)) ?? null;
		if (next && !git.open.has(next)) git.toggleFile(next);
		return next;
	};

	/** Reads git while the tab shows. */
	follow(): void {
		this.pushToMain.follow();
		$effect(() => {
			const git = this.git;
			if (git) return untrack(() => git.start());
		});
		// What the project says of the worktree moved (the agent wrote or committed): read it again.
		$effect(() => {
			const repo = this.current;
			if (!repo) return;
			void `${repo.dirty}/${repo.commits}/${repo.additions}/${repo.deletions}`;
			untrack(() => this.git?.refreshSoon());
		});
		$effect(() => {
			void this.current?.slug;
			if (this.filesMode === "all") untrack(() => void this.loadAllFiles());
		});
	}

	// ── The cards ───────────────────────────────────────────────────────

	readonly cards = $derived.by((): RepoCardItem[] =>
		this.worktrees.map((repo) => {
			const line = worktreeLine(repo);
			return { id: repo.linkId, name: repo.slug, additions: repo.additions, deletions: repo.deletions, status: line.state ? { label: line.state.label, tone: line.state.tone } : repo.pr ? { label: `#${repo.pr.number}`, tone: "info" as const } : undefined };
		}),
	);

	async reorder(ids: string[]): Promise<void> {
		const container = this.#container;
		if (!container) return;
		const slugs = ids.flatMap((id) => this.worktrees.filter((repo) => repo.linkId === id).map((repo) => repo.slug));
		this.#order = ids;
		this.busy = "order";
		try {
			await unwrap(api.PUT("/v1/containers/{id}/repos/order", { params: { path: { id: container.id } }, body: { repos: slugs } }));
			await this.deps.containers().refresh(container.id);
		} catch (err) {
			this.deps.toast(`The order could not be saved: ${(err as Error).message}`, "error");
		} finally {
			this.#order = null;
			this.busy = null;
		}
	}

	// ── Follow-ups ──────────────────────────────────────────────────────

	readonly canFollowUp = $derived(!!this.current && !!this.#container && this.#container.status !== "creating" && !this.#container.closedAt);

	async followUp(): Promise<void> {
		const container = this.#container;
		const repo = this.current;
		if (!container || !repo || this.busy) return;
		this.busy = "follow-up";
		try {
			const made = await unwrap(api.POST("/v1/containers/{id}/follow-ups", { params: { path: { id: container.id } }, body: { linkId: repo.linkId } }));
			await this.deps.containers().refresh(container.id);
			const next = made.repos.find((one) => one.followsId === repo.linkId);
			if (next) this.picked = next.linkId;
			this.deps.toast("Follow-up worktree ready");
		} catch (err) {
			this.deps.toast(`The follow-up worktree could not be made: ${(err as Error).message}`, "error");
		} finally {
			this.busy = null;
		}
	}

	readonly chain = $derived.by(() => {
		const repo = this.current;
		if (!repo) return [];
		return chainOf(this.worktrees, repo.linkId).flatMap((id) => this.worktrees.filter((one) => one.linkId === id));
	});

	readonly branches = $derived.by((): BranchRow[] => {
		const title = this.#container?.title ?? "";
		const chain = this.chain;
		if (chain.length < 2) return [];
		return chain.map((repo, index) => {
			const line = worktreeLine(repo);
			const behind = index > 0 ? chain[index - 1]!.branch : baseName(repo.base);
			return { id: repo.linkId, part: index + 1, branch: repo.branch, base: behind, title: `[${index + 1}/${chain.length}] ${title}`, status: line.state ? { label: line.state.label, tone: line.state.tone } : undefined };
		});
	});

	readonly autoRebase = $derived(this.chain.slice(1).every((repo) => repo.autoRebase));

	async setAutoRebase(on: boolean): Promise<void> {
		const container = this.#container;
		if (!container) return;
		this.busy = "auto-rebase";
		try {
			for (const repo of this.chain.slice(1)) await unwrap(api.PATCH("/v1/containers/{id}/follow-ups/{linkId}", { params: { path: { id: container.id, linkId: repo.linkId } }, body: { autoRebase: on } }));
			await this.deps.containers().refresh(container.id);
		} catch (err) {
			this.deps.toast(`That could not be changed: ${(err as Error).message}`, "error");
		} finally {
			this.busy = null;
		}
	}

	// ── The picker ──────────────────────────────────────────────────────

	readonly commits = $derived<CommitPickerItem[]>(this.git?.commitItems ?? []);

	/** The one commit selected: it can be reverted. A span or All changes cannot. */
	readonly selectedCommit = $derived.by(() => {
		const git = this.git;
		if (!git || git.selected === "all" || git.selected === "uncommitted" || git.selected.startsWith("range:")) return null;
		return git.commits.find((commit) => commit.sha === git.selected) ?? null;
	});

	async confirmRevert(): Promise<void> {
		const what = this.reverting;
		this.reverting = null;
		if (what) await this.git?.revert(what.sha);
	}

	// ── Changed or All files ────────────────────────────────────────────

	setFilesMode(mode: FilesMode): void {
		this.filesMode = mode;
	}

	async loadAllFiles(): Promise<void> {
		const container = this.#container;
		const repo = this.current;
		if (!container || !repo) return;
		this.allFilesError = null;
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: container.workspaceId }, query: { scope: "worktree", container: container.slug, repo: repo.slug } } }));
			const changed = new Map<string, GitFileChange>((this.git?.files ?? []).map((file) => [file.path, file]));
			this.allFiles = list.files.map((path) => {
				const file = changed.get(path);
				return { path, status: file?.status ?? "U", additions: file?.additions ?? 0, deletions: file?.deletions ?? 0, binary: file?.binary ?? false };
			});
		} catch (err) {
			this.allFilesError = (err as Error).message;
		}
	}

	// ── Proof first ─────────────────────────────────────────────────────

	readonly checks = $derived.by((): ProofCheck[] => {
		const container = this.#container;
		if (!container) return [];
		const rows: ProofCheck[] = projectTestRuns(container).map((run) => ({
			id: run.id,
			label: run.label || run.command,
			code: !run.label,
			state: run.state === "running" ? ("running" as const) : run.state === "passed" ? ("passed" as const) : ("failed" as const),
		}));
		const last = container.criteria.lastCheck;
		if (last) rows.unshift({ id: `check:${last.at}`, label: last.command, code: true, state: last.ok ? "passed" : "failed", note: last.ok ? "Passed" : `Failed, exit ${last.exitCode}` });
		return rows;
	});
}
