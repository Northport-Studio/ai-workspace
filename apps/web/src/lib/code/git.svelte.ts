/**
 * State of the git view: for each worktree of a container, its status,
 * commits since the base, the diff on screen, and the commit / push / pull
 * request actions.
 */
import type { components } from "@yard/shared/client";
import type { CommitListItem, DiffLine } from "@yard/shared/ui";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { baseName, gitStep, operationName, type GitStep } from "#lib/container/git-ladder.ts";
import { highlightDiff, parseDiff } from "./diff.ts";
import { eventTouches, relativeTime, type CodeRoot } from "./roots.ts";

type GitStatus = components["schemas"]["GitStatus"];
type GitCommit = components["schemas"]["GitCommit"];
export type GitFileChange = components["schemas"]["GitFileChange"];
type PullRequest = NonNullable<components["schemas"]["PullRequest"]>;
type ContainerRepo = components["schemas"]["ContainerRepo"];

export interface FileDiff {
	lines: DiffLine[];
	truncated: boolean;
	loading: boolean;
	error: string | null;
}

export type GitAction = "finish" | "commit" | "push" | "resolve" | "pr" | "merge" | "none";
type Mergeable = NonNullable<components["schemas"]["PullRequestState"]["mergeable"]>;

export interface WorktreeOptions {
	workspaceId: string;
	container: { slug: string; title: string };
	repo: ContainerRepo;
	toast?: (text: string, tone?: "default" | "error") => void;
}

/** Files whose diff is opened without being asked for. */
const AUTO_OPEN = 3;
const REFRESH_MS = 350;
/** How often GitHub is asked again while it has not said whether a pull request can be merged. */
const RECHECK_MS = 4000;

/** What the API says, in the words the person can act on. */
function failure(err: unknown, what: string): string {
	const e = err as { code?: string; status?: number; message?: string };
	if (e.code === "github_not_connected") return "Connect GitHub under Account to do this as yourself.";
	if (e.code === "runner_offline") return "The runner is offline.";
	// The browser lost the response (the connection dropped, or a proxy in front answered without letting it through).
	if (e.code === "network") return `${what} The connection to Yard dropped (it may have taken too long). Try again.`;
	// What git refuses on purpose says itself what is in the way.
	if (e.code === "upstream_diverged" || e.code === "git_operation_in_progress" || e.code === "uncommitted_changes" || e.code === "no_upstream" || e.code === "pr_conflicts" || e.code === "pr_checking") return e.message ?? what;
	if (e.status === 403) return "You have view access to this workspace.";
	return `${what} ${e.message ?? ""}`.trim();
}

