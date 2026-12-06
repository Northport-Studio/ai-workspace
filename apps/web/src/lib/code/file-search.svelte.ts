/**
 * Searching the text of a root's files (⌘/Ctrl+Shift+F) through the runner's
 * `fs/grep`, and following an import to the file it names (⌘/Ctrl+click).
 * One per workbench or explorer; `dispose()` drops a search that is waiting.
 */
import { api, unwrap } from "#lib/api.ts";
import { ImportResolver } from "./navigation.ts";
import { rootQuery, type CodeRoot } from "./roots.ts";
import { groupMatches, type GrepGroup } from "./search.ts";

/** How long the search waits for more typing. */
const SEARCH_MS = 300;

export class FileSearch {
	query = $state("");
	/** The query the hits on screen are for. */
	searchedFor = $state("");
	results = $state.raw<GrepGroup[]>([]);
	searching = $state(false);
	error = $state<string | null>(null);
	/** The runner stopped at its limit: there are more hits than these. */
	truncated = $state(false);

	#timer: ReturnType<typeof setTimeout> | null = null;
	#request = 0;
	#resolver: ImportResolver;

	constructor(
		private readonly workspaceId: string,
		private readonly root: CodeRoot,
		/** The root's files as listed, and whether that list was cut short. */
		private readonly listed: () => { files: readonly string[]; truncated: boolean },
	) {
		this.#resolver = this.#newResolver();
	}

	get #params() {
		return { path: { ws: this.workspaceId }, query: rootQuery(this.root) };
	}

	/** The search box changed: searches once typing pauses. */
	type(query: string): void {
		this.query = query;
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = setTimeout(() => {
			this.#timer = null;
			void this.run();
		}, SEARCH_MS);
	}

	/** Searches for `text` now, unless that is what is already on screen. Text too long for the route is left alone. */
	seed(text: string): void {
		const query = text.trim();
		if (!query || query.length > 200 || query === this.query) return;
		this.query = query;
		void this.run();
	}

	async run(): Promise<void> {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		const query = this.query.slice(0, 200);
		const request = ++this.#request;
		if (!query.trim()) {
			this.results = [];
			this.searchedFor = "";
			this.error = null;
			this.truncated = false;
			this.searching = false;
			return;
		}
		this.searching = true;
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/fs/grep", { params: { path: this.#params.path, query: { ...this.#params.query, q: query } } }));
			if (request !== this.#request) return;
			// The search sees the whole directory; the tree leaves out what Yard keeps for itself (and the workspace's
			// clones). Hits follow the tree, unless the tree is cut short and cannot tell.
			const list = this.listed();
			const shown = new Set(list.files);
			const matches = list.truncated || shown.size === 0 ? found.matches : found.matches.filter((match) => shown.has(match.path));
			this.results = groupMatches(matches);
			this.truncated = found.truncated;
			this.searchedFor = query;
			this.error = null;
		} catch (err) {
			if (request !== this.#request) return;
			this.results = [];
			this.error = (err as { code?: string }).code === "runner_offline" ? "The computer is offline: files cannot be searched." : (err as Error)?.message || "The search failed.";
		} finally {
			if (request === this.#request) this.searching = false;
		}
	}

	/** The file of this root that `specifier`, imported from `from`, names; null when there is none. */
	resolve(from: string, specifier: string): Promise<string | null> {
		return this.#resolver.resolve(from, specifier);
	}

	/** Configuration files may have changed: they are read again on the next import followed. */
	forget(): void {
		this.#resolver = this.#newResolver();
	}

	dispose(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		this.#request++;
	}

	#newResolver(): ImportResolver {
		return new ImportResolver(
			() => this.listed().files,
			async (path) => {
				const file = await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: this.#params.path, query: { ...this.#params.query, path } } })).catch(() => null);
				return file && !file.binary ? file.content : null;
			},
		);
	}
}
