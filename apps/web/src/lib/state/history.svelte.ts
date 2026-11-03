import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type HistoryEntry = components["schemas"]["HistoryCommit"];

/**
 * The canvas history of a workspace (or of one container): commits, the
 * current head and what has changed since. The owner refreshes it when the
 * runner reports `history.changed` or `canvas.dirty`.
 */
export class HistoryState {
	commits = $state.raw<HistoryEntry[]>([]);
	/** Descriptions of the changes made since the last commit. */
	dirty = $state.raw<string[]>([]);
	head = $state<string | null>(null);
	loading = $state(false);
	saving = $state(false);
	/** The commit being reverted to, while the request runs. */
	reverting = $state<string | null>(null);
	error = $state<string | null>(null);

	#seq = 0;

	constructor(
		private readonly workspaceId: string,
		private readonly container: string | null = null,
	) {}

	/** Abbreviated head, as the footer shows it. */
	get shortHead(): string | null {
		if (!this.head) return null;
		return this.commits.find((commit) => commit.sha === this.head)?.short ?? this.head.slice(0, 7);
	}

	async load(): Promise<void> {
		const seq = ++this.#seq;
		this.loading = true;
		try {
			const history = await unwrap(api.GET("/v1/workspaces/{ws}/history", { params: { path: { ws: this.workspaceId }, query: this.container ? { container: this.container } : {} } }));
			if (seq !== this.#seq) return;
			this.commits = history.commits;
			this.dirty = history.dirty;
			this.head = history.head;
			this.error = null;
		} catch (err) {
			// Offline runners have no history to read; what is already here stays on screen.
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	/** Commits the unsaved changes now. Throws with a readable message when it cannot. */
	async save(message?: string): Promise<void> {
		this.saving = true;
		try {
			const text = message?.trim();
			await unwrap(
				api.POST("/v1/workspaces/{ws}/history/save", {
					params: { path: { ws: this.workspaceId } },
					body: { ...(text ? { message: text } : {}), ...(this.container ? { container: this.container } : {}) },
				}),
			);
			await this.load();
		} finally {
			this.saving = false;
		}
	}

	/** Puts the canvas back to how it was at `sha` (as a new commit). */
	async revert(sha: string): Promise<void> {
		this.reverting = sha;
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/history/{sha}/revert", { params: { path: { ws: this.workspaceId, sha } }, body: this.container ? { container: this.container } : {} }));
			await this.load();
		} finally {
			this.reverting = null;
		}
	}

	/** The runner reported unsaved changes. */
	setDirty(changes: string[]): void {
		this.dirty = changes;
	}

	/** The runner reported a new head: everything is saved as of it. */
	setHead(head: string | null): void {
		this.head = head;
		this.dirty = [];
		void this.load();
	}
}
