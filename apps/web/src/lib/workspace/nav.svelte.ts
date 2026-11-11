import { getContext, setContext } from "svelte";
import type { NavMenuAction, NavMenuGroup, NavMenuItem } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { OrgSummary } from "#lib/state/auth.svelte.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { errorText, ROLE_LABEL } from "#lib/format/nav.ts";
import { RunnersState } from "#lib/state/runners.svelte.ts";
import { BucketsState } from "#lib/state/buckets.svelte.ts";
import { handOver, type WorkspaceDto, type WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { WorkspacesState } from "#lib/state/workspaces.svelte.ts";
import type { GoalDto } from "#lib/state/goals.svelte.ts";
import type { HomeListRow } from "@yard/shared/ui";
import { needsYouEntries, sortNeedsYou, waitsOnYou } from "./home-lists.ts";

/** The top bar's menus: the breadcrumb's two switchers, Settings, and the menus of a level (Runners; Projects, Files). */
export type MenuName = "org" | "workspace" | "runners" | "settings" | "projects" | "files";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const matches = (query: string, ...text: (string | null | undefined)[]) => {
	const q = query.trim().toLowerCase();
	return !q || text.some((t) => t?.toLowerCase().includes(q));
};

/** Something of some workspace that waits for someone, as Home lists it: a question, a spec or a goal to decide, a review. */
export interface NeedsYouRow {
	workspace: WorkspaceDto;
	/** Home's row for it (`home-lists.ts`): its icon, name, link, state and one action. */
	row: HomeListRow;
	at: string;
}

/**
 * The top bar of the organisation and workspace pages: which menu is open (one at a time), what is typed in each
 * menu's search, the organisation's workspaces and runners, the projects that need you across workspaces,
 * and the "New workspace" dialog. The layout owns one.
 */
export class WorkspaceNav {
	/** The menu that is open. One at a time. */
	menu = $state<MenuName | null>(null);
	/** The phone's "Menu" panel. */
	mobileOpen = $state(false);
	queries = $state<Record<MenuName, string>>({ org: "", workspace: "", runners: "", settings: "", projects: "", files: "" });
	/** "New workspace…" was chosen: the dialog is open. */
	newOpen = $state(false);
	creating = $state(false);
	createError = $state<string | null>(null);
	/** Open projects of every workspace, read when the "All workspaces" menu or the home page needs them. */
	projects = $state.raw<Record<string, ContainerDto[]>>({});
	/** Open goals of every workspace, read with the projects: a goal waiting for a decision needs you too. */
	goals = $state.raw<Record<string, GoalDto[]>>({});
	projectsLoaded = $state(false);
	/** The organisation hovered in the switcher: its workspaces show at the right until the panel closes. Null shows this organisation's. */
	preview = $state<{ id: string; slug: string } | null>(null);
	/** Workspaces of the organisations previewed, by organisation id. */
	previewWorkspaces = $state.raw<Record<string, WorkspaceDto[]>>({});
	previewError = $state<string | null>(null);
	#previewSeq = 0;


	readonly workspaces: WorkspacesState;
	readonly runners: RunnersState;
	/** Buckets a new workspace can be made in. */
	readonly buckets: BucketsState;

	constructor(
		private readonly orgId: () => string | undefined,
		private readonly orgSlug: () => string,
	) {
		this.workspaces = new WorkspacesState(orgId);
		this.runners = new RunnersState(orgId);
		this.buckets = new BucketsState(() => {
			const id = orgId();
			return id ? { kind: "org", orgId: id } : null;
		});
	}

	toggle(menu: MenuName, open: boolean): void {
		if (menu === "workspace") this.preview = null;
		if (!open) {
			if (this.menu === menu) this.menu = null;
			return;
		}
		this.menu = menu;
		this.mobileOpen = false;
		this.queries[menu] = "";
		// What the organization's channel does not announce (an agent starting somewhere) is read on opening.
		if (menu === "workspace") {
			void this.workspaces.load();
			void this.loadProjects();
		}
		if (menu === "runners") void this.runners.load();
	}

	setQuery(menu: MenuName, query: string): void {
		this.queries[menu] = query;
	}

	/** Reads the open projects and goals of every ready workspace (the existing per-workspace lists), for "Needs you". */
	async loadProjects(): Promise<void> {
		const ready = this.workspaces.workspaces.filter((ws) => ws.status === "ready").slice(0, 30);
		const entries = await Promise.all(
			ready.map(async (ws) => {
				const [containers, goals] = await Promise.all([
					ws.containerCount > 0
						? unwrap(api.GET("/v1/workspaces/{ws}/containers", { params: { path: { ws: ws.id } } })).then(
								(read) => read.containers as ContainerDto[],
								() => this.projects[ws.id] ?? [],
							)
						: Promise.resolve([] as ContainerDto[]),
					unwrap(api.GET("/v1/workspaces/{ws}/goals", { params: { path: { ws: ws.id } } })).then(
						(read) => read.goals,
						() => this.goals[ws.id] ?? [],
					),
				]);
				return { id: ws.id, containers, goals };
			}),
		);
		this.projects = Object.fromEntries(entries.map((e) => [e.id, e.containers]));
		this.goals = Object.fromEntries(entries.map((e) => [e.id, e.goals]));
		this.projectsLoaded = true;
	}

	/** One workspace's rows of Needs you, as its Home lists them. */
	#needsYouOf(ws: WorkspaceDto): NeedsYouRow[] {
		const base = `/${this.orgSlug()}/w/${ws.slug}`;
		// Each row is a link here: its action's button goes to `row.href`.
		// A goal's address as `goalHref` (nav-items) makes it, without that module's editor weight on the organisation's page.
		const goal = (id: string) => `${base}/g/${encodeURIComponent(id)}`;
		return needsYouEntries(this.projects[ws.id] ?? [], this.goals[ws.id] ?? [], { project: (slug) => `${base}/c/${slug}`, goal }, () => {}).map(({ at, ...row }) => ({ workspace: ws, row, at }));
	}

	/** Everything that waits for someone across the organisation's workspaces: the same rows as each workspace's Home. */
	get needsYou(): NeedsYouRow[] {
		return sortNeedsYou(this.workspaces.workspaces.flatMap((ws) => this.#needsYouOf(ws)), (entry) => entry.row.status);
	}

	/** How many things of one workspace wait for an answer or a decision (not those only ready to review). */
	needsYouIn(workspaceId: string): number {
		const ws = this.workspaces.workspaces.find((w) => w.id === workspaceId);
		return ws ? this.#needsYouOf(ws).filter((entry) => waitsOnYou(entry.row)).length : 0;
	}

	/**
	 * Shows another organisation's workspaces in the switcher without going there; null (or this organisation) goes
	 * back to its own. Each organisation's list is read again on every preview, and shown at once when it was read before.
	 */
	async previewOrg(org: { id: string; slug: string } | null): Promise<void> {
		if (!org || org.id === this.orgId()) {
			this.preview = null;
			return;
		}
		if (this.preview?.id === org.id) return;
		this.preview = org;
		this.previewError = null;
		const seq = ++this.#previewSeq;
		try {
			const { workspaces } = await unwrap(api.GET("/v1/orgs/{org}/workspaces", { params: { path: { org: org.id } } }));
			this.previewWorkspaces = { ...this.previewWorkspaces, [org.id]: workspaces };
		} catch (err) {
			if (seq === this.#previewSeq) this.previewError = errorText(err);
		}
	}

	/** The previewed organisation's workspaces have been read. */
	get previewLoaded(): boolean {
		return !this.preview || this.preview.id in this.previewWorkspaces || this.previewError !== null;
	}

	// ── The switchers ──────────────────────────────────────────────────────

	orgGroups(orgs: OrgSummary[], current: { id: string; name: string } | null): NavMenuGroup[] {
		const query = this.queries.org;
		const items: NavMenuItem[] = orgs
			.filter((org) => matches(query, org.name, org.slug))
			.map((org) => ({ id: org.id, name: org.id === current?.id ? current.name : org.name, href: `/${org.slug}`, detail: ROLE_LABEL[org.role as keyof typeof ROLE_LABEL] ?? undefined, current: org.id === current?.id }));
		return [{ items }];
	}

	/** `settingsHref` opens the organisation's settings dialog over the page on screen. */
	orgActions(admin: boolean, settingsHref: string): NavMenuAction[] {
		return [...(admin ? [{ id: "settings", label: "Organisation settings", href: settingsHref, icon: "gear" as const }] : []), { id: "new-org", label: "New organisation", href: "/setup", icon: "plus" as const }];
	}

	/** A workspace as a card: its status, projects and repository, its runner. */
	workspaceItem(ws: WorkspaceDto, currentId: string | null, orgSlug = this.orgSlug()): NavMenuItem {
		const needs = this.needsYouIn(ws.id);
		const status =
			ws.status === "provisioning"
				? { label: "Setting up", tone: "info" as const }
				: ws.status === "error"
					? { label: "Setup failed", tone: "danger" as const }
					: needs > 0
						? { label: "Needs you", tone: "warn" as const }
						: ws.agentWorking
							? { label: "Working", tone: "info" as const }
							: ws.runner?.online
								? { label: "Ready", tone: "ok" as const }
								: { label: "Runner offline", tone: "neutral" as const };
		return {
			id: ws.id,
			name: ws.name,
			href: `/${orgSlug}/w/${ws.slug}`,
			status,
			detail: `${plural(ws.containerCount, "active project")}, ${plural(ws.repoCount, "repository", "repositories")}`,
			meta: ws.runner ? `Runner ${ws.runner.name}` : "No runner",
			current: ws.id === currentId,
		};
	}

	workspaceGroups(currentId: string | null, current?: WorkspaceDto): NavMenuGroup[] {
		const query = this.queries.workspace;
		const preview = this.preview;
		if (preview) {
			const items = (this.previewWorkspaces[preview.id] ?? []).filter((ws) => matches(query, ws.name, ws.slug, ws.runner?.name)).map((ws) => this.workspaceItem(ws, null, preview.slug));
			return [{ items }];
		}
		const list = current && !this.workspaces.workspaces.some((ws) => ws.id === current.id) ? [current, ...this.workspaces.workspaces] : this.workspaces.workspaces;
		const items = list.filter((ws) => matches(query, ws.name, ws.slug, ws.runner?.name)).map((ws) => this.workspaceItem(ws.id === current?.id ? current : ws, currentId));
		return [{ items }];
	}

	workspaceMenuActions(canCreate: boolean): NavMenuAction[] {
		return [...(canCreate ? [{ id: "new", label: "New workspace", icon: "plus" as const }] : []), { id: "all", label: "All workspaces", href: `/${this.orgSlug()}`, icon: "grid" as const }];
	}

	/** Projects that need you across the organisation: the count on "All workspaces". */
	get needsYouCount(): number {
		return this.needsYou.filter((entry) => waitsOnYou(entry.row)).length;
	}

	openNew(): void {
		this.menu = null;
		this.createError = null;
		this.newOpen = true;
		void this.buckets.load();
	}

	/** Creates a workspace from the dialog. Resolves to where it opens, or null with `createError` set. */
	async create(name: string, runnerId: string, useGpu: boolean, storageBucketId: string | null = null): Promise<string | null> {
		this.creating = true;
		this.createError = null;
		try {
			const created = await this.workspaces.create(name, runnerId, useGpu, storageBucketId);
			this.newOpen = false;
			handOver(this.orgSlug(), created);
			return `/${this.orgSlug()}/w/${created.slug}`;
		} catch (err) {
			this.createError = errorText(err);
			return null;
		} finally {
			this.creating = false;
		}
	}
}

const KEY = Symbol("org-nav");

/** The organisation layout's top bar state, for its pages (the home page reads "Needs you" from it). */
export function provideOrgNav(nav: WorkspaceNav): WorkspaceNav {
	setContext(KEY, nav);
	return nav;
}

export function getOrgNav(): WorkspaceNav | undefined {
	return getContext<WorkspaceNav | undefined>(KEY);
}
