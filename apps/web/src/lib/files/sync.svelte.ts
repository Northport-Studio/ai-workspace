/**
 * The project's copies for Files' Sync column, its toolbar and "Synced to" (DM·sync): `GET .../files/copies` for one
 * of its paths. A project syncs whole, so one read serves every row; read again when the project changes. It also
 * holds the project's Keeps ("Keep on this Mac": a path a machine keeps downloaded) and toggles one. The shaping is
 * `sync.ts`.
 */
import type { FileCopy, FilePin } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { type FilesClient, filesApi } from "./client.ts";

export class ProjectCopies {
	copies = $state.raw<FileCopy[]>([]);
	pins = $state.raw<FilePin[]>([]);
	loaded = $state(false);
	/** The path a Keep is being changed for, while the call is out. */
	keeping = $state<string | null>(null);

	readonly #client: Pick<FilesClient, "copies" | "keep">;
	#key = "";

	constructor(
		private readonly project: () => string | null,
		deps: { client?: Pick<FilesClient, "copies" | "keep"> } = {},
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
			this.pins = got.pins ?? [];
		} catch {
			if (this.#key === project) {
				this.copies = [];
				this.pins = [];
			}
		} finally {
			if (this.#key === project) this.loaded = true;
		}
	}

	/** Keeps `path` on `machine` (or lets it go). Null when done, else the refusal's words for a toast. */
	async keep(machine: string, path: string, keep: boolean): Promise<string | null> {
		const project = this.project();
		if (!project) return "No project";
		this.keeping = path;
		try {
			const got = await this.#client.keep(project, { machineId: machine, path, keep });
			if (this.#key === project) {
				this.copies = got.copies;
				this.pins = got.pins ?? [];
			}
			return null;
		} catch (err) {
			return errorText(err);
		} finally {
			this.keeping = null;
		}
	}
}
