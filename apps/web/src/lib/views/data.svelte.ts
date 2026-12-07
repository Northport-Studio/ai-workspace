/**
 * A view's data in one slot: each source it declares, loaded and kept live by the workspace channel's
 * `entity.changed` (and, for a `kv:` source, `mod.kv.changed`: on the person's own channel for a member's value, the
 * workspace's for the project's, the org's for the org's), with the slot's context (`$entity`, `$project`, `$me`), the
 * person's picks (`prefs.*`) and the selection. What the renderer reads is `scope`.
 */
import { applyQuery, bindArgs, queryParams, type Scope, type ViewDataSource, type ViewDef, type ViewQuery } from "@yard/shared/view";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { auth } from "#lib/state/auth.svelte.ts";

export interface ViewContext {
	entity?: unknown;
	project?: unknown;
	me?: { id: string; name: string } | null;
}

/** Runs a data source that is an action (`{ action, with }`); the view system passes the same runner its buttons use. */
export type DataActionRunner = (action: string, args: Record<string, unknown>) => Promise<unknown>;

const PREFS_KEY = (workspaceId: string, view: string) => `yard:view-prefs:${workspaceId}:${view}`;

/** Where a view's picks are kept beyond this browser: a mod's per-member key–value cache. */
export interface PrefsStore {
	read: () => Promise<Record<string, unknown> | null>;
	write: (prefs: Record<string, unknown>) => Promise<void>;
	/** A value the mod keeps under `kv` (written by its `kv` steps), for a `kv:` source. */
	kv?: (key: string, scope: "member" | "project" | "org") => Promise<unknown>;
	/** The mod whose cache this is: its `mod.kv.changed` events read the view's `kv:` sources again. */
	mod?: string;
}

interface KvChanged {
	modId?: string;
	key?: string;
	scope?: string;
	projectId?: string | null;
}

const idOf = (value: unknown): string | undefined => {
	if (typeof value === "string") return value;
	const id = (value as { id?: unknown } | null | undefined)?.id;
	return typeof id === "string" ? id : undefined;
};

export class ViewData {
	values = $state.raw<Record<string, unknown>>({});
	loading = $state(true);
	error = $state<string | null>(null);
	prefs = $state.raw<Record<string, unknown>>({});
	/** Selected row ids, by the data name they come from. */
	selection = $state.raw<Record<string, string[]>>({});
	#off: (() => void) | null = null;
	#offKv: (() => void)[] = [];
	#reading = 0;
	#timer: ReturnType<typeof setTimeout> | null = null;
	#keep: ReturnType<typeof setTimeout> | null = null;

