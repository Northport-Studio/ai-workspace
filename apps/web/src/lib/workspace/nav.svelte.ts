import { getContext, setContext } from "svelte";
import type { NavMenuAction, NavMenuGroup, NavMenuItem } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { OrgSummary } from "#lib/state/auth.svelte.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { HostersState } from "#lib/state/hosters.svelte.ts";
import { errorText, ROLE_LABEL } from "#lib/state/nav.ts";
import { RunnersState } from "#lib/state/runners.svelte.ts";
import { BucketsState } from "#lib/state/buckets.svelte.ts";
import { ACCOUNT_SECTIONS, SETTINGS_SECTIONS } from "#lib/state/settings-sections.ts";
import { handOver, type WorkspaceDto, type WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { WorkspacesState } from "#lib/state/workspaces.svelte.ts";
import { GROUP_HEADING, groupProjects, nextStep, projectGroup, projectStatus } from "./project-groups.ts";

/** The top bar's menus: the two switchers, then the level's own (Runners, Hosters, Settings; Board, Projects, Files). */
export type MenuName = "org" | "workspace" | "runners" | "hosters" | "settings" | "board" | "projects" | "files";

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
 * menu's search, the organisation's workspaces, runners and hosters, the projects that need you across workspaces,
 * and the "New workspace" dialog. The layout owns one.
 */
export class WorkspaceNav {
	/** The menu that is open. One at a time. */
	menu = $state<MenuName | null>(null);
	/** The phone's "Menu" panel. */
	mobileOpen = $state(false);
	queries = $state<Record<MenuName, string>>({ org: "", workspace: "", runners: "", hosters: "", settings: "", board: "", projects: "", files: "" });
	/** "New workspace…" was chosen: the dialog is open. */
	newOpen = $state(false);
	creating = $state(false);
	createError = $state<string | null>(null);
	/** Open projects of every workspace, read when the "All workspaces" menu or the home page needs them. */
	projects = $state.raw<Record<string, ContainerDto[]>>({});
	projectsLoaded = $state(false);

	readonly workspaces: WorkspacesState;
	readonly runners: RunnersState;
	readonly hosters: HostersState;
	/** Buckets a new workspace can be made in. */
	readonly buckets: BucketsState;

	constructor(
		orgId: () => string | undefined,
		private readonly orgSlug: () => string,
	) {
		this.workspaces = new WorkspacesState(orgId);
		this.runners = new RunnersState(orgId);
		this.hosters = new HostersState(orgId);
		this.buckets = new BucketsState(() => {
			const id = orgId();
			return id ? { kind: "org", orgId: id } : null;
		});
	}

	toggle(menu: MenuName, open: boolean): void {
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
		if (menu === "hosters") void this.hosters.load();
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
		return rows.sort((a, b) => (projectGroup(a.project) === "needs_you" ? 0 : 1) - (projectGroup(b.project) === "needs_you" ? 0 : 1) || b.project.updatedAt.localeCompare(a.project.updatedAt));
	}

	/** How many projects of one workspace wait for someone. */
	needsYouIn(workspaceId: string): number {
		return (this.projects[workspaceId] ?? []).filter((p) => projectGroup(p) === "needs_you").length;
	}

	// ── The switchers ──────────────────────────────────────────────────────

	orgGroups(orgs: OrgSummary[], current: { id: string; name: string } | null): NavMenuGroup[] {
		const query = this.queries.org;
		const items: NavMenuItem[] = orgs
			.filter((org) => matches(query, org.name, org.slug))
			.map((org) => ({ id: org.id, name: org.id === current?.id ? current.name : org.name, href: `/${org.slug}`, detail: ROLE_LABEL[org.role as keyof typeof ROLE_LABEL] ?? undefined, current: org.id === current?.id }));
		return [{ items }];
	}

	orgActions(admin: boolean): NavMenuAction[] {
		return [...(admin ? [{ id: "settings", label: "Organisation settings", href: `/${this.orgSlug()}/settings`, icon: "gear" as const }] : []), { id: "new-org", label: "Create organisation", href: "/setup", icon: "plus" as const }];
	}

	/** A workspace as a card: its status, projects and repository, its runner. */
	workspaceItem(ws: WorkspaceDto, currentId: string | null): NavMenuItem {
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
			href: `/${this.orgSlug()}/w/${ws.slug}`,
			status,
			detail: `${plural(ws.containerCount, "project")}, ${plural(ws.repoCount, "repository", "repositories")}`,
			meta: ws.runner ? `Runner ${ws.runner.name}` : "No runner",
			current: ws.id === currentId,
		};
	}

	workspaceGroups(currentId: string | null, current?: WorkspaceDto): NavMenuGroup[] {
		const query = this.queries.workspace;
		const list = current && !this.workspaces.workspaces.some((ws) => ws.id === current.id) ? [current, ...this.workspaces.workspaces] : this.workspaces.workspaces;
		const items = list.filter((ws) => matches(query, ws.name, ws.slug, ws.runner?.name)).map((ws) => this.workspaceItem(ws.id === current?.id ? current : ws, currentId));
		return [{ items }];
	}

	workspaceMenuActions(canCreate: boolean): NavMenuAction[] {
		return [...(canCreate ? [{ id: "new", label: "Create workspace", icon: "plus" as const }] : []), { id: "all", label: "All workspaces", href: `/${this.orgSlug()}`, icon: "grid" as const }];
	}

	/** Projects that need you across the organisation: the count on "All workspaces". */
	get needsYouCount(): number {
		return this.needsYou.filter((row) => projectGroup(row.project) === "needs_you").length;
	}

	// ── Organisation menus ─────────────────────────────────────────────────

	runnerGroups(): NavMenuGroup[] {
		const query = this.queries.runners;
		const items: NavMenuItem[] = this.runners.runners
			.filter((r) => matches(query, r.name))
			.map((r) => ({
				id: r.id,
				name: r.name,
				href: `/${this.orgSlug()}/runners#${r.id}`,
				status: r.online ? { label: "Online", tone: "ok" as const } : { label: "Offline", tone: "danger" as const },
				detail: plural(r.workspaceCount, "workspace"),
				meta: r.capabilities ? `${r.capabilities.cpus} CPU, ${Math.round(r.capabilities.memBytes / 2 ** 30)} GB${r.capabilities.gpu.length ? `, ${r.capabilities.gpu.length} GPU` : ""}` : "Waiting for its first connection",
			}));
		return [{ items }];
	}

	hosterGroups(): NavMenuGroup[] {
		const query = this.queries.hosters;
		const items: NavMenuItem[] = this.hosters.hosters
			.filter((h) => matches(query, h.name))
			.map((h) => ({ id: h.id, name: h.name, href: `/${this.orgSlug()}/hosters#${h.id}`, status: h.online ? { label: "Online", tone: "ok" as const } : { label: "Offline", tone: "danger" as const } }));
		return [{ items }];
	}

	settingsGroups(admin: boolean, currentPath: string): NavMenuGroup[] {
		const query = this.queries.settings;
		const org: NavMenuItem[] = SETTINGS_SECTIONS.filter((s) => (!s.admin || admin) && matches(query, s.label)).map((s) => {
			const href = `/${this.orgSlug()}/settings/${s.id}`;
			return { id: `org:${s.id}`, name: s.label, href, icon: "gear" as const, current: currentPath.startsWith(href) };
		});
		const account: NavMenuItem[] = ACCOUNT_SECTIONS.filter((s) => matches(query, s.label)).map((s) => ({ id: `account:${s.id}`, name: s.label, href: s.path, icon: "user" as const, current: currentPath === s.path }));
		return [
			{ heading: "Organisation", items: org },
			{ heading: "Your account", items: [...account, ...(matches(query, "Appearance", "theme", "text size") ? [{ id: "account:appearance", name: "Appearance", href: "/account/appearance", icon: "sun" as const, current: currentPath === "/account/appearance" }] : [])] },
		];
	}

	// ── Workspace menus ────────────────────────────────────────────────────

	boardGroups(session: WorkspaceSession, boardHref: (sheetId: string | null) => string): NavMenuGroup[] {
		const query = this.queries.board;
		const sheets = session.sheets?.items ?? [];
		const items: NavMenuItem[] = sheets
			.filter((sheet) => matches(query, sheet.name))
			.map((sheet) => ({
				id: sheet.id ?? "main",
				name: sheet.name,
				href: boardHref(sheet.id),
				icon: sheet.access === "restricted" ? ("lock" as const) : ("board" as const),
				detail: sheet.access === "restricted" ? "Private: only the people it is shared with" : "Everyone in the workspace",
				meta: sheet.createdBy ? `Made by ${sheet.createdBy.name}` : undefined,
				current: session.sheetId === sheet.id,
			}));
		if (!sheets.length && matches(query, "Board")) items.push({ id: "main", name: "Board", href: boardHref(null), icon: "board", current: true });
		return [{ items }];
	}

	projectMenuGroups(session: WorkspaceSession, base: string, currentSlug: string | null): NavMenuGroup[] {
		const query = this.queries.projects;
		const list = session.containers.filter((c) => matches(query, c.title, c.slug, ...c.repos.map((r) => r.branch)));
		return groupProjects(list).map(({ group, items }) => ({
			heading: GROUP_HEADING[group],
			items: items.map((c) => {
				const status = projectStatus(c);
				const repo = c.repos[0];
				const diff = c.additions || c.deletions ? `+${c.additions} −${c.deletions}` : "";
				return {
					id: c.id,
					name: c.title,
					href: `${base}/c/${c.slug}`,
					status: { label: status.label, tone: status.tone },
					detail: nextStep(c),
					meta: [repo?.branch, repo?.pr ? `#${repo.pr.number}` : null, diff].filter(Boolean).join(", ") || undefined,
					mono: true,
					current: c.slug === currentSlug,
				};
			}),
		}));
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
