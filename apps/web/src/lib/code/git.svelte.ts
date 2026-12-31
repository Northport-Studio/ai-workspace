/**
 * State of the git view: for each worktree of a container, its status,
 * commits since the base, the diff on screen, and the commit / push / pull
 * request actions.
 */
import { plural } from "@yard/shared";
import type { components } from "@yard/shared/client";
import type { CommitPickerItem, DiffLine } from "@yard/shared/ui";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { baseName, gitStep, operationName, type GitStep } from "#lib/container/git-ladder.ts";
import { countChanges, highlightDiff, hunkTexts, parseDiff, splitDiff, startsClosed } from "./diff.ts";
import { ManualMerge } from "./manual-merge.svelte.ts";
import { eventTouches, relativeTime, type CodeRoot } from "./roots.ts";

type GitStatus = components["schemas"]["GitStatus"];
type GitCommit = components["schemas"]["GitCommit"];
export type GitFileChange = components["schemas"]["GitFileChange"];
type PullRequest = NonNullable<components["schemas"]["PullRequest"]>;
type ContainerRepo = components["schemas"]["ContainerRepo"];
type GitDiff = components["schemas"]["GitDiff"];

export interface FileDiff {
	lines: DiffLine[];
	/** The diff text the lines came from: its hunks are what "Revert this change" sends. */
	raw?: string;
	truncated: boolean;
	loading: boolean;
	error: string | null;
}

export type GitAction = "finish" | "commit" | "push" | "resolve" | "pr" | "merge" | "none";
type Mergeable = NonNullable<components["schemas"]["PullRequestState"]["mergeable"]>;

/** A branch or pull request to make an item from (`gitItemRequest`). */
export interface GitItemSource {
	repoId: string;
	/** `owner/name`. */
	repo: string;
	branch: string;
	base: string;
	pull: { number: number; title: string; url: string } | null;
	/** The first lines of its commits, newest first. */
	commits: string[];
}

export interface WorktreeOptions {
	workspaceId: string;
	container: { slug: string; title: string };
	repo: ContainerRepo;
	toast?: (text: string, tone?: "default" | "error") => void;
}

/** Files whose diff is opened without being asked for (lockfiles and large diffs are not). */
const AUTO_OPEN = 3;
const REFRESH_MS = 350;
/** How often GitHub is asked again while it has not said whether a pull request can be merged. */
const RECHECK_MS = 4000;
/** Rows of one file's diff drawn until the person asks for the rest: bounds the page for a huge file. */
export const ROW_BUDGET = 400;
/** Diffs fetched at once when several files need theirs, so a refresh does not start a git process per file at once. */
const PARALLEL = 4;

/** `fn` over `items`, at most `PARALLEL` at a time. */
async function inParallel<T>(items: T[], fn: (item: T) => Promise<void>): Promise<void> {
	let next = 0;
	const work = async () => {
		while (next < items.length) await fn(items[next++]!);
	};
	await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, work));
}

