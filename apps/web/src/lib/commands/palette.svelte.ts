/**
 * The global palette (F40): one palette, six modes, drawn by `PaletteHost.svelte` on Pane's Palette (and its
 * FileFinder for files).
 *
 *   search    ⌘K       everything: commands, projects, and the org's objects (`GET /v1/orgs/{org}/search`)
 *   projects  ⌘P       switch the project in view (the `[scope]` of the address)
 *   commands  ⌘⇧P  >   the registry's commands that can run here, with their keys
 *   files     ⌘O       files of the project in view, as the file finder
 *   people        @    people and agents
 *   items         #    items (`SHED-41`)
 *
 * A prefix typed in search mode switches mode (`>`, `@`, `#`); Backspace on an empty query goes back. Other parts of
 * the page add rows through `addSource` (the workspace's own palette does, `CommandPalette.attach` in `lib/palette/`).
 * Ranking is `lib/palette/rank.ts`'s fuzzy score.
 */
import { getContext, setContext, untrack } from "svelte";
import type { ObjectSearchHit, Project } from "@yard/shared/contract";
import type { FileFinderGroup, IconName, PaletteItem, PaletteScope } from "@yard/shared/ui";
import { fuzzyScore } from "#lib/palette/rank.ts";
import { kindIcon, objectHref } from "#lib/shell/chip/objects.ts";
import { hrefAtScope, placeOfPath } from "#lib/shell/places.ts";
import type { CommandRegistry } from "./registry.svelte.ts";

export type PaletteMode = "search" | "projects" | "commands" | "files" | "people" | "items";

/** The scope chips, in Tab order; `prefix` is what typed in search mode switches to it. */
export const PALETTE_SCOPES: (PaletteScope & { key: Exclude<PaletteMode, "search">; prefix?: string; placeholder: string })[] = [
	{ key: "commands", label: "Commands", prefix: ">", placeholder: "Run a command" },
	{ key: "projects", label: "Projects", placeholder: "Switch to a project" },
	{ key: "files", label: "Files", placeholder: "Go to a file by name" },
	{ key: "people", label: "People", prefix: "@", placeholder: "Find a person or agent" },
	{ key: "items", label: "Items", prefix: "#", placeholder: "Find an item by title or key" },
];

/** What each mode asks the search for. */
const MODE_KINDS: Partial<Record<PaletteMode, string>> = { files: "file", people: "person,agent", items: "item" };
const KIND_GROUP: Record<string, string> = { item: "Items", doc: "Docs", file: "Files", person: "People", agent: "People", run: "Runs", automation: "Automations", message: "Messages", conversation: "Chats", prototype: "Prototypes", canvas: "Canvases", photo: "Photos", album: "Photos", app: "Apps", repo: "Code" };

export const SEARCH_DEBOUNCE_MS = 120;
export const RECENT_MAX = 8;
const COMMANDS_IN_SEARCH = 6;
const PROJECTS_IN_SEARCH = 4;

/** A row another part of the page adds. */
export interface SourceRow extends Omit<PaletteItem, "id"> {
	id: string;
	run: (opts: { newTab: boolean }) => void;
}

/** Rows from elsewhere (the workspace palette): told what is typed, listed in search mode under their own groups. */
export interface PaletteSource {
	id: string;
	/** The palette opened (the source may load its lists). */
	opened?: () => void;
	/** Called with the query as it changes (the source may search). */
	query?: (q: string) => void;
	rows: () => SourceRow[];
}

export interface PaletteContext {
	org: string | null;
	/** The project in view (its key), or null on `all` and org pages. */
	project: string | null;
	/** The address now, to swap its scope. */
	path: string;
}

