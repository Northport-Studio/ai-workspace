/**
 * The shell's system (plan F36–F38): the org it is in, the scope (a project key or `all`), the projects to pick from,
 * the rail's and the sidebar's counts (live by the `counts` event), the saved views, the pins and the mods' slots.
 * Made by `routes/(app)/[org]/+layout.svelte` and handed to the shell's components as props; the `[scope]` layout
 * sets the scope through the context.
 */
import { getContext, setContext } from "svelte";
import { PROJECT_COLOURS, type Counts, type Project, type SavedView, type ViewApp } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";
import { OrgPins } from "#lib/state/pins.svelte.ts";
import type { ShellFrame } from "./frame.svelte.ts";
import { ModSlots } from "./mod-slots.svelte.ts";
import { PhoneChrome } from "./phone/phone.svelte.ts";
import { ALL, orgPinRow, pinShown, placeById, placeOfPath, railPlaces, type OrgPinRow, type Place, type Scope } from "./places.ts";

export interface ShellOrg {
	id: string;
	slug: string;
	name: string;
	role: string;
}

export interface ShellDeps {
	frame: ShellFrame;
	org: () => ShellOrg | null;
	userId: () => string | null;
	/** The person's orgs, for the org menu's list; absent in stories and tests. */
	orgs?: () => readonly { slug: string; name: string }[];
	/** The person signed in, for the rail's avatar; absent in stories and tests. */
	me?: () => { name: string; seed: string } | null;
	pathname: () => string;
	search: () => string;
	goto: (href: string) => void;
}

/** A row of the scope picker. */
export interface ScopeChoice {
	scope: Scope;
	name: string;
	key: string;
	/** Its colour, as Pane's label hue (`p-hue<n>`); null for All projects. */
	hue: number | null;
}

/** A project's colour as Pane's label hue: red is 1 … grey is 9. */
export const hueOf = (colour: string | null | undefined): number | null => {
	const at = (PROJECT_COLOURS as readonly string[]).indexOf(colour ?? "");
	return at < 0 ? null : at + 1;
};

/** A saved view in the sidebar: where it goes and its count. */
export interface ViewRow {
	view: SavedView;
	href: string;
	current: boolean;
}

const VIEW_APPS: readonly ViewApp[] = ["items", "inbox", "runs", "chat"];

/** How long counts wait after an event before they are read again (several events, one read). */
const REFETCH_MS = 1500;

export class ShellState {
	readonly frame: ShellFrame;
	readonly pins: OrgPins;
	readonly mods = new ModSlots();
	/** The phone shell's bars (scrolled away, the keyboard up). */
	readonly phone = new PhoneChrome();
	/** Set by the `[scope]` layout; null on an org-wide app (Inbox, Chat), which keeps the last one for its links. */
	scope = $state<Scope | null>(null);
	projects = $state.raw<Project[]>([]);
	projectsLoaded = $state(false);
	counts = $state.raw<Counts>({});
	views = $state.raw<SavedView[]>([]);
	/** The scope picker's menu is open. */
	pickerOpen = $state(false);

	readonly #deps: ShellDeps;
	#refetch: ReturnType<typeof setTimeout> | null = null;

	constructor(deps: ShellDeps) {
		this.#deps = deps;
		this.frame = deps.frame;
		this.pins = new OrgPins(() => deps.org()?.id ?? null);
	}

	get org(): ShellOrg | null {
		return this.#deps.org();
	}

	get slug(): string {
		return this.#deps.org()?.slug ?? "";
	}