/** What the API says, in the words the person can act on. */
function failure(err: unknown, what: string): string {
	const e = err as { code?: string; status?: number; message?: string };
	if (e.code === "github_not_connected") return "Connect GitHub under Account to do this as yourself.";
	if (e.code === "runner_offline") return "The computer is offline.";
	// The browser lost the response (the connection dropped, or a proxy in front answered without letting it through).
	if (e.code === "network") return `${what} The connection to Yard dropped (it may have taken too long). Try again.`;
	// What git refuses on purpose says itself what is in the way.
	if (e.code === "upstream_diverged" || e.code === "git_operation_in_progress" || e.code === "uncommitted_changes" || e.code === "no_upstream" || e.code === "pr_conflicts" || e.code === "pr_checking" || e.code === "hunk_stale" || e.code === "runner_outdated" || e.code === "unresolved_conflicts") return e.message ?? what;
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

	/**
	 * What the diff shows: `uncommitted`, `all` (since the base), a commit sha, or `range:<oldest>..<newest>`, the
	 * commits from one to the other together.
	 */
	selected = $state("all");
	/** The commit a Shift-click spans from: the one clicked last without Shift. */
	#anchor: string | null = null;
	files = $state.raw<GitFileChange[]>([]);
	filesLoading = $state(false);
	readonly open = new SvelteSet<string>();
	readonly diffs = new SvelteMap<string, FileDiff>();
	/** Files whose diff is drawn in full, past `ROW_BUDGET`. */
	readonly full = new SvelteSet<string>();

	message = $state("");
	busy = $state<GitAction | "discard" | "revert" | "revert-hunk" | "fetch" | "pull" | "update" | "abort" | "manual" | null>(null);
	/** The conflicts of a merge half done, resolved by hand. */
	readonly manual: ManualMerge;
	/** The hunk "Revert this change" is taking out, as `<path>:<n>`. */
	revertingHunk = $state<string | null>(null);

	#picked = false;
	/** The person chose what the diff shows: the first look no longer moves it. */
	#chosen = false;
	#filesRequest = 0;
	#timer: ReturnType<typeof setTimeout> | null = null;
	#recheck: ReturnType<typeof setTimeout> | null = null;

	constructor(private readonly options: WorktreeOptions) {
		this.pushed = options.repo.pushed;
		this.mergeable = options.repo.pr?.state === "open" ? options.repo.pr.mergeable : null;
		this.manual = new ManualMerge({
			workspaceId: options.workspaceId,
			container: options.container.slug,
			repo: options.repo.slug,
			toast: (text, tone) => this.#toast(text, tone),
			onfinished: async () => {
				this.#reset();
				await this.load();
			},
		});
	}

	/** A merge is half done with files in conflict: the editor that resolves them by hand can be shown. */
	get canResolveByHand(): boolean {
		return this.operation === "merge" && this.conflicted.length > 0;
	}

	/**
	 * "Resolve manually": fetches the base, so it is what is on GitHub now, merges it in and leaves its conflicts in the
	 * files for the editor. A merge already half done is resolved as it is.
	 */
	async resolveByHand(): Promise<void> {
		if (this.busy) return;
		if (this.operation === "merge") return;
		this.busy = "manual";
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/git/fetch", { params: this.#params }));
			const result = await unwrap(api.POST("/v1/workspaces/{ws}/git/merge/start", { params: this.#params }));
			if (result.result === "conflict") this.#toast(`${plural(result.files.length, "file")} conflict with ${this.baseLabel}. Pick what to keep for each conflict, then commit the merge.`);
			else this.#toast(result.result === "merged" ? `Merged ${this.baseLabel} into the branch without conflicts` : `Already up to date with ${this.baseLabel}`);
			this.#reset();
			await this.load();
		} catch (err) {
			this.#toast(failure(err, `Could not merge ${this.baseLabel}.`), "error");
		} finally {
			this.busy = null;
		}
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

	/** What Make item starts from: the repository at this branch, or its pull request once there is one, and its commits. */
	get source(): GitItemSource {
		const repo = this.options.repo;
		return {
			repoId: repo.repoId,
			repo: repo.fullName || repo.slug,
			branch: this.status?.branch ?? repo.branch,
			base: this.baseLabel,
			pull: this.pr ? { number: this.pr.number, title: this.pr.title, url: this.pr.url } : null,
			commits: this.commits.map((commit) => commit.message.split("\n")[0]!),
		};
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
		const pr = this.pr ? { number: this.pr.number, url: this.pr.url, state: this.pr.state, mergeable: this.mergeable ?? ("unknown" as const), draft: false } : null;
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

	get commitItems(): CommitPickerItem[] {
		return this.commits.map((commit) => ({ sha: commit.sha, short: commit.short, message: commit.message, author: commit.author, when: relativeTime(commit.date) }));
	}

	get #target(): string {
		// All changes is what is committed on this branch; what is not yet is Uncommitted's.
		return this.selected === "all" ? `committed:${this.base}` : this.selected;
	}

	/** The commits a span selects, newest first; empty unless a span is selected. */
	get span(): GitCommit[] {
		if (!this.selected.startsWith("range:")) return [];
		const ends = this.selected.slice(6).split("..").map((sha) => this.commits.findIndex((commit) => commit.sha === sha));
		if (ends.some((at) => at < 0)) return [];
		return this.commits.slice(Math.min(...ends), Math.max(...ends) + 1);
	}

	/** Whether what is selected is still there: the uncommitted changes, or each commit it names. */
	#exists(value: string): boolean {
		if (value === "all") return true;
		if (value === "uncommitted") return this.dirty > 0;
		if (value.startsWith("range:")) return value.slice(6).split("..").every((sha) => this.commits.some((commit) => commit.sha === sha));
		return this.commits.some((commit) => commit.sha === value);
	}

	/**
	 * Status, commits, totals and the pull request, and beside them the files
	 * of whatever is selected: nothing waits on anything it does not need. The
	 * first look also fetches the whole diff in one call, so the files opened
	 * first are drawn without a request each (as Eye of Horus does).
	 */
	async load(): Promise<void> {
		const params = this.#params;
		const first = !this.#picked;
		// The first look goes to what needs attention, by what the project last knew; the status corrects it below.
		if (first) {
			this.#picked = true;
			this.selected = this.options.repo.dirty > 0 ? "uncommitted" : "all";
		}
		const target = this.#target;
		const status = unwrap(api.GET("/v1/workspaces/{ws}/git/status", { params }));
		const commits = unwrap(api.GET("/v1/workspaces/{ws}/git/commits", { params: { path: params.path, query: { ...params.query, base: this.base } } }));
		const all = unwrap(api.GET("/v1/workspaces/{ws}/git/diff-files", { params: { path: params.path, query: { ...params.query, target: `base:${this.base}` } } })).then((result) => result.files);
		const pr = unwrap(api.GET("/v1/workspaces/{ws}/git/pr", { params }));
		const preview = first ? unwrap(api.GET("/v1/workspaces/{ws}/git/diff", { params: { path: params.path, query: { ...params.query, target } } })).catch(() => null) : null;
		const files = this.loadFiles(undefined, preview);

		void all.then((list) => (this.totals = { additions: list.reduce((sum, file) => sum + file.additions, 0), deletions: list.reduce((sum, file) => sum + file.deletions, 0) })).catch(() => {});
		void pr
			.then((result) => {
				this.pr = result.pr;
				this.pushed = result.pushed;
				this.mergeable = result.mergeable;
				// GitHub works out whether a pull request merges in the background: asked again until it says.
				if (this.#recheck) clearTimeout(this.#recheck);
				this.#recheck = this.pr?.state === "open" && this.mergeable === "unknown" ? setTimeout(() => void this.load(), RECHECK_MS) : null;
				if (this.pr?.state === "open" && this.mergeable === "conflicting") {
					if (!this.conflicts) void this.loadConflicts();
				} else this.conflicts = null;
			})
			.catch(() => {});
		const [state, log] = await Promise.allSettled([status, commits]);
		if (state.status === "fulfilled") this.status = state.value;
		if (log.status === "fulfilled") this.commits = log.value.commits;
		this.error = state.status === "rejected" ? failure(state.reason, "Could not read this worktree.") : null;
		this.loaded = true;

		// A selection that no longer exists falls back; on the first look the status has the last word.
		const wanted = this.dirty > 0 ? "uncommitted" : "all";
		if (first && !this.#chosen && state.status === "fulfilled" && this.selected !== wanted) this.#show(wanted);
		else if (!this.#exists(this.selected)) this.#show("all");
		// Nothing committed yet and the agent is writing: what there is to see is under Uncommitted.
		else if (!this.#chosen && this.selected === "all" && this.dirty > 0 && this.commits.length === 0) this.#show("uncommitted");
		await files;
	}

	/**
	 * Shows what was clicked. `extend` (Shift-click on a commit) selects the span from the commit selected before
	 * (the first one clicked of a span) to this one: always one contiguous run, from before its oldest to its newest.
	 */
	select(value: string, extend = false): void {
		this.#chosen = true;
		const at = (sha: string) => this.commits.findIndex((commit) => commit.sha === sha);
		if (!extend || at(value) < 0 || !this.#anchor || at(this.#anchor) < 0) {
			this.#anchor = at(value) >= 0 ? value : null;
			return this.#show(value);
		}
		if (value === this.#anchor) return this.#show(value);
		// The list is newest first: the one further down is the oldest.
		const [newest, oldest] = at(value) < at(this.#anchor) ? [value, this.#anchor] : [this.#anchor, value];
		this.#show(`range:${oldest}..${newest}`);
	}

	#show(value: string): void {
		if (value === this.selected) return;
		this.selected = value;
		this.#reset();
		void this.loadFiles();
	}

	/** Forgets the files and diffs of the previous selection. */
	#reset(): void {
		this.open.clear();
		this.diffs.clear();
		this.full.clear();
		this.files = [];
	}

	/**
	 * The files of the selection, then the diffs of the open ones. `known` is
	 * a file list already on its way; `preview` the whole diff, whose complete
	 * files need no request of their own.
	 */
	async loadFiles(known?: Promise<GitFileChange[]>, preview?: Promise<GitDiff | null> | null): Promise<void> {
		const request = ++this.#filesRequest;
		const target = this.#target;
		this.filesLoading = this.files.length === 0;
		try {
			const files = await (known ?? unwrap(api.GET("/v1/workspaces/{ws}/git/diff-files", { params: { path: this.#params.path, query: { ...this.#params.query, target } } })).then((result) => result.files));
			if (request !== this.#filesRequest) return;
			const first = this.files.length === 0 && this.open.size === 0;
			this.files = files;
			const paths = new Set(files.map((file) => file.path));
			for (const path of [...this.open]) if (!paths.has(path)) this.open.delete(path);
			for (const path of [...this.diffs.keys()]) if (!paths.has(path)) this.diffs.delete(path);
			if (first) for (const file of files.filter((file) => !startsClosed(file)).slice(0, AUTO_OPEN)) this.open.add(file.path);
			// Diffs on screen are fetched again: this runs after every change on the runner.
			const bodies = splitDiff((await preview)?.diff ?? "");
			if (request !== this.#filesRequest) return;
			const fetch: string[] = [];
			for (const path of this.open) {
				const file = files.find((f) => f.path === path)!;
				const body = bodies.get(path);
				if (file.binary) this.diffs.set(path, { lines: [], truncated: false, loading: false, error: null });
				else if (!body || !(await this.#fromPreview(file, body, target))) fetch.push(path);
			}
			await inParallel(fetch, (path) => this.#loadDiff(path, target));
		} catch (err) {
			if (request === this.#filesRequest) this.error = failure(err, "Could not load the changes.");
		} finally {
			if (request === this.#filesRequest) this.filesLoading = false;
		}
	}

	/** Uses a file's part of the whole diff when it is all there: its lines add up to the file's numstat. */
	async #fromPreview(file: GitFileChange, body: string, target: string): Promise<boolean> {
		const parsed = parseDiff(body);
		const counted = countChanges(parsed);
		if (counted.additions !== file.additions || counted.deletions !== file.deletions) return false;
		const lines = await highlightDiff(parsed, file.path);
		if (target === this.#target) this.diffs.set(file.path, { lines, raw: body, truncated: false, loading: false, error: null });
		return true;
	}

	toggleFile(path: string): void {
		if (this.open.delete(path)) return;
		this.open.add(path);
		if (this.diffs.has(path)) return;
		if (this.files.find((file) => file.path === path)?.binary) this.diffs.set(path, { lines: [], truncated: false, loading: false, error: null });
		else void this.#loadDiff(path, this.#target);
	}

	/** Draws the rest of a file's diff, past `ROW_BUDGET`. */
	showAll(path: string): void {
		this.full.add(path);
	}

	/** The rows of a file's diff to draw now. */
	rowsOf(path: string, lines: DiffLine[]): DiffLine[] {
		return this.full.has(path) || lines.length <= ROW_BUDGET ? lines : lines.slice(0, ROW_BUDGET);
	}

	async #loadDiff(path: string, target: string): Promise<void> {
		const before = this.diffs.get(path);
		if (!before) this.diffs.set(path, { lines: [], truncated: false, loading: true, error: null });
		try {
			const result = await unwrap(api.GET("/v1/workspaces/{ws}/git/diff", { params: { path: this.#params.path, query: { ...this.#params.query, target, path } } }));
			const lines = await highlightDiff(parseDiff(result.diff), path);
			if (target !== this.#target) return;
			this.diffs.set(path, { lines, raw: result.diff, truncated: result.truncated, loading: false, error: null });
		} catch (err) {
			if (target === this.#target) this.diffs.set(path, { lines: before?.lines ?? [], raw: before?.raw, truncated: false, loading: false, error: failure(err, "Could not load this diff.") });
		}
	}

	// ── Actions ────────────────────────────────────────────────────────────

	/** Why the commit box is shut: a merge or rebase half done has the worktree, and it goes first. */
	get commitRefused(): string | null {
		return this.operation ? `A ${operationName(this.operation)} is half done here. Finish or abort it before committing or discarding.` : null;
	}

	async commit(): Promise<void> {
		const message = this.message.trim();
		if (!message || this.busy) return;
		if (this.commitRefused) return this.#toast(this.commitRefused, "error");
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
		if (this.commitRefused) return this.#toast(this.commitRefused, "error");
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

	/**
	 * "Revert this change": the `hunk`th hunk of `path`'s diff on screen is taken back out of the worktree, left
	 * uncommitted (a commit's hunk too). Refused, with the reason, when the file no longer has it; the diff is read
	 * again either way.
	 */
	async revertHunk(path: string, hunk: number): Promise<boolean> {
		if (this.busy) return false;
		if (this.commitRefused) {
			this.#toast(this.commitRefused, "error");
			return false;
		}
		const text = hunkTexts(this.diffs.get(path)?.raw ?? "")[hunk];
		if (!text) {
			this.#toast("This change is not loaded in full: load the full diff, then revert it.", "error");
			return false;
		}
		this.busy = "revert-hunk";
		this.revertingHunk = `${path}:${hunk}`;
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/git/revert-hunk", { params: this.#params, body: { path, hunk: text } }));
			this.#toast("Change reverted. It is uncommitted.");
			return true;
		} catch (err) {
			this.#toast(failure(err, "Could not revert the change."), "error");
			return false;
		} finally {
			this.busy = null;
			this.revertingHunk = null;
			await this.load();
		}
	}

	/** Puts a commit's opposite on top of the branch: nothing is rewritten, and it can be pushed like any other. */
	async revert(sha: string): Promise<boolean> {
		if (this.busy) return false;
		if (this.commitRefused) {
			this.#toast(this.commitRefused, "error");
			return false;
		}
		this.busy = "revert";
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/git/revert", { params: this.#params, body: { sha } }));
			this.#reset();
			this.selected = "all";
			await this.load();
			this.#toast("Reverted");
			return true;
		} catch (err) {
			this.#toast(failure(err, "Could not revert that commit."), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	/** The files merging the base in would conflict on. Read from the worktree as it is: nothing is changed. */
	async loadConflicts(): Promise<string[]> {
		this.conflicts = { files: this.conflicts?.files ?? [], loading: true };
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/git/conflicts", { params: this.#params }));
			this.conflicts = { files: found.files, loading: false };
			return found.files;
		} catch {
			this.conflicts = { files: [], loading: false };
			return [];
		}
	}

	/** Asks GitHub what is new. The counts against the base are current afterwards; nothing in the tree moves. */
	async fetch(quiet = false): Promise<boolean> {
		if (this.busy) return false;
		this.busy = "fetch";
		try {
			const before = this.behindBase;
			this.status = await unwrap(api.POST("/v1/workspaces/{ws}/git/fetch", { params: this.#params }));
			if (!quiet) this.#toast(this.behindBase > before ? `${this.baseLabel} has ${this.behindBase} new commit(s)` : `Fetched, ${this.behindBase ? `${this.behindBase} behind ${this.baseLabel}` : `up to date with ${this.baseLabel}`}`);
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
			} else this.#toast(result.result === "merged" ? `Merged ${this.baseLabel} into the branch${result.renumbered?.length ? `, ${renumberedLine(result.renumbered)}` : ""}` : `Already up to date with ${this.baseLabel}`);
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
			if ((err as { code?: string }).code === "nothing_to_abort") {
				// It was finished meanwhile: what is shown is read again.
				this.#toast(`No ${operationName(this.operation)} is in progress any more`);
				await this.load();
				return true;
			}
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
			// The push may have gone through after all: what the card shows is read again.
			if ((err as { code?: string }).code === "network") void this.load();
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
			// Whether it merges is GitHub's to say: asked now, and again until it has an answer.
			void this.load();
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

/** `renumbered migration 0042_a to 0043_a`: what renumbering after a merge moved, in one line. */
export function renumberedLine(moved: { from: string; to: string }[]): string {
	const name = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.sql$/, "");
	return `renumbered ${moved.length === 1 ? "migration" : "migrations"} ${moved.map((m) => `${name(m.from)} to ${name(m.to)}`).join(", ")}`;
}
