/**
 * A file's or a doc's version history (A9, A34, DM·history): the commits that changed it, and for a doc the
 * snapshots its bundle keeps in `.meta/history/`, newest first; one version's text; putting it back. The Files
 * inspector shows the last few, `DocHistory.svelte` all of them with the text of the one picked. Made by the page
 * that shows them, over `GET …/files/versions`.
 */
import type { FileVersion, FileVersionContent } from "@yard/shared/contract";
import { filesApi, type FilesClient } from "#lib/files/client.ts";
import { errorText } from "#lib/format/nav.ts";

export type VersionsClient = Pick<FilesClient, "versions" | "version" | "restoreVersion">;

export interface HistoryNotice {
	(text: string, tone?: "default" | "error"): void;
}

/** "Today 14:02", "Yesterday", "3 Dec", for a version's row. */
export function versionWhen(iso: string, now = Date.now()): string {
	const at = Date.parse(iso);
	if (!Number.isFinite(at)) return "";
	const d = new Date(at);
	const day = (t: number) => new Date(t).toDateString();
	const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
	if (day(at) === day(now)) return `Today ${time}`;
	if (day(at) === day(now - 86_400_000)) return `Yesterday ${time}`;
	return d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) });
}

/** Who made a version, in words: a run's agent, a snapshot, a person. */
export const versionWho = (v: FileVersion): string => (v.source === "snapshot" ? "Snapshot" : v.run ? `${v.author} · agent run` : v.author);

export class DocHistoryState {
	versions = $state.raw<FileVersion[]>([]);
	/** The file the versions are of (a doc's `index.md`). */
	file = $state<string | null>(null);
	truncated = $state(false);
	loading = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The runner has no version history yet: it needs an update. */
	outdated = $state(false);

	/** The version picked, and its text. */
	open = $state<string | null>(null);
	content = $state.raw<FileVersionContent | null>(null);
	contentLoading = $state(false);
	contentError = $state<string | null>(null);

	/** Restore asks first: the version waiting for the yes. */
	confirm = $state<string | null>(null);
	busy = $state(false);

	readonly #client: VersionsClient;
	readonly #notify: HistoryNotice;
	readonly #limit: number;
	#seq = 0;
	#for: string | null = null;

	constructor(
		private readonly project: () => string | null,
		private readonly path: () => string | null,
		deps: { client?: VersionsClient; notify?: HistoryNotice; limit?: number } = {},
	) {
		this.#client = deps.client ?? filesApi;
		this.#notify = deps.notify ?? (() => {});
		this.#limit = deps.limit ?? 50;
	}

	/** The version picked, as a row. */
	get picked(): FileVersion | null {
		return this.versions.find((v) => v.id === this.open) ?? null;
	}

	async load(): Promise<void> {
		const project = this.project();
		const path = this.path();
		const key = project && path ? `${project}|${path}` : null;
		if (key !== this.#for) {
			this.#for = key;
			this.versions = [];
			this.loaded = false;
			this.open = null;
			this.content = null;
			this.confirm = null;
		}
		if (!project || !path) return;
		const seq = ++this.#seq;
		this.loading = true;
		try {
			const got = await this.#client.versions(project, path, this.#limit);
			if (seq !== this.#seq) return;
			this.versions = got.versions;
			this.file = got.file;
			this.truncated = got.truncated;
			this.error = null;
			this.outdated = false;
		} catch (err) {
			if (seq !== this.#seq) return;
			this.outdated = (err as { code?: string }).code === "runner_outdated";
			this.error = this.outdated ? "This project's runner keeps no versions yet: update it to see them." : errorText(err);
		} finally {
			if (seq === this.#seq) {
				this.loading = false;
				this.loaded = true;
			}
		}
	}

	/** Picks a version and reads its text. */
	async show(id: string): Promise<void> {
		const project = this.project();
		const path = this.path();
		if (!project || !path) return;
		this.open = id;
		this.contentLoading = true;
		this.contentError = null;
		try {
			const got = await this.#client.version(project, path, id);
			if (this.open === id) this.content = got;
		} catch (err) {
			if (this.open === id) this.contentError = errorText(err);
		} finally {
			if (this.open === id) this.contentLoading = false;
		}
	}

	close(): void {
		this.open = null;
		this.content = null;
	}

	askRestore(id: string): void {
		this.confirm = id;
	}

	cancelRestore(): void {
		this.confirm = null;
	}

	/** Writes the version's text over the file; the history then has one more version, the restore itself. */
	async restore(id: string | null = this.confirm): Promise<boolean> {
		const project = this.project();
		const path = this.path();
		this.confirm = null;
		if (!project || !path || !id || this.busy) return false;
		const version = this.versions.find((v) => v.id === id);
		this.busy = true;
		try {
			await this.#client.restoreVersion(project, path, id);
			this.#notify(`Put back the version from ${version ? versionWhen(version.date) : "then"}`);
			await this.load();
			return true;
		} catch (err) {
			this.#notify(errorText(err), "error");
			return false;
		} finally {
			this.busy = false;
		}
	}
}