export interface PaletteDeps {
	registry: CommandRegistry;
	search: (org: string, q: string, opts: { kinds?: string; project?: string; limit?: number }) => Promise<ObjectSearchHit[]>;
	projects: (org: string) => Promise<Project[]>;
	goto: (href: string, opts: { newTab: boolean }) => void;
	storage?: Pick<Storage, "getItem" | "setItem"> | null;
	/** Seen when an object is opened from the palette (the chip cache primes on it). */
	onHits?: (org: string, hits: ObjectSearchHit[]) => void;
	debounce?: number;
}

/** `/acme/SHED/items/SHED-4` with scope `MOON`: `/acme/MOON/items` (the same app; `places.ts`). Elsewhere: that scope's Home. */
export function scopeHref(path: string, org: string, scope: string): string {
	const at = placeOfPath(path.split("?")[0]!, org);
	return hrefAtScope(at?.app ?? "home", scope, org);
}

/** Fuzzy score of a row on its words, or null. */
const score = (q: string, ...words: (string | null | undefined)[]): number | null => {
	if (!q) return 0;
	let best: number | null = null;
	for (const w of words) {
		if (!w) continue;
		const s = fuzzyScore(w, q);
		if (s !== null && (best === null || s > best)) best = s;
	}
	return best;
};

function ranked<T>(list: T[], q: string, words: (t: T) => (string | null | undefined)[], limit = Infinity): T[] {
	if (!q) return list.slice(0, limit);
	return list
		.map((t) => ({ t, s: score(q, ...words(t)) }))
		.filter((r): r is { t: T; s: number } => r.s !== null)
		.sort((a, b) => b.s - a.s)
		.slice(0, limit)
		.map((r) => r.t);
}

type Action = (opts: { newTab: boolean }) => void;

export class GlobalPalette {
	open = $state(false);
	mode = $state<PaletteMode>("search");
	query = $state("");
	context = $state.raw<PaletteContext>({ org: null, project: null, path: "/" });
	/** The search's answer for what is typed now. */
	hits = $state.raw<ObjectSearchHit[]>([]);
	loading = $state(false);
	#projects = $state.raw<Project[] | null>(null);
	#sources = $state.raw<PaletteSource[]>([]);
	#recent = $state.raw<ObjectSearchHit[]>([]);
	#timer: ReturnType<typeof setTimeout> | undefined;
	#ask = 0;
	readonly #deps: PaletteDeps;

	constructor(deps: PaletteDeps) {
		this.#deps = deps;
	}

	get scopes(): PaletteScope[] {
		return PALETTE_SCOPES.filter((s) => (s.key === "files" ? !!this.context.project : s.key === "commands" || !!this.context.org));
	}
	get placeholder(): string {
		return PALETTE_SCOPES.find((s) => s.key === this.mode)?.placeholder ?? (this.context.org ? "Search everything, or type > @ #" : "Type a command");
	}

	/** Opens in `mode` (⌘K, ⌘P, ⌘⇧P, ⌘O); the same key again closes it. */
	toggle(mode: PaletteMode = "search"): void {
		if (untrack(() => this.open) && untrack(() => this.mode) === mode) return this.close();
		this.show(mode);
	}

