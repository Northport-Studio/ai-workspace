/**
 * The entity search (`GET /entities/search`): one search over every entity with a `Title`, which the palette merges
 * under its own rows, the Search page lists with its kind filters, and Files and Everything look inside with. Where a
 * result opens is its kind's (`entityHref`); results are asked again when an entity changes (`entity.changed`).
 */
import type { SearchResult } from "@yard/shared/contract";
import { ENTITY_SEARCH_FILTERS, entityKindOf } from "@yard/shared/entity";
import type { IconName } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { modKindWord } from "#lib/everything/filters.ts";
import { hub } from "#lib/realtime/hub.ts";

/** How long typing pauses before the server is asked. */
export const SEARCH_DEBOUNCE_MS = 200;
/** How long changes settle before the shown results are asked again. */
const CHANGED_MS = 400;
/** The kinds Files lists: the "files" group of Search's filters. */
export const FILES_KINDS: string[] = ENTITY_SEARCH_FILTERS.find((filter) => filter.id === "files")?.kinds ?? ["file"];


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

/**
 * The entity search's results for one query and set of kinds, asked again as either changes, older requests dropped.
 * While something is searched for it listens for `entity.changed` (the workspace's, and the user's own for what only
 * they may find) and asks again, so a renamed project or a monitor gone late shows as it now is.
 */
export class EntitySearch {
	query = $state("");
	kinds = $state<string[]>([]);
	results = $state.raw<SearchResult[]>([]);
	cursor = $state<string | null>(null);
	searching = $state(false);
	error = $state<string | null>(null);
	/** What `results` were found for. */
	searchedFor = $state("");
	#timer: ReturnType<typeof setTimeout> | null = null;
	#request = 0;
	#off: (() => void) | null = null;
	#listening: string | null = null;

	constructor(
		readonly workspaceId: () => string | null | undefined,
		readonly userId: () => string | null | undefined = () => null,
	) {}

	/** Sets what to look for; the server is asked once typing pauses. */
	set(query: string, kinds: string[] = this.kinds): void {
		this.query = query;
		this.kinds = kinds;
		if (this.#timer) clearTimeout(this.#timer);
		if (!query.trim()) {
			this.#request++;
			this.results = [];
			this.cursor = null;
			this.searchedFor = "";
			this.searching = false;
			this.#unlisten();
			return;
		}
		this.searching = true;
		this.#listen();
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
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/entities/search", { params: { path: { ws }, query: { q, kinds, cursor: more ? (this.cursor ?? undefined) : undefined } } }));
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
		this.#unlisten();
	}

	#listen(): void {
		const ws = this.workspaceId();
		if (!ws || this.#listening === ws) return;
		this.#unlisten();
		this.#listening = ws;
		const on = (event: { name: string }) => {
			if (event.name !== "entity.changed" || !this.searchedFor) return;
			// A first page is asked again; pages already added stay until the next query.
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = setTimeout(() => void this.run(), CHANGED_MS);
		};
		const userId = this.userId();
		const offs = [hub.subscribe(`ws:${ws}`, on), ...(userId ? [hub.subscribe(`user:${userId}`, on)] : [])];
		this.#off = () => offs.forEach((off) => off());
	}

	#unlisten(): void {
		this.#off?.();
		this.#off = null;
		this.#listening = null;
	}
}