export class WorktreeGit {
	status = $state.raw<GitStatus | null>(null);
	commits = $state.raw<GitCommit[]>([]);
	/** Everything since the base, uncommitted changes included: the card's `+/−`. */
	totals = $state.raw<{ additions: number; deletions: number } | null>(null);
	pr = $state.raw<PullRequest | null>(null);
	pushed = $state(false);
	/** Whether GitHub can merge the open pull request; null without one. */
	mergeable = $state<Mergeable | null>(null);
	/** What merging the base in would conflict on, once asked. */
	conflicts = $state.raw<{ files: string[]; loading: boolean } | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);

	/** What the diff shows: `uncommitted`, `all` (since the base) or a commit sha. */
	selected = $state("all");
	files = $state.raw<GitFileChange[]>([]);
	filesLoading = $state(false);
	readonly open = new SvelteSet<string>();
	readonly diffs = new SvelteMap<string, FileDiff>();

	message = $state("");
	busy = $state<GitAction | "discard" | "fetch" | "pull" | "update" | "abort" | null>(null);

	#picked = false;
	#filesRequest = 0;
	#timer: ReturnType<typeof setTimeout> | null = null;
	#recheck: ReturnType<typeof setTimeout> | null = null;

	constructor(private readonly options: WorktreeOptions) {
		this.pushed = options.repo.pushed;
		this.mergeable = options.repo.pr?.state === "open" ? options.repo.pr.mergeable : null;
	}

	#toast(text: string, tone: "default" | "error" = "default"): void {
		if (this.options.toast) this.options.toast(text, tone);
		else toasts.show(text, tone);
	}

	get root(): CodeRoot {
		return { scope: "worktree", container: this.options.container.slug, repo: this.options.repo.slug };
	}

	get #params() {
		return { path: { ws: this.options.workspaceId }, query: { scope: "worktree" as const, container: this.options.container.slug, repo: this.options.repo.slug } };
	}

	get base(): string {
		return this.options.repo.base;
	}

	start(): () => void {
		const off = hub.subscribe(`ws:${this.options.workspaceId}`, (event) => {
			if ((event.name !== "fs.changed" && event.name !== "git.changed") || !eventTouches(this.root, event.payload)) return;
			this.refreshSoon();
		});
		void this.load();
		return () => {
			off();
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = null;
			if (this.#recheck) clearTimeout(this.#recheck);
			this.#recheck = null;
		};
	}

	refreshSoon(): void {
		this.#timer ??= setTimeout(() => {
			this.#timer = null;
			void this.load();
		}, REFRESH_MS);
	}

	get dirty(): number {
		return this.status?.dirty ?? this.options.repo.dirty;
	}

	/** Commits that are not on the remote branch yet. */
	get unpushed(): number {
		return this.pushed ? (this.status?.ahead ?? 0) : this.commits.length;
	}

	/** The base as people say it: `main`. */
	get baseLabel(): string {
		return baseName(this.base);
	}

	/** Commits on the branch that its base does not have, and the other way round (as last fetched). */
	get aheadBase(): number {
		return this.status?.aheadBase ?? this.options.repo.aheadBase;
	}
	get behindBase(): number {
		return this.status?.behindBase ?? this.options.repo.behindBase;
	}
	/** Commits on the branch's own upstream that are not here. */
	get upstreamBehind(): number {
		return this.pushed ? (this.status?.behind ?? this.options.repo.upstreamBehind) : 0;
	}
	get operation(): GitStatus["operation"] {
		return this.status ? this.status.operation : this.options.repo.operation;
	}
	get conflicted(): string[] {
		return this.status ? this.status.conflicted : this.options.repo.conflicted;
	}

	/** Where this worktree is on the ladder (`git-ladder.ts`), from what was just read. */
	get step(): GitStep {
		const pr = this.pr ? { number: this.pr.number, url: this.pr.url, state: this.pr.state, mergeable: this.mergeable ?? ("unknown" as const) } : null;
		return gitStep({ commits: this.commits.length, dirty: this.dirty, pushed: this.pushed, unpushed: this.unpushed, operation: this.operation, worktreeRemoved: false, pr });
	}

	get action(): GitAction {
		switch (this.step) {
			case "operation":
				return "finish";
			case "commit":
				return "commit";
			case "push":
				return "push";
			case "conflict":
				return "resolve";
			case "open-pr":
				return "pr";
			case "merge":
				return "merge";
			default:
				return "none";
		}
	}

	get actionLabel(): string {
		switch (this.action) {
			case "finish":
				return `Finish or abort the ${operationName(this.operation)}…`;
			case "resolve":
				return "Resolve conflicts";
			case "commit":
				return "Commit";
			case "push":
				return this.busy === "push" ? "Pushing…" : "Push";
			case "pr":
				return this.busy === "pr" ? "Opening…" : "Open PR";
			case "merge":
				return this.busy === "merge" ? "Merging…" : "Merge";
			default:
				return this.step === "checking" ? "Checking…" : this.pr?.state === "merged" ? "Merged" : this.commits.length ? "Up to date" : "No changes";
		}
	}

	get commitItems(): CommitListItem[] {
		return this.commits.map((commit) => ({ sha: commit.sha, short: commit.short, message: commit.message, author: commit.author, when: relativeTime(commit.date) }));
	}

	get #target(): string {
		return this.selected === "all" ? `base:${this.base}` : this.selected;
	}

	/** Status, commits and totals; then the files of whatever is selected. */
	async load(): Promise<void> {
		const params = this.#params;
		const [status, commits, all, pr] = await Promise.allSettled([
			unwrap(api.GET("/v1/workspaces/{ws}/git/status", { params })),
			unwrap(api.GET("/v1/workspaces/{ws}/git/commits", { params: { path: params.path, query: { ...params.query, base: this.base } } })),
			unwrap(api.GET("/v1/workspaces/{ws}/git/diff-files", { params: { path: params.path, query: { ...params.query, target: `base:${this.base}` } } })),
			unwrap(api.GET("/v1/workspaces/{ws}/git/pr", { params })),
		]);
		if (status.status === "fulfilled") this.status = status.value;
		if (commits.status === "fulfilled") this.commits = commits.value.commits;
		if (all.status === "fulfilled") this.totals = { additions: all.value.files.reduce((sum, file) => sum + file.additions, 0), deletions: all.value.files.reduce((sum, file) => sum + file.deletions, 0) };
		if (pr.status === "fulfilled") {
			this.pr = pr.value.pr;
			this.pushed = pr.value.pushed;
			this.mergeable = pr.value.mergeable;
		}
		// GitHub works out whether a pull request merges in the background: asked again until it says.
		if (this.#recheck) clearTimeout(this.#recheck);
		this.#recheck = this.pr?.state === "open" && this.mergeable === "unknown" ? setTimeout(() => void this.load(), RECHECK_MS) : null;
		if (this.pr?.state === "open" && this.mergeable === "conflicting") {
			if (!this.conflicts) void this.loadConflicts();
		} else this.conflicts = null;
		this.error = status.status === "rejected" ? failure(status.reason, "Could not read this worktree.") : null;
		this.loaded = true;

		// The first look goes to what needs attention; later a selection that no longer exists falls back.
		if (!this.#picked) {
			this.#picked = true;
			this.selected = this.dirty > 0 ? "uncommitted" : "all";
		} else if ((this.selected === "uncommitted" && this.dirty === 0) || (this.selected !== "all" && this.selected !== "uncommitted" && !this.commits.some((commit) => commit.sha === this.selected))) {
			this.selected = "all";
			this.#reset();
		}
		await this.loadFiles(all.status === "fulfilled" && this.selected === "all" ? all.value.files : undefined);
	}

	select(value: string): void {
		if (value === this.selected) return;
		this.selected = value;
		this.#reset();
		void this.loadFiles();
	}

	/** Forgets the files and diffs of the previous selection. */
	#reset(): void {
		this.open.clear();
		this.diffs.clear();
		this.files = [];
	}

	async loadFiles(known?: GitFileChange[]): Promise<void> {
		const request = ++this.#filesRequest;
		const target = this.#target;
		this.filesLoading = this.files.length === 0;
		try {
			const files = known ?? (await unwrap(api.GET("/v1/workspaces/{ws}/git/diff-files", { params: { path: this.#params.path, query: { ...this.#params.query, target } } }))).files;
			if (request !== this.#filesRequest) return;
			const first = this.files.length === 0 && this.open.size === 0;
			this.files = files;
			const paths = new Set(files.map((file) => file.path));
			for (const path of [...this.open]) if (!paths.has(path)) this.open.delete(path);
			for (const path of [...this.diffs.keys()]) if (!paths.has(path)) this.diffs.delete(path);
			if (first) for (const file of files.slice(0, AUTO_OPEN)) this.open.add(file.path);
			// Diffs on screen are fetched again: this runs after every change on the runner.
			await Promise.all([...this.open].map((path) => this.#loadDiff(path, target)));
		} catch (err) {
			if (request === this.#filesRequest) this.error = failure(err, "Could not load the changes.");
		} finally {
			if (request === this.#filesRequest) this.filesLoading = false;
		}
	}

	toggleFile(path: string): void {
		if (this.open.delete(path)) return;
		this.open.add(path);
		if (!this.diffs.has(path)) void this.#loadDiff(path, this.#target);
	}

	async #loadDiff(path: string, target: string): Promise<void> {
		const before = this.diffs.get(path);
		if (!before) this.diffs.set(path, { lines: [], truncated: false, loading: true, error: null });
		try {
			const result = await unwrap(api.GET("/v1/workspaces/{ws}/git/diff", { params: { path: this.#params.path, query: { ...this.#params.query, target, path } } }));
			const lines = await highlightDiff(parseDiff(result.diff), path);
			if (target !== this.#target) return;
			this.diffs.set(path, { lines, truncated: result.truncated, loading: false, error: null });
		} catch (err) {
			if (target === this.#target) this.diffs.set(path, { lines: before?.lines ?? [], truncated: false, loading: false, error: failure(err, "Could not load this diff.") });
		}
	}

	// ── Actions ────────────────────────────────────────────────────────────

	async commit(): Promise<void> {
		const message = this.message.trim();
		if (!message || this.busy) return;
		this.busy = "commit";
		try {
			const { sha } = await unwrap(api.POST("/v1/workspaces/{ws}/git/commit", { params: this.#params, body: { message } }));
			this.message = "";
			this.#reset();
			await this.load();
			if (sha && this.commits.some((commit) => commit.sha === sha)) this.select(sha);
			this.#toast(sha ? "Committed" : "Nothing to commit");
		} catch (err) {
			this.#toast(failure(err, "Could not commit."), "error");
		} finally {
			this.busy = null;
		}
	}

	async discard(path: string): Promise<void> {
		if (this.busy) return;
		this.busy = "discard";
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/git/discard", { params: this.#params, body: { paths: [path] } }));
			await this.load();
		} catch (err) {
			this.#toast(failure(err, "Could not discard the change."), "error");
		} finally {
			this.busy = null;
		}
	}

	/** The files merging the base in would conflict on. Read from the worktree as it is: nothing is changed. */
	async loadConflicts(): Promise<void> {
		this.conflicts = { files: this.conflicts?.files ?? [], loading: true };
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/git/conflicts", { params: this.#params }));
			this.conflicts = { files: found.files, loading: false };
		} catch {
			this.conflicts = { files: [], loading: false };
		}
	}

	/** Asks GitHub what is new. The counts against the base are current afterwards; nothing in the tree moves. */
	async fetch(quiet = false): Promise<boolean> {
		if (this.busy) return false;
		this.busy = "fetch";
		try {
			const before = this.behindBase;
			this.status = await unwrap(api.POST("/v1/workspaces/{ws}/git/fetch", { params: this.#params }));
			if (!quiet) this.#toast(this.behindBase > before ? `${this.baseLabel} has ${this.behindBase} new commit(s)` : `Fetched · ${this.behindBase ? `${this.behindBase} behind ${this.baseLabel}` : `up to date with ${this.baseLabel}`}`);
			this.conflicts = null;
			await this.load();
			return true;
		} catch (err) {
			this.#toast(failure(err, "Could not fetch."), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	/** Brings the commits of the branch on GitHub here. Only ever a fast-forward: a diverged branch is left as it is, and says so. */
	async pull(): Promise<void> {
		if (this.busy) return;
		this.busy = "pull";
		try {
			const result = await unwrap(api.POST("/v1/workspaces/{ws}/git/pull", { params: this.#params }));
			this.#toast(result.updated ? "Pulled" : "Already up to date");
			await this.load();
		} catch (err) {
			this.#toast(failure(err, "Could not pull."), "error");
			await this.load();
		} finally {
			this.busy = null;
		}
	}

	/** Merges the base into the branch. On a conflict nothing changes, and the files that conflict are listed. */
	async update(): Promise<void> {
		if (this.busy) return;
		this.busy = "update";
		try {
			const result = await unwrap(api.POST("/v1/workspaces/{ws}/git/update", { params: this.#params }));
			if (result.result === "conflict") {
				this.conflicts = { files: result.files, loading: false };
				this.#toast(`${this.baseLabel} conflicts with this branch in ${result.files.length} file(s). Nothing was changed.`, "error");
			} else this.#toast(result.result === "merged" ? `Merged ${this.baseLabel} into the branch` : `Already up to date with ${this.baseLabel}`);
			this.#reset();
			await this.load();
		} catch (err) {
			this.#toast(failure(err, `Could not update from ${this.baseLabel}.`), "error");
		} finally {
			this.busy = null;
		}
	}

	/** Aborts the merge or rebase that is half done: the tree goes back to where it was. */
	async abort(): Promise<boolean> {
		if (this.busy) return false;
		this.busy = "abort";
		try {
			const { aborted } = await unwrap(api.POST("/v1/workspaces/{ws}/git/abort", { params: this.#params }));
			this.#toast(`Aborted the ${operationName(aborted)}`);
			this.#reset();
			await this.load();
			return true;
		} catch (err) {
			this.#toast(failure(err, "Could not abort."), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	async push(): Promise<void> {
		if (this.busy) return;
		this.busy = "push";
		try {
			const { branch } = await unwrap(api.POST("/v1/workspaces/{ws}/git/push", { params: this.#params }));
			this.#toast(`Pushed ${branch}`);
			await this.load();
		} catch (err) {
			this.#toast(failure(err, "Could not push."), "error");
		} finally {
			this.busy = null;
		}
	}

	async openPr(): Promise<void> {
		if (this.busy) return;
		this.busy = "pr";
		try {
			const pr = await unwrap(api.POST("/v1/workspaces/{ws}/git/pr", { params: this.#params, body: { title: this.options.container.title, body: "" } }));
			this.pr = pr;
			this.#toast(pr ? `Opened pull request #${pr.number}` : "Opened the pull request");
		} catch (err) {
			this.#toast(failure(err, "Could not open the pull request."), "error");
		} finally {
			this.busy = null;
		}
	}

	async merge(): Promise<void> {
		if (this.busy) return;
		this.busy = "merge";
		try {
			const merged = await unwrap(api.POST("/v1/workspaces/{ws}/git/pr/merge", { params: this.#params, body: { method: "squash" } }));
			this.pr = merged;
			this.#toast(merged ? `Merged pull request #${merged.number}` : "Merged the pull request");
		} catch (err) {
			this.#toast(failure(err, "Could not merge the pull request."), "error");
			await this.load();
		} finally {
			this.busy = null;
		}
	}
}