	show(mode: PaletteMode = "search", query = ""): void {
		this.mode = mode;
		this.query = query;
		this.hits = [];
		this.open = true;
		this.#recent = this.#readRecent();
		for (const s of untrack(() => this.#sources)) s.opened?.();
		this.#tell(query);
		this.#load();
	}

	close(): void {
		clearTimeout(this.#timer);
		this.#ask++;
		this.open = false;
		this.loading = false;
	}

	/** What is typed: a prefix in search mode switches mode. */
	setQuery(q: string): void {
		if (untrack(() => this.mode) === "search") {
			const to = PALETTE_SCOPES.find((s) => s.prefix && q.startsWith(s.prefix));
			if (to && this.scopes.some((s) => s.key === to.key)) {
				this.mode = to.key;
				q = q.slice(to.prefix!.length);
			}
		}
		this.query = q;
		this.#tell(q);
		this.#load();
	}

	/** A scope chip (Tab), or none (Backspace on an empty query). */
	setScope(key: string | null): void {
		this.mode = (key as PaletteMode | null) ?? "search";
		this.hits = [];
		this.#load();
	}

	addSource(source: PaletteSource): () => void {
		this.#sources = [...untrack(() => this.#sources), source];
		return () => (this.#sources = untrack(() => this.#sources).filter((s) => s !== source));
	}

	// ── Rows ────────────────────────────────────────────────────────

	/** The rows as the palette draws them, with what each does (by id). */
	get #rows(): { item: PaletteItem; run: Action }[] {
		const q = this.query.trim();
		switch (this.mode) {
			case "commands":
				return this.#commandRows(q);
			case "projects":
				return this.#projectRows(q);
			case "people":
			case "items":
			case "files":
				return this.#hitRows(this.hits);
			default: {
				const rows = [...this.#commandRows(q, COMMANDS_IN_SEARCH, "Commands"), ...this.#sourceRows(), ...(q ? this.#projectRows(q, PROJECTS_IN_SEARCH) : [])];
				if (!q) return [...this.#hitRows(this.#recent, "Recent"), ...rows];
				return [...rows, ...this.#hitRows(this.hits)];
			}
		}
	}

	readonly #view = $derived.by(() => this.#rows);
	get items(): PaletteItem[] {
		return this.#view.map((r) => r.item);
	}

	/** Files mode, as the file finder draws it. */
	get groups(): FileFinderGroup[] {
		if (this.mode !== "files" || !this.hits.length) return [];
		return [{ id: "files", title: this.context.project ? `Files in ${this.context.project}` : "Files", hits: this.hits.map((h) => ({ id: `obj:${h.id}`, name: h.title ?? h.path?.split("/").pop() ?? h.refId, dir: h.path?.includes("/") ? h.path.slice(0, h.path.lastIndexOf("/")) : undefined, icon: "file" as IconName })) }];
	}

	/** Runs the row (`newTab`: ⌘↵, open beside). */
	select(id: string, opts: { newTab: boolean } = { newTab: false }): void {
		const row = this.#view.find((r) => r.item.id === id);
		if (!row) return;
		this.close();
		row.run(opts);
	}

	#commandRows(q: string, limit = Infinity, group?: string): { item: PaletteItem; run: Action }[] {
		const reg = this.#deps.registry;
		const list = reg.runnable.filter((c) => c.id !== `palette.${this.mode}`);
		return ranked(list, q, (c) => [c.title, c.keywords, c.group], limit).map((c) => ({
			item: { id: `cmd:${c.id}`, label: c.title, icon: c.icon ?? "command", shortcut: reg.keysOf(c.id), group: group ?? c.group },
			run: () => void reg.run(c.id),
		}));
	}

	#projectRows(q: string, limit = Infinity): { item: PaletteItem; run: Action }[] {
		const org = this.context.org;
		if (!org) return [];
		const list = (this.#projects ?? []).filter((p) => p.key);
		const rows: { key: string; name: string; here: boolean }[] = ranked(list, q, (p) => [p.name, p.key, p.slug], limit).map((p) => ({ key: p.key!, name: p.name, here: p.key === this.context.project }));
		if (!q) rows.unshift({ key: "all", name: "All projects", here: this.context.project === null });
		return rows.map((p) => ({
			item: { id: `proj:${p.key}`, label: p.name, icon: p.key === "all" ? "layers" : "folder", type: p.here ? "Current" : p.key === "all" ? undefined : p.key, group: "Projects" },
			run: (opts) => this.#deps.goto(scopeHref(this.context.path, org, p.key), opts),
		}));
	}

	#hitRows(hits: ObjectSearchHit[], group?: string): { item: PaletteItem; run: Action }[] {
		const org = this.context.org;
		if (!org) return [];
		return hits.map((h) => ({
			item: { id: `obj:${h.id}`, label: h.title ?? h.key ?? h.path ?? h.refId, icon: kindIcon(h.kind), type: [h.key, h.projectKey].filter(Boolean).join(" · ") || undefined, group: group ?? KIND_GROUP[h.kind] ?? "Everything" },
			run: (opts) => {
				this.#remember(h);
				this.#deps.goto(objectHref(org, h), opts);
			},
		}));
	}

	#sourceRows(): { item: PaletteItem; run: Action }[] {
		return this.#sources.flatMap((s) => s.rows().map(({ run, ...item }) => ({ item: { ...item, id: `src:${s.id}:${item.id}` }, run })));
	}

	// ── Loading ─────────────────────────────────────────────────────

	#tell(q: string): void {
		for (const s of untrack(() => this.#sources)) s.query?.(q);
	}

	#load(): void {
		const { org, project } = untrack(() => this.context);
		const mode = untrack(() => this.mode);
		const q = untrack(() => this.query).trim();
		clearTimeout(this.#timer);
		const ask = ++this.#ask;
		if (org && (mode === "projects" || mode === "search") && untrack(() => this.#projects) === null) {
			this.#projects = [];
			this.#deps.projects(org).then(
				(list) => (this.#projects = list),
				() => (this.#projects = null),
			);
		}
		const kinds = MODE_KINDS[mode];
		const wants = !!org && (mode === "search" ? q.length > 0 : !!kinds);
		if (!wants) {
			this.hits = [];
			this.loading = false;
			return;
		}
		this.loading = true;
		this.#timer = setTimeout(() => {
			this.#deps.search(org!, q, { kinds, project: mode === "files" ? (project ?? undefined) : undefined, limit: mode === "search" ? 20 : 40 }).then(
				(hits) => {
					if (ask !== this.#ask) return;
					this.hits = hits;
					this.loading = false;
					this.#deps.onHits?.(org!, hits);
				},
				() => {
					if (ask !== this.#ask) return;
					this.hits = [];
					this.loading = false;
				},
			);
		}, this.#deps.debounce ?? SEARCH_DEBOUNCE_MS);
	}

	/** Forget the projects (the org changed, or one was made). */
	refreshProjects(): void {
		this.#projects = null;
	}

	#recentKey(): string | null {
		const org = untrack(() => this.context).org;
		return org ? `yard:palette-recent:${org}` : null;
	}

	#readRecent(): ObjectSearchHit[] {
		const key = this.#recentKey();
		if (!key || !this.#deps.storage) return [];
		try {
			const list = JSON.parse(this.#deps.storage.getItem(key) ?? "[]") as unknown;
			return Array.isArray(list) ? list.filter((h): h is ObjectSearchHit => !!h && typeof h === "object" && typeof (h as ObjectSearchHit).id === "string" && typeof (h as ObjectSearchHit).kind === "string").slice(0, RECENT_MAX) : [];
		} catch {
			return [];
		}
	}

	#remember(hit: ObjectSearchHit): void {
		const key = this.#recentKey();
		const list = [hit, ...this.#readRecent().filter((h) => h.id !== hit.id)].slice(0, RECENT_MAX);
		this.#recent = list;
		try {
			if (key) this.#deps.storage?.setItem(key, JSON.stringify(list));
		} catch {
			// Storage off: no recent list.
		}
	}
}

const PALETTE_KEY = Symbol("global-palette");
/** The root layout hands its palette to the parts below it that add rows (the older palettes' bridge). */
export function setGlobalPalette(palette: GlobalPalette): GlobalPalette {
	return setContext(PALETTE_KEY, palette);
}
/** The palette the root layout set. */
export function globalPalette(): GlobalPalette {
	const palette = getContext<GlobalPalette | undefined>(PALETTE_KEY);
	if (!palette) throw new Error("No global palette: the root layout sets one with setGlobalPalette.");
	return palette;
}
