/**
 * State of the git view: for each worktree of a container, its status,
 * commits since the base, the diff on screen, and the commit / push / pull
 * request actions.
 */
import type { components } from "@horus/shared/client";
import type { CommitListItem, DiffLine } from "@horus/shared/ui";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { highlightDiff, parseDiff } from "./diff.ts";
import { eventTouches, relativeTime, type CodeRoot } from "./roots.ts";

type GitStatus = components["schemas"]["GitStatus"];
type GitCommit = components["schemas"]["GitCommit"];
export type GitFileChange = components["schemas"]["GitFileChange"];
type PullRequest = NonNullable<components["schemas"]["PullRequest"]>;
type ContainerRepo = import("./sources.svelte.ts").ContainerRepo;

export interface FileDiff {
	lines: DiffLine[];
	truncated: boolean;
	loading: boolean;
	error: string | null;
}

export type GitAction = "commit" | "push" | "pr" | "merge" | "none";

export interface WorktreeOptions {
	workspaceId: string;
	container: { slug: string; title: string };
	repo: ContainerRepo;
	toast?: (text: string, tone?: "default" | "error") => void;
}

/** Files whose diff is opened without being asked for. */
const AUTO_OPEN = 3;
const REFRESH_MS = 350;

/** What the API says, in the words the person can act on. */
function failure(err: unknown, what: string): string {
	const e = err as { code?: string; status?: number; message?: string };
	if (e.code === "github_not_connected") return "Connect GitHub under Account to do this as yourself.";
	if (e.code === "runner_offline") return "The runner is offline.";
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
	loaded = $state(false);
	error = $state<string | null>(null);

	/** What the diff shows: `uncommitted`, `all` (since the base) or a commit sha. */
	selected = $state("all");
	files = $state.raw<GitFileChange[]>([]);
	filesLoading = $state(false);
	readonly open = new SvelteSet<string>();
	readonly diffs = new SvelteMap<string, FileDiff>();

	message = $state("");
	busy = $state<GitAction | "discard" | null>(null);

	#picked = false;
	#filesRequest = 0;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(private readonly options: WorktreeOptions) {
		this.pushed = options.repo.pushed;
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

	get action(): GitAction {
		if (this.dirty > 0) return "commit";
		if (this.unpushed > 0) return "push";
		if (this.pr?.state === "open") return "merge";
		if (this.pushed && !this.pr && this.commits.length > 0) return "pr";
		return "none";
	}

	get actionLabel(): string {
		switch (this.action) {
			case "commit":
				return "Commit";
			case "push":
				return this.busy === "push" ? "Pushing…" : "Push";
			case "pr":
				return this.busy === "pr" ? "Opening…" : "Open PR";
			case "merge":
				return this.busy === "merge" ? "Merging…" : "Merge";
			default:
				return this.pr?.state === "merged" ? "Merged" : this.commits.length ? "Up to date" : "No changes";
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
		}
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
		} finally {
			this.busy = null;
		}
	}
}
