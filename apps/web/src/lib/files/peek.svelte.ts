/**
 * Folders read without opening them (A6): for the words after a folder's name, the counts in the column, and the
 * entries a folder shows under it when expanded in place. Each folder is read once per project (at most `PEEK_MAX`
 * of them); `refresh` reads the ones asked again after a change. Pure shaping is `peek.ts`.
 */
import { errorText } from "#lib/format/nav.ts";
import { type FilesClient, filesApi } from "./client.ts";
import { type FolderRow, toRow } from "./listing.ts";

/** At most this many folders are read for their summaries; expanding one reads it whatever the count. */
export const PEEK_MAX = 40;

export class FolderPeek {
	/** What each folder read holds, by its path. */
	children = $state.raw<Record<string, FolderRow[]>>({});
	/** The folders expanded in place. */
	expanded = $state.raw<ReadonlySet<string>>(new Set());
	error = $state<string | null>(null);

	readonly #client: Pick<FilesClient, "folder">;
	#asked = new Set<string>();
	#project: string | null = null;

	constructor(
		private readonly project: () => string | null,
		deps: { client?: Pick<FilesClient, "folder"> } = {},
	) {
		this.#client = deps.client ?? filesApi;
	}

	/** Another project: nothing read so far is its. */
	#check(): string | null {
		const project = this.project();
		if (project !== this.#project) {
			this.#project = project;
			this.#asked = new Set();
			this.children = {};
			this.expanded = new Set();
		}
		return project;
	}

	/** Reads the folders not read yet, up to `PEEK_MAX` in all. */
	async want(paths: readonly string[]): Promise<void> {
		const project = this.#check();
		if (!project) return;
		const fresh = paths.filter((p) => p && !this.#asked.has(p)).slice(0, Math.max(0, PEEK_MAX - this.#asked.size));
		await Promise.all(fresh.map((path) => this.#read(project, path)));
	}

	async #read(project: string, path: string): Promise<void> {
		this.#asked.add(path);
		try {
			const listing = await this.#client.folder(project, path);
			if (this.#project !== project) return;
			this.children = { ...this.children, [path]: listing.entries.map(toRow) };
		} catch (err) {
			this.error = errorText(err);
		}
	}

	/** Expands a folder in place (reading it first when need be), or folds it. */
	async toggle(path: string): Promise<void> {
		const project = this.#check();
		if (!project) return;
		const next = new Set(this.expanded);
		if (next.has(path)) {
			for (const p of next) if (p === path || p.startsWith(`${path}/`)) next.delete(p);
			this.expanded = next;
			return;
		}
		next.add(path);
		this.expanded = next;
		if (!this.children[path]) await this.#read(project, path);
	}

	/** Reads again what was read (after a move, a rename, an upload). */
	async refresh(): Promise<void> {
		const project = this.#check();
		if (!project) return;
		const paths = [...this.#asked];
		await Promise.all(paths.map((path) => this.#read(project, path)));
	}

	/** An entry read inside a folder, by its path: a row selected under an expanded folder. */
	rowOf(path: string): FolderRow | null {
		const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
		return this.children[parent]?.find((row) => row.path === path) ?? null;
	}
}