	constructor(
		readonly workspaceId: string,
		readonly view: ViewDef,
		readonly context: () => ViewContext,
		readonly runAction?: DataActionRunner,
		readonly prefsStore?: PrefsStore,
	) {
		this.prefs = this.#readPrefs();
		// The kept picks (another device, another visit) win over this browser's copy once they arrive.
		void prefsStore
			?.read()
			.then((kept) => {
				if (!kept || JSON.stringify(kept) === JSON.stringify(this.prefs)) return;
				this.prefs = { ...this.prefs, ...kept };
				this.#soon();
			})
			.catch(() => undefined);
		const kinds = this.#kinds();
		this.#off = hub.subscribe(
			`ws:${workspaceId}`,
			(event) => {
				if (event.name === "mod.kv.changed") return this.#kvChanged(event.payload as KvChanged);
				if (event.name !== "entity.changed") return;
				const kind = (event.payload as { kind?: string }).kind;
				if (!kind || kinds.has("*") || kinds.has(kind)) this.#soon();
			},
			{ onReady: () => void this.load() },
		);
		this.#followKv();
		void this.load();
	}

	destroy(): void {
		this.#off?.();
		this.#off = null;
		for (const off of this.#offKv) off();
		this.#offKv = [];
		if (this.#timer) clearTimeout(this.#timer);
	}

	/** What expressions and bindings read. */
	get scope(): Scope {
		const ctx = this.context();
		const selected = Object.entries(this.selection).flatMap(([source, ids]) => {
			const rows = this.values[source];
			return Array.isArray(rows) ? rows.filter((row) => ids.includes(String((row as { id?: unknown }).id))) : [];
		});
		const prefs = this.prefs;
		const base = { prefs, $prefs: prefs, $entity: ctx.entity ?? null, $project: ctx.project ?? null, $me: ctx.me ?? null };
		// A query bound to a pref (`where: { "Status.state": "$prefs.status" }`) narrows at once, before it reads again.
		const values = Object.fromEntries(Object.entries(this.values).map(([name, rows]) => {
			const src = this.view.data[name];
			return [name, Array.isArray(rows) && src && "query" in src ? applyQuery(rows, { where: src.query.where }, base) : rows];
		}));
		return { ...values, ...base, $selection: selected };
	}

	select(source: string, ids: string[]): void {
		this.selection = { ...this.selection, [source]: ids };
	}

	/** An input, toggle or filter changed `prefs.<name>` (or a kv source): kept for this person, and the data reads again. */
	bind(name: string, value: unknown): void {
		const key = name.replace(/^prefs\./, "");
		this.prefs = { ...this.prefs, [key]: value };
		try {
			localStorage.setItem(PREFS_KEY(this.workspaceId, this.view.id ?? this.view.title), JSON.stringify(this.prefs));
		} catch {
			// Private windows: the pick lasts until the page closes.
		}
		if (this.prefsStore) {
			if (this.#keep) clearTimeout(this.#keep);
			const prefs = this.prefs;
			this.#keep = setTimeout(() => void this.prefsStore!.write(prefs).catch(() => undefined), 400);
		}
		if (Object.values(this.view.data).some((src) => JSON.stringify(src).includes("prefs."))) this.#soon();
	}

	async load(): Promise<void> {
		const reading = ++this.#reading;
		const scope = this.scope;
		try {
			const entries = await Promise.all(Object.entries(this.view.data).map(async ([name, src]) => [name, await this.#read(src, scope)] as const));
			if (reading !== this.#reading) return;
			this.values = Object.fromEntries(entries);
			this.error = null;
		} catch (err) {
			if (reading !== this.#reading) return;
			this.error = (err as Error).message || "Try again in a moment.";
		} finally {
			if (reading === this.#reading) this.loading = false;
		}
	}

	async #read(src: ViewDataSource, scope: Scope): Promise<unknown> {
		if ("value" in src) return src.value;
		if ("query" in src) return this.#query(src.query, scope);
		if ("entity" in src) {
			const ref = bindArgs({ id: src.entity }, scope).id;
			if (!ref) return null;
			const id = typeof ref === "string" ? ref : (ref as { id?: string }).id;
			if (!id) return ref;
			return unwrap(api.GET("/v1/workspaces/{ws}/entities/{entity}", { params: { path: { ws: this.workspaceId, entity: id } } }));
		}
		if ("kv" in src) {
			// The mod's kept value first (what its actions wrote); the person's pick or the default when there is none.
			const kept = this.prefsStore?.kv ? await this.prefsStore.kv(src.kv, src.scope ?? "member").catch(() => null) : null;
			return kept ?? this.prefs[src.kv] ?? src.default ?? null;
		}
		if (this.runAction) return this.runAction(src.action, bindArgs(src.with, scope));
		return null;
	}

	async #query(query: ViewQuery, scope: Scope): Promise<unknown[]> {
		const params = queryParams(query, scope);
		const result = await unwrap(
			api.GET("/v1/workspaces/{ws}/entities", {
				params: {
					path: { ws: this.workspaceId },
					query: { kind: params.get("kind") ?? undefined, has: params.get("has") ?? undefined, where: params.get("where") ?? undefined, q: params.get("q") ?? undefined, limit: Number(params.get("limit") ?? 100) },
				},
			}),
		);
		return applyQuery(result.entities, query, scope);
	}

	/** The `kv:` sources, each with its scope. */
	#kvSources(): { key: string; scope: string }[] {
		return Object.values(this.view.data).flatMap((src) => ("kv" in src ? [{ key: src.kv, scope: src.scope ?? "member" }] : []));
	}

	/** A member's values change on the person's own channel, the org's on the org's; the project's come on the workspace's (above). */
	#followKv(): void {
		const sources = this.#kvSources();
		if (!this.prefsStore?.mod || sources.length === 0) return;
		const on = (event: { name: string; payload: unknown }) => event.name === "mod.kv.changed" && this.#kvChanged(event.payload as KvChanged);
		const me = idOf(this.context().me) ?? auth.user?.id;
		if (me && sources.some((s) => s.scope === "member")) this.#offKv.push(hub.subscribe(`user:${me}`, on));
		if (sources.some((s) => s.scope === "org")) {
			void unwrap(api.GET("/v1/workspaces/{ws}", { params: { path: { ws: this.workspaceId } } }))
				.then((ws) => {
					if (this.#off) this.#offKv.push(hub.subscribe(`org:${ws.orgId}`, on));
				})
				.catch(() => undefined);
		}
	}

	#kvChanged(change: KvChanged): void {
		if (!this.prefsStore?.mod || change.modId !== this.prefsStore.mod) return;
		// Another project's value of the same key is not this view's.
		if (change.scope === "project" && change.projectId && change.projectId !== idOf(this.context().project)) return;
		if (this.#kvSources().some((s) => s.key === change.key && s.scope === change.scope)) this.#soon();
	}

	#kinds(): Set<string> {
		const kinds = new Set<string>();
		for (const src of Object.values(this.view.data)) {
			if ("query" in src) kinds.add(src.query.kind ?? "*");
			else if ("entity" in src) kinds.add("*");
		}
		return kinds;
	}

	#readPrefs(): Record<string, unknown> {
		const defaults = Object.fromEntries(Object.entries(this.view.data).flatMap(([, src]) => ("kv" in src && src.default !== undefined ? [[src.kv, src.default]] : [])));
		try {
			const raw = localStorage.getItem(PREFS_KEY(this.workspaceId, this.view.id ?? this.view.title));
			return { ...defaults, ...(raw ? (JSON.parse(raw) as Record<string, unknown>) : {}) };
		} catch {
			return defaults;
		}
	}

	/** Many changes in a row read once. */
	#soon(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.load(), 150);
	}
}
