/**
 * A project's History page (W25): its home's commits, newest first, with the run that made each; one opens to its
 * files and one file's diff (`?commit=…&path=…` is the page's); Revert undoes the whole commit, one file of it, or
 * one hunk of that file, and Restore puts the project back as it was then. Each asks first. A path filter narrows the
 * open commit's files. The API calls are `history-api.ts`.
 */
import type { HistoryDiff, ProjectCommit } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { hunkTexts, revertDone, type RevertAsk } from "./history-model.ts";

export interface HistoryApi {
	commits(project: string): Promise<ProjectCommit[]>;
	diff(project: string, sha: string, path?: string | null): Promise<HistoryDiff>;
	revert(project: string, sha: string, ask: Omit<RevertAsk, "sha" | "index">): Promise<{ sha: string | null; skipped?: number }>;
	toast?: (text: string, tone?: "default" | "error") => void;
}

export class ProjectHistory {
	commits = $state.raw<ProjectCommit[]>([]);
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	open = $state<string | null>(null);
	diff = $state.raw<HistoryDiff | null>(null);
	diffLoading = $state(false);
	diffError = $state<string | null>(null);
	/** Narrows the open commit's files. */
	filter = $state("");
	ask = $state<RevertAsk | null>(null);
	busy = $state(false);
	#seq = 0;
	#diffSeq = 0;

	constructor(
		private readonly api: HistoryApi,
		private readonly project: () => string | null,
	) {}

	readonly openCommit = $derived(this.commits.find((c) => c.sha === this.open) ?? null);
	readonly files = $derived.by(() => {
		const q = this.filter.trim().toLowerCase();
		const files = this.diff?.files ?? [];
		return q ? files.filter((f) => f.path.toLowerCase().includes(q)) : files;
	});
	/** The open file's hunks as the API takes them, in the DiffView's order. */
	readonly hunks = $derived(this.diff?.path && !this.diff.truncated ? hunkTexts(this.diff.diff) : []);

	async load(): Promise<void> {
		const project = this.project();
		if (!project) return;
		const seq = ++this.#seq;
		this.loading = true;
		try {
			const commits = await this.api.commits(project);
			if (seq !== this.#seq) return;
			this.commits = commits;
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) {
				this.loading = false;
				this.loaded = true;
			}
		}
	}

	/** Opens a commit at one of its files (its first when none is named). */
	async show(sha: string, path: string | null = null): Promise<void> {
		const project = this.project();
		if (!project) return;
		if (this.open !== sha) this.filter = "";
		this.open = sha;
		const seq = ++this.#diffSeq;
		this.diffLoading = true;
		if (this.diff?.sha !== sha) this.diff = null;
		try {
			const diff = await this.api.diff(project, sha, path);
			if (seq !== this.#diffSeq) return;
			this.diff = diff;
			this.diffError = null;
		} catch (err) {
			if (seq === this.#diffSeq) this.diffError = errorText(err);
		} finally {
			if (seq === this.#diffSeq) this.diffLoading = false;
		}
	}

	close(): void {
		this.open = null;
		this.diff = null;
		this.diffError = null;
		this.#diffSeq++;
	}

	askRevert(ask: RevertAsk): void {
		if (ask.mode === "hunk" && ask.hunk === undefined && ask.index !== undefined) ask = { ...ask, hunk: this.hunks[ask.index] };
		this.ask = ask;
	}

	cancel(): void {
		if (!this.busy) this.ask = null;
	}

	async confirm(): Promise<boolean> {
		const project = this.project();
		const ask = this.ask;
		if (!project || !ask || this.busy) return false;
		this.busy = true;
		try {
			const result = await this.api.revert(project, ask.sha, { mode: ask.mode, path: ask.path, hunk: ask.hunk });
			this.ask = null;
			this.api.toast?.(revertDone(ask, result));
		} catch (err) {
			this.api.toast?.(errorText(err), "error");
			return false;
		} finally {
			this.busy = false;
		}
		await this.load();
		return true;
	}
}
