/**
 * A project's History on the Files page (A12, `files/~history`): the commits of its home, newest first, each with
 * the run that made it; one opens to its files and the diff of one of them; Revert undoes a commit with a new one,
 * Restore puts the whole project back as it was then. Both ask first.
 */
import type { HistoryDiff, ProjectCommit } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { filesApi, type FilesClient } from "./client.ts";
import type { Notice } from "./folder.svelte.ts";

export interface RevertConfirm {
	sha: string;
	mode: "revert" | "restore";
}

export class HistoryState {
	commits = $state.raw<ProjectCommit[]>([]);
	loaded = $state(false);
	loading = $state(false);
	error = $state<string | null>(null);
	/** The commit open on the right. */
	open = $state<string | null>(null);
	diff = $state.raw<HistoryDiff | null>(null);
	diffLoading = $state(false);
	diffError = $state<string | null>(null);
	confirm = $state<RevertConfirm | null>(null);
	busy = $state(false);

	readonly #client: FilesClient;
	readonly #notify: Notice;
	#seq = 0;
	#diffSeq = 0;

	constructor(
		private readonly project: () => string | null,
		deps: { client?: FilesClient; notify?: Notice } = {},
	) {
		this.#client = deps.client ?? filesApi;
		this.#notify = deps.notify ?? (() => {});
	}

	get openCommit(): ProjectCommit | null {
		return this.commits.find((c) => c.sha === this.open) ?? null;
	}

	async load(): Promise<void> {
		const project = this.project();
		if (!project) return;
		const seq = ++this.#seq;
		this.loading = true;
		try {
			const { commits } = await this.#client.history(project);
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

	/** Opens a commit (its first file's diff), or a file of the open one. */
	async show(sha: string, path?: string): Promise<void> {
		const project = this.project();
		if (!project) return;
		this.open = sha;
		const seq = ++this.#diffSeq;
		this.diffLoading = true;
		if (this.diff?.sha !== sha) this.diff = null;
		try {
			const diff = await this.#client.diff(project, sha, path);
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
		this.#diffSeq++;
	}

	askRevert(sha: string, mode: RevertConfirm["mode"]): void {
		this.confirm = { sha, mode };
	}

	cancelRevert(): void {
		this.confirm = null;
	}

	async confirmRevert(): Promise<void> {
		const project = this.project();
		const confirm = this.confirm;
		if (!project || !confirm || this.busy) return;
		this.busy = true;
		try {
			await this.#client.revert(project, confirm.sha, confirm.mode);
			this.confirm = null;
			this.#notify(confirm.mode === "restore" ? `Restored the project to ${confirm.sha.slice(0, 7)}` : `Reverted ${confirm.sha.slice(0, 7)}`);
		} catch (err) {
			this.#notify(errorText(err), "error");
		} finally {
			this.busy = false;
		}
		await this.load();
	}
}