	/** Where the address is: its scope and app. */
	get here(): { scope: Scope | null; app: string } | null {
		return placeOfPath(this.#deps.pathname(), this.slug);
	}

	get app(): string | null {
		return this.here?.app ?? null;
	}

	/** The scope links are made for: the page's, or (on an org-wide app) the last one used. */
	get linkScope(): Scope {
		return this.scope ?? this.frame.lastScopeOf(this.org?.id ?? "") ?? ALL;
	}

	get project(): Project | null {
		const scope = this.linkScope;
		return scope === ALL ? null : (this.projects.find((p) => p.key === scope) ?? null);
	}

	get scopes(): ScopeChoice[] {
		return [{ scope: ALL, name: "All projects", key: "", hue: null }, ...this.projects.filter((p) => p.key).map((p) => ({ scope: p.key!, name: p.name, key: p.key!, hue: hueOf(p.colour) }))];
	}

	get currentScope(): ScopeChoice {
		return this.scopes.find((s) => s.scope === this.linkScope) ?? { scope: this.linkScope, name: this.linkScope, key: this.linkScope, hue: null };
	}

	/** The rail's apps, with their counts: Yard's places less the hidden ones. */
	get rail(): Place[] {
		return railPlaces(this.frame.hiddenRail, this.frame.featuresOff);
	}

	count(app: string, view = ""): number {
		return this.counts[app]?.[view] ?? 0;
	}

	hrefOf(app: string, scope: Scope = this.linkScope): string {
		return placeById(app)?.href(scope, this.slug) ?? `/${this.slug}/${scope}`;
	}

	/** The current app at another scope (Items stays Items); an org-wide app keeps its place with the project filter. */
	scopeHref(scope: Scope): string {
		return this.hrefOf(this.app ?? "home", scope);
	}

	/** The current app's sidebar views (its built-in ones), with where they go. */
	get placeViews(): { id: string; label: string; icon: Place["icon"] | undefined; href: string; count: number; current: boolean }[] {
		const place = this.app ? placeById(this.app) : undefined;
		if (!place?.views) return [];
		const search = new URLSearchParams(this.#deps.search());
		return place.views.map((v) => {
			const href = place.href(this.linkScope, this.slug);
			if (v.path) return { id: v.id, label: v.label, icon: v.icon, href: `${href}/${v.path}`, count: 0, current: this.#deps.pathname() === `${href}/${v.path}` };
			const withQuery = v.query ? `${href}${href.includes("?") ? "&" : "?"}${v.query.slice(1)}` : href;
			return { id: v.id, label: v.label, icon: v.icon, href: withQuery, count: this.count(place.id, v.id), current: (search.get("view") ?? "") === v.id };
		});
	}

	/** Saved views shown in the sidebar: starred or pinned, of the scope's project or of all, in their order. */
	get sidebarViews(): ViewRow[] {
		const project = this.project;
		const current = new URLSearchParams(this.#deps.search()).get("view");
		return this.views
			.filter((v) => (v.starred || v.pinnedToSidebar) && (!project || v.projectId === null || v.projectId === project.id))
			.sort((a, b) => a.position - b.position)
			.map((view) => {
				const href = this.hrefOf(view.app);
				return { view, href: `${href}${href.includes("?") ? "&" : "?"}view=${view.id}`, current: current === view.id };
			});
	}

	get pinRows(): OrgPinRow[] {
		const keyOf = (id: string | null) => (id ? (this.projects.find((p) => p.id === id)?.key ?? null) : null);
		return this.pins.pins.filter(pinShown).map((pin) => orgPinRow(pin, this.slug, keyOf(pin.projectId)));
	}

	setScope(scope: Scope | null): void {
		this.scope = scope;
		if (scope && this.org) this.frame.rememberScope(this.org.id, scope);
	}

	get orgs(): readonly { slug: string; name: string }[] {
		return this.#deps.orgs?.() ?? [];
	}

	get me(): { name: string; seed: string } | null {
		return this.#deps.me?.() ?? null;
	}

	/** Navigates within the app (the rail's "More apps", page chrome). */
	goto(href: string): void {
		this.#deps.goto(href);
	}

	pickScope(scope: Scope): void {
		this.pickerOpen = false;
		const href = this.scopeHref(scope);
		// The selector shows the choice at once. An org-wide app (Inbox, Chat) has no scope in its path, so nothing else
		// would tell it; a project page's layout sets the same scope when it gets there.
		if (this.org) this.frame.rememberScope(this.org.id, scope);
		if (this.scope !== null) this.scope = scope;
		this.#deps.goto(href);
	}

	async loadProjects(): Promise<void> {
		const org = this.org;
		if (!org) return;
		try {
			const { projects } = await unwrap(api.GET("/v1/orgs/{org}/projects", { params: { path: { org: org.id } } }));
			this.projects = projects;
		} catch {
			// No projects to pick: the picker offers All projects.
		} finally {
			this.projectsLoaded = true;
		}
	}

	async loadCounts(): Promise<void> {
		const org = this.org;
		if (!org) return;
		const scope = this.linkScope;
		try {
			const res = await unwrap(api.GET("/v1/orgs/{org}/counts", { params: { path: { org: org.id }, query: { scope } } }));
			if (this.linkScope === scope) this.counts = res.counts;
		} catch {
			// A scope that is gone, or no network: the badges stay as they were.
		}
	}

	async loadViews(): Promise<void> {
		const org = this.org;
		if (!org) return;
		try {
			const res = await unwrap(api.GET("/v1/orgs/{org}/views", { params: { path: { org: org.id }, query: {} } }));
			this.views = res.views;
		} catch {
			// Saved views stay as they were.
		}
	}

	/** One `counts` event: the number, when it is about the scope shown; else the counts are read again soon. */
	applyCount(event: { scope: string; app: string; view: string; n: number }): void {
		if (event.scope === this.linkScope) this.counts = { ...this.counts, [event.app]: { ...this.counts[event.app], [event.view]: event.n } };
		else this.refetchSoon();
	}

	refetchSoon(): void {
		if (this.#refetch) return;
		this.#refetch = setTimeout(() => {
			this.#refetch = null;
			void this.loadCounts();
		}, REFETCH_MS);
	}

	/** Follows the org's `counts` and views, and the person's inbox, pins and views. Returns the stop. */
	watch(): () => void {
		const org = this.org;
		const userId = this.#deps.userId();
		if (!org) return () => {};
		const stops = [
			subscribeTopic("org", org.id, ["counts", "views.changed"], (event) => {
				if (event.name === "counts") this.applyCount(event.payload as { scope: string; app: string; view: string; n: number });
				else void this.loadViews();
			}, { onReady: () => void this.loadCounts() }),
		];
		if (userId) {
			stops.push(
				subscribeTopic("user", userId, ["inbox.entry", "inbox.thread", "views.changed"], (event) => {
					if ((event.payload as { orgId?: string }).orgId !== org.id) return;
					if (event.name === "views.changed") void this.loadViews();
					// The inbox and My items are the person's own: read again.
					else this.refetchSoon();
				}),
				this.pins.watch(userId),
			);
		}
		return () => {
			for (const stop of stops) stop();
			if (this.#refetch) clearTimeout(this.#refetch);
			this.#refetch = null;
		};
	}

	// Saved views: the sidebar's actions.

	async patchView(id: string, change: { name?: string; starred?: boolean; pinnedToSidebar?: boolean; position?: number }): Promise<void> {
		const before = this.views;
		this.views = before.map((v) => (v.id === id ? { ...v, ...change } : v));
		try {
			await unwrap(api.PATCH("/v1/views/{id}", { params: { path: { id } }, body: change }));
		} catch {
			this.views = before;
		}
	}

	/** Moves the view `id` before the `to`th of the sidebar's views, renumbering their positions. */
	async moveView(id: string, to: number): Promise<void> {
		const rows = this.sidebarViews.map((r) => r.view);
		const from = rows.findIndex((v) => v.id === id);
		if (from < 0) return;
		const [moved] = rows.splice(from, 1);
		rows.splice(to > from ? to - 1 : to, 0, moved!);
		const changed = rows.map((v, position) => ({ v, position })).filter(({ v, position }) => v.position !== position);
		this.views = this.views.map((v) => {
			const at = rows.findIndex((r) => r.id === v.id);
			return at >= 0 ? { ...v, position: at } : v;
		});
		await Promise.all(changed.filter(({ v }) => v.canEdit).map(({ v, position }) => unwrap(api.PATCH("/v1/views/{id}", { params: { path: { id: v.id } }, body: { position } })).catch(() => null)));
	}

	async duplicateView(view: SavedView): Promise<void> {
		const org = this.org;
		if (!org) return;
		await unwrap(api.POST("/v1/orgs/{org}/views", { params: { path: { org: org.id } }, body: { name: `${view.name} copy`.slice(0, 80), app: view.app, layout: view.layout, query: view.query, projectId: view.projectId, builtIn: view.builtIn, starred: true } }))
			.then(() => this.loadViews())
			.catch(() => null);
	}

	/** Shares a view with the scope's project: a project view, a copy of it. */
	async shareView(view: SavedView): Promise<void> {
		const org = this.org;
		const project = this.project ?? this.projects.find((p) => p.id === view.projectId) ?? null;
		if (!org || !project) return;
		await unwrap(api.POST("/v1/orgs/{org}/views", { params: { path: { org: org.id } }, body: { name: view.name, app: view.app, layout: view.layout, query: view.query, ownerKind: "project", projectId: project.id, builtIn: view.builtIn, pinnedToSidebar: true } }))
			.then(() => this.loadViews())
			.catch(() => null);
	}

	async deleteView(id: string): Promise<void> {
		const before = this.views;
		this.views = before.filter((v) => v.id !== id);
		try {
			await unwrap(api.DELETE("/v1/views/{id}", { params: { path: { id } } }));
		} catch {
			this.views = before;
		}
	}

	/** Whether an app has saved views at all (Items, Inbox, Runs, Chat). */
	static hasViews(app: string | null): app is ViewApp {
		return !!app && (VIEW_APPS as readonly string[]).includes(app);
	}
}

const SHELL = Symbol("shell");

export const setShellState = (shell: ShellState): ShellState => setContext(SHELL, shell);

/** The shell of the page, or null outside the shell. */
export const getShellState = (): ShellState | null => getContext<ShellState | undefined>(SHELL) ?? null;
