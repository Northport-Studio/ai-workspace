import { getContext, setContext } from "svelte";
import type { NavMenuAction, NavMenuGroup, NavMenuItem } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { OrgSummary } from "#lib/state/auth.svelte.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { errorText, ROLE_LABEL } from "#lib/state/nav.ts";
import { RunnersState } from "#lib/state/runners.svelte.ts";
import { BucketsState } from "#lib/state/buckets.svelte.ts";
import { ACCOUNT_SECTIONS, SETTINGS_SECTIONS, type AccountSection } from "#lib/state/settings-sections.ts";
import { handOver, type WorkspaceDto, type WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { WorkspacesState } from "#lib/state/workspaces.svelte.ts";
import { GROUP_HEADING, GroupOrder, groupProjects, nextStep, projectGroup, projectStatus } from "./project-groups.ts";

/** The top bar's menus: the two switchers, then the level's own (Runners, Settings; Projects, Files). */
export type MenuName = "org" | "workspace" | "runners" | "settings" | "projects" | "files";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const matches = (query: string, ...text: (string | null | undefined)[]) => {
	const q = query.trim().toLowerCase();
	return !q || text.some((t) => t?.toLowerCase().includes(q));
};

/** A project of some workspace that waits for someone: an answer or a review. */
export interface NeedsYouRow {
	workspace: WorkspaceDto;
	project: ContainerDto;
	/** "Answer the agent in …", "Review …". */
	action: string;
	href: string;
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
	projectsLoaded = $state(false);
	/** The organisation hovered in the switcher: its workspaces show at the right until the panel closes. Null shows this organisation's. */
	preview = $state<{ id: string; slug: string } | null>(null);
	/** Workspaces of the organisations previewed, by organisation id. */
	previewWorkspaces = $state.raw<Record<string, WorkspaceDto[]>>({});
	previewError = $state<string | null>(null);
	#previewSeq = 0;
	/** Keeps "Needs you" in a steady order while projects settle (see `GroupOrder`). */
	#order = new GroupOrder();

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

	/** Reads the open projects of every ready workspace (the existing per-workspace list), for "Needs you". */
	async loadProjects(): Promise<void> {
		const ready = this.workspaces.workspaces.filter((ws) => ws.status === "ready" && ws.containerCount > 0).slice(0, 30);
		const entries = await Promise.all(
			ready.map(async (ws) => {
				try {
					const { containers } = await unwrap(api.GET("/v1/workspaces/{ws}/containers", { params: { path: { ws: ws.id } } }));
					return [ws.id, containers as ContainerDto[]] as const;
				} catch {
					return [ws.id, this.projects[ws.id] ?? []] as const;
				}
			}),
		);
		this.projects = Object.fromEntries(entries);
		this.projectsLoaded = true;
	}

	/** Projects waiting for an answer or a review, across the organisation's workspaces. */
	get needsYou(): NeedsYouRow[] {
		const rows: NeedsYouRow[] = [];
		for (const ws of this.workspaces.workspaces) {
			for (const project of this.projects[ws.id] ?? []) {
				const group = projectGroup(project);
				if (group !== "needs_you" && group !== "review") continue;
				const step = nextStep(project);
				const action = group === "review" ? `Review ${project.title}` : `${step} in ${project.title}`;
				rows.push({ workspace: ws, project, action, href: `/${this.orgSlug()}/w/${ws.slug}/c/${project.slug}` });
			}
		}
		return rows.sort((a, b) => (projectGroup(a.project) === "needs_you" ? 0 : 1) - (projectGroup(b.project) === "needs_you" ? 0 : 1) || this.#order.since(b.project).localeCompare(this.#order.since(a.project)));
	}

	/** How many projects of one workspace wait for someone. */
	needsYouIn(workspaceId: string): number {
		return (this.projects[workspaceId] ?? []).filter((p) => projectGroup(p) === "needs_you").length;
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
		return this.needsYou.filter((row) => projectGroup(row.project) === "needs_you").length;
	}

	// ── Organisation menus ─────────────────────────────────────────────────

	/** The organisation's runners; each opens its settings dialog over the page on screen (`settingsHref`). */
	runnerGroups(settingsHref: (runnerId: string) => string): NavMenuGroup[] {
		const query = this.queries.runners;
		const items: NavMenuItem[] = this.runners.runners
			.filter((r) => matches(query, r.name))
			.map((r) => ({
				id: r.id,
				name: r.name,
				href: settingsHref(r.id),
				status: r.online ? { label: "Online", tone: "ok" as const } : { label: "Offline", tone: "danger" as const },
				detail: plural(r.workspaceCount, "workspace"),
				meta: r.capabilities ? `${r.capabilities.cpus} CPU, ${Math.round(r.capabilities.memBytes / 2 ** 30)} GB${r.capabilities.gpu.length ? `, ${r.capabilities.gpu.length} GPU` : ""}` : "Waiting for its first connection",
			}));
		return [{ items }];
	}

	/** Each organisation section is a section of its settings dialog, opened over the page on screen (`orgHref`); `openSection` is the one that is open. */
	settingsGroups(admin: boolean, openSection: string | null, orgHref: (section: string) => string, accountHref: (tab: AccountSection) => string): NavMenuGroup[] {
		const query = this.queries.settings;
		const org: NavMenuItem[] = SETTINGS_SECTIONS.filter((s) => (!s.admin || admin) && matches(query, s.label)).map((s) => ({ id: `org:${s.id}`, name: s.label, href: orgHref(s.id), icon: "gear" as const, current: s.id === openSection }));
		// Each account section is a tab of the account dialog, opened over the page on screen.
		const account: NavMenuItem[] = ACCOUNT_SECTIONS.filter((s) => matches(query, s.label, ...(s.id === "appearance" ? ["theme", "text size"] : []))).map((s) => ({
			id: `account:${s.id}`,
			name: s.label,
			href: accountHref(s.id),
			icon: s.id === "appearance" ? ("sun" as const) : ("user" as const),
		}));
		return [
			{ heading: "Organisation", items: org },
			{ heading: "Your account", items: account },
		];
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
