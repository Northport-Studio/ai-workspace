/**
 * The folders of a project's items (`GET /v1/projects/{project}/files/items`), for the Items page of Files, the crumbs
 * and `classify`. Read when the page opens and again on the Items page; the last answer shows meanwhile. An item's
 * folder the API has no record of (told by its contents) is listed with the closed ones, by its name on disk.
 */
import type { ItemFolder } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { recall, remember } from "#lib/state/recall.ts";
import { filesApi, type FilesClient } from "./client.ts";
import { classify, itemFolderTitle, type Placeable } from "./organize.ts";

export class ItemFoldersState {
	#read = $state.raw<{ project: string; folders: ItemFolder[] } | null>(null);
	/** Answered, or known to have failed: the top of the project can be drawn without an item's folder in it. */
	#settled = $state<string | null>(null);
	error = $state<string | null>(null);

	readonly #client: Pick<FilesClient, "itemFolders">;

	constructor(
		private readonly project: () => string | null,
		private readonly top: () => readonly Placeable[],
		deps: { client?: Pick<FilesClient, "itemFolders"> } = {},
	) {
		this.#client = deps.client ?? filesApi;
	}

	readonly #known: ItemFolder[] = $derived.by(() => {
		const project = this.project();
		if (!project) return [];
		return this.#read?.project === project ? this.#read.folders : (recall<ItemFolder[]>(`files:items:${project}`) ?? []);
	});

	/** The paths `classify` is told of. */
	readonly paths: ReadonlySet<string> = $derived(new Set(this.#known.map((f) => f.path)));

	readonly folders: ItemFolder[] = $derived.by(() => {
		const lost = this.top().filter((entry) => !this.paths.has(entry.path) && classify(entry, { items: this.paths }).kind === "item");
		return [...this.#known, ...lost.map((entry): ItemFolder => ({ path: entry.path, open: false, item: null, title: entry.name, mtimeMs: 0, checkouts: [] }))];
	});

	get loaded(): boolean {
		const project = this.project();
		return !!project && (this.#settled === project || recall(`files:items:${project}`) !== undefined);
	}

	async load(): Promise<void> {
		const project = this.project();
		if (!project) return;
		try {
			const { folders } = await this.#client.itemFolders(project);
			this.#read = { project, folders: remember(`files:items:${project}`, folders) };
			if (this.project() === project) this.error = null;
		} catch (err) {
			if (this.project() === project) this.error = errorText(err);
		} finally {
			this.#settled = project;
		}
	}
}

/** The Items page's rows for what is typed: open ones, then closed, each matching the words in its key or title. */
export function itemGroups(folders: readonly ItemFolder[], typed: string): { open: ItemFolder[]; closed: ItemFolder[] } {
	const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
	const found = folders.filter((f) => words.every((w) => itemFolderTitle(f).toLowerCase().includes(w)));
	return { open: found.filter((f) => f.open), closed: found.filter((f) => !f.open) };
}
