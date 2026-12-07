/**
 * One search over the workspace (`GET /search`): what the palette merges under its own rows, what the Search page
 * lists with its kind filters, and what Files lists with the "Files" kinds selected. Code in repositories is a group
 * of its own that runs the existing grep (`GET /fs/grep`) only when asked.
 */
import { SEARCH_FILTERS, type SearchKind, type SearchResult } from "@yard/shared/contract";
import { entityKindOf } from "@yard/shared/entity";
import type { IconName } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { modKindWord } from "#lib/everything/filters.ts";
import { libraryHref } from "#lib/library/screen.svelte.ts";

/** How long typing pauses before the server is asked. */
export const SEARCH_DEBOUNCE_MS = 200;
/** Search's filters: every kind, then each group. Files is the "files" group. */
export const SEARCH_TABS: { id: string; label: string; kinds: SearchKind[] }[] = [{ id: "all", label: "All", kinds: [] }, ...SEARCH_FILTERS];
export const FILES_KINDS: SearchKind[] = SEARCH_FILTERS.find((filter) => filter.id === "files")?.kinds ?? ["file"];

/** Where a result opens. */
export function resultHref(result: Pick<SearchResult, "ref">, base: string, projectSlug: (id: string) => string | undefined = () => undefined): string {
	const at = result.ref.indexOf(":");
	const kind = result.ref.slice(0, at);
	const id = result.ref.slice(at + 1);
	switch (kind) {
		case "doc":
			return libraryHref(base, null, { doc: id });
		case "file":
			return `${base}/everything?path=${encodeURIComponent(id)}`;
		case "project": {
			const slug = projectSlug(id);
			return slug ? `${base}/c/${slug}` : `${base}/projects`;
		}
		case "task":
		case "cycle":
		case "cycle-goal":
			return `${base}/plan?ref=${encodeURIComponent(result.ref)}`;
		case "calendar-entry":
			return `${base}/calendar?ref=${encodeURIComponent(result.ref)}`;
		case "date":
			return `${base}/calendar?day=${encodeURIComponent(id)}`;
		case "conversation":
			return `${base}/inbox?c=${encodeURIComponent(id)}`;
		case "conversation-message":
			return `${base}/inbox?ref=${encodeURIComponent(result.ref)}`;
		case "monitor":
			return `${base}/monitors/${id.startsWith("flw_") ? "flows" : "cron"}/${encodeURIComponent(id)}`;
		default:
			return `${base}/everything?ref=${encodeURIComponent(result.ref)}`;
	}
}

/** The icon and word of a result's kind. */
export function resultKind(result: Pick<SearchResult, "kind">): { label: string; icon: IconName } {
	const kind = entityKindOf(result.kind);
	if (kind) return { label: kind.label, icon: kind.icon as IconName };
	// A mod's kind (`jira.issue`): the browser's registry has only Yard's own, so its word and the mods' icon.
	const word = modKindWord(result.kind);
	return word ? { label: word, icon: "puzzle" } : { label: result.kind, icon: "file" };
}

/** A snippet split at its «match» marks, for drawing the match bold. */
export function snippetParts(snippet: string | null): { text: string; match: boolean }[] {
	if (!snippet) return [];
	return snippet.split(/[«»]/).map((text, i) => ({ text, match: i % 2 === 1 })).filter((part) => part.text);
}

/** The server's results for one query and set of kinds, asked again as either changes, older requests dropped. */
export class ServerSearch {
	query = $state("");
	kinds = $state<SearchKind[]>([]);
	results = $state.raw<SearchResult[]>([]);
	cursor = $state<string | null>(null);
	searching = $state(false);
	error = $state<string | null>(null);
	/** What `results` were found for. */
	searchedFor = $state("");
	#timer: ReturnType<typeof setTimeout> | null = null;
	#request = 0;

	constructor(readonly workspaceId: () => string | null | undefined) {}

	/** Sets what to look for; the server is asked once typing pauses. */
	set(query: string, kinds: SearchKind[] = this.kinds): void {
		this.query = query;
		this.kinds = kinds;
		if (this.#timer) clearTimeout(this.#timer);
		if (!query.trim()) {
			this.#request++;
			this.results = [];
			this.cursor = null;
			this.searchedFor = "";
			this.searching = false;
			return;
		}
		this.searching = true;
		this.#timer = setTimeout(() => void this.run(), SEARCH_DEBOUNCE_MS);
	}

	/** Asks now; `more` adds the next page. */
	async run(more = false): Promise<void> {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		const ws = this.workspaceId();
		const q = this.query.trim().slice(0, 200);
		if (!ws || !q) return;
		const request = ++this.#request;
		this.searching = true;
		try {
			const kinds = this.kinds.length ? this.kinds.join(",") : undefined;
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/search", { params: { path: { ws }, query: { q, kinds, cursor: more ? (this.cursor ?? undefined) : undefined } } }));
			if (request !== this.#request) return;
			this.results = more ? [...this.results, ...found.results] : found.results;
			this.cursor = found.cursor;
			this.searchedFor = q;
			this.error = null;
		} catch (err) {
			if (request !== this.#request) return;
			this.error = (err as Error)?.message || "The search failed.";
		} finally {
			if (request === this.#request) this.searching = false;
		}
	}

	stop(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#request++;
	}
}

/** One line of code a grep found in a repository. */
export interface CodeMatch {
	path: string;
	line: number;
	text: string;
}

/** The "Code" group: the existing grep over the workspace's repositories, run only when asked. */
export class CodeSearch {
	matches = $state.raw<CodeMatch[]>([]);
	truncated = $state(false);
	searching = $state(false);
	error = $state<string | null>(null);
	searchedFor = $state("");
	#request = 0;

	constructor(readonly workspaceId: () => string | null | undefined) {}

	async run(query: string): Promise<void> {
		const ws = this.workspaceId();
		const q = query.trim().slice(0, 200);
		if (!ws || !q) return;
		const request = ++this.#request;
		this.searching = true;
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/fs/grep", { params: { path: { ws }, query: { scope: "workspace", q } } }));
			if (request !== this.#request) return;
			this.matches = found.matches.filter((match) => match.path.startsWith("repos/"));
			this.truncated = found.truncated;
			this.searchedFor = q;
			this.error = null;
		} catch (err) {
			if (request !== this.#request) return;
			this.matches = [];
			this.error = (err as { code?: string }).code === "runner_offline" ? "The computer is offline: code cannot be searched." : (err as Error)?.message || "The search failed.";
		} finally {
			if (request === this.#request) this.searching = false;
		}
	}
}
