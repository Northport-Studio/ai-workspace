/**
 * ⌘O and ⌘⇧F in Files (A13): go to a file of the project (or one of its repositories) by name, and search the
 * contents of its files. The file list is read once per place when the finder opens (`/fs/files`); a search goes to
 * the runner (`/fs/grep`) a moment after the typing stops. `QuickOpen.svelte` and `SearchPanel.svelte` draw them.
 */
import type { FileFinderGroup } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { findFiles, groupMatches, type SearchFileHits } from "./find.ts";

/** Where to look: the project's own files, or one repository of it. */
export type FindPlace = { scope: "workspace" } | { scope: "repo"; repo: string; name: string };

export interface FindClient {
	files(project: string, place: FindPlace): Promise<{ files: string[]; truncated: boolean }>;
	grep(project: string, place: FindPlace, q: string): Promise<{ matches: { path: string; line: number; text: string }[]; truncated: boolean }>;
}

const query = (place: FindPlace) => (place.scope === "repo" ? { scope: "repo" as const, repo: place.repo } : { scope: "workspace" as const });

export const findApi: FindClient = {
	files: (ws, place) => unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws }, query: query(place) } })),
	grep: (ws, place, q) => unwrap(api.GET("/v1/workspaces/{ws}/fs/grep", { params: { path: { ws }, query: { ...query(place), q } } })),
};

const placeKey = (place: FindPlace) => (place.scope === "repo" ? `repo:${place.repo}` : "workspace");

/** ⌘O: the go-to-file finder. */
export class FileFind {
	open = $state(false);
	query = $state("");
	loading = $state(false);
	error = $state<string | null>(null);
	/** The places listed, with their paths once read. */
	lists = $state.raw<{ place: FindPlace; files: string[]; truncated: boolean }[]>([]);
	readonly #client: FindClient;
	#for: string | null = null;

	constructor(
		private readonly project: () => string | null,
		private readonly places: () => FindPlace[] = () => [{ scope: "workspace" }],
		client: FindClient = findApi,
	) {
		this.#client = client;
	}

	/** The finder's groups: each place's best matches (the project's first). */
	get groups(): FileFinderGroup[] {
		return this.lists
			.map(({ place, files }) => ({
				id: placeKey(place),
				title: place.scope === "repo" ? place.name : "Files",
				hits: findFiles(files, this.query, 30).map((f) => ({ id: `${placeKey(place)}\u0000${f.path}`, name: f.name, dir: f.dir || undefined, matches: f.matches })),
			}))
			.filter((g) => g.hits.length);
	}

	/** A finder hit's id back to its place and path. */
	parse(id: string): { place: FindPlace; path: string } | null {
		const cut = id.indexOf("\u0000");
		const key = id.slice(0, cut);
		const place = this.lists.find((l) => placeKey(l.place) === key)?.place;
		return place && cut > 0 ? { place, path: id.slice(cut + 1) } : null;
	}

	show(): Promise<void> {
		this.open = true;
		this.query = "";
		return this.load();
	}

	close(): void {
		this.open = false;
	}

	/** Reads the places' file lists, once per project and set of places. */
	async load(): Promise<void> {
		const project = this.project();
		if (!project) return;
		const places = this.places();
		const key = `${project}|${places.map(placeKey).join(",")}`;
		if (this.#for === key && this.lists.length) return;
		this.#for = key;
		this.loading = true;
		this.error = null;
		try {
			const lists = await Promise.all(places.map(async (place) => ({ place, ...(await this.#client.files(project, place).catch(() => ({ files: [], truncated: false }))) })));
			if (this.#for === key) this.lists = lists;
		} catch (err) {
			if (this.#for === key) this.error = errorText(err);
		} finally {
			if (this.#for === key) this.loading = false;
		}
	}

	/** Forgets the lists: a file was made, moved or deleted. */
	stale(): void {
		this.#for = null;
	}
}

/** ⌘⇧F: search in the files' contents. */
export class FileSearch {
	open = $state(false);
	query = $state("");
	caseSensitive = $state(false);
	place = $state.raw<FindPlace>({ scope: "workspace" });
	results = $state.raw<SearchFileHits[]>([]);
	truncated = $state(false);
	loading = $state(false);
	error = $state<string | null>(null);
	/** Searched for, as the results are of it. */
	searched = $state("");
	readonly #client: FindClient;
	readonly #wait: number;
	#timer: ReturnType<typeof setTimeout> | null = null;
	#seq = 0;

	constructor(
		private readonly project: () => string | null,
		client: FindClient = findApi,
		wait = 250,
	) {
		this.#client = client;
		this.#wait = wait;
	}

	get count(): number {
		return this.results.reduce((n, f) => n + f.lines.length, 0);
	}

	show(): void {
		this.open = true;
	}

	close(): void {
		this.open = false;
		if (this.#timer) clearTimeout(this.#timer);
	}

	type(q: string): void {
		this.query = q;
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.run(), this.#wait);
	}

	setPlace(place: FindPlace): void {
		this.place = place;
		void this.run();
	}

	toggleCase(): void {
		this.caseSensitive = !this.caseSensitive;
		this.results = groupMatches(this.results.flatMap((f) => f.lines.map((l) => ({ path: f.path, line: l.line, text: l.text }))), this.searched, this.caseSensitive);
	}

	async run(): Promise<void> {
		const project = this.project();
		const q = this.query.trim();
		const seq = ++this.#seq;
		if (!project || !q) {
			this.results = [];
			this.searched = "";
			this.truncated = false;
			return;
		}
		this.loading = true;
		this.error = null;
		try {
			const got = await this.#client.grep(project, this.place, q);
			if (seq !== this.#seq) return;
			this.results = groupMatches(got.matches, q, this.caseSensitive);
			this.truncated = got.truncated;
			this.searched = q;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}
}
