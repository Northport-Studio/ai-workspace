/**
 * The project's copies for Files' Sync column, its toolbar and "Synced to" (DM·sync): `GET .../files/copies` for one
 * of its paths. A project syncs whole, so one read serves every row; read again when the project changes. The
 * shaping is `sync.ts`.
 */
import type { FileCopy } from "@yard/shared/contract";
import { type FilesClient, filesApi } from "./client.ts";

export class ProjectCopies {
	copies = $state.raw<FileCopy[]>([]);
	loaded = $state(false);

	readonly #client: Pick<FilesClient, "copies">;
	#key = "";

	constructor(
		private readonly project: () => string | null,
		deps: { client?: Pick<FilesClient, "copies"> } = {},
	) {
		this.#client = deps.client ?? filesApi;
	}

	/** Reads the copies once per project, by `path` (any of its entries: the route asks for a non-empty path). */
	async load(path: string | null): Promise<void> {
		const project = this.project();
		if (!project || !path) return;
		if (this.#key === project) return;
		this.#key = project;
		try {
			const got = await this.#client.copies(project, path);
			if (this.#key !== project) return;
			this.copies = got.copies;
		} catch {
			if (this.#key === project) this.copies = [];
		} finally {
			if (this.#key === project) this.loaded = true;
		}
	}
}
