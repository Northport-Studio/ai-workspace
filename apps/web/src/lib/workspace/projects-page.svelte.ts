/**
 * The Projects page's table: every open project grouped by what it needs (or by repository, or not at all), found by
 * name, narrowed to the person's own or to an agent or a repository, and the closed ones behind their chip. Picking
 * several, and what the bar does to them, is `ProjectBulk`'s (the same actions the sidebar's selection had). One per page.
 */
import type { IconName, SelectionAction, StatusTone } from "@yard/shared/ui";
import { auth } from "#lib/state/auth.svelte.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { bulkActions, ProjectBulk } from "./project-bulk.svelte.ts";
import { projectState } from "./project-card.ts";
import { pageState, type PageGroup } from "./project-groups.ts";
import { Selection } from "./selection.svelte.ts";
import { relativeTime } from "./time.ts";

export type ProjectsShow = "open" | "mine" | "closed";
export type ProjectsGroupBy = "state" | "repo" | "none";

/**
 * The page's groups, top to bottom: what needs you, what is at work, what is ready to review, what waits to be shipped,
 * what is merged, the stopped ones, the drafts. Which group a row is in, and the word it reads, is `pageState`'s.
 */
export const PAGE_GROUPS: { id: PageGroup; label: string; tone: StatusTone; icon: IconName }[] = [
	{ id: "needs_you", label: "Needs you", tone: "warn", icon: "alert" },
	{ id: "running", label: "Working", tone: "ok", icon: "loader" },
	{ id: "review", label: "Ready to review", tone: "ok", icon: "check-circle" },
	{ id: "ship", label: "Ready to ship", tone: "ok", icon: "upload" },
	{ id: "merged", label: "Merged", tone: "ok", icon: "merge" },
	{ id: "stopped", label: "Stopped", tone: "neutral", icon: "pause" },
	{ id: "drafts", label: "Draft", tone: "neutral", icon: "circle" },
];
export const GROUP_BY_LABEL: Record<ProjectsGroupBy, string> = { state: "Group: state", repo: "Group: repository", none: "Group: none" };

/** A group of rows as the table shows it. */
export interface ProjectRowGroup {
	id: string;
	label: string;
	tone: StatusTone;
	icon?: IconName;
	items: ContainerDto[];
}

/** The repository a project works in, by name: the first of its worktrees, else the first it reads. */
export function repoOf(container: ContainerDto): string | null {
	const repo = container.repos.find((r) => r.mode === "worktree" && !r.worktreeRemoved) ?? container.repos[0];
	return repo ? (repo.fullName.split("/").pop() ?? repo.slug) : null;
}

/** When, as a list's last cell says it: "4m ago", "yesterday", then the day ("Oct 30"), with the year only when it is not this one. */
export function shortWhen(iso: string | null | undefined, now = Date.now()): string {
	const said = relativeTime(iso, now);
	if (!iso || !said.match(/\d{4}/)) return said;
	const at = new Date(iso);
	return at.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(at.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) });
}

export function agentOf(container: ContainerDto): string {
	return projectState(container).agent ?? "Not picked";
}

export class ProjectsPage {
	query = $state("");
	show = $state<ProjectsShow>("open");
	groupBy = $state<ProjectsGroupBy>("state");
	/** Narrowed to one agent or one repository; null for all. */
	agent = $state<string | null>(null);
	repo = $state<string | null>(null);
	/** Newest first (the default), or oldest first. */
	sort = $state<"desc" | "asc">("desc");
	/** Groups whose rows are folded past the first few (drafts): "Show 10 more drafts" unfolds them. */
	unfolded = $state<string[]>([]);
	readonly selection = new Selection();
	readonly bulk: ProjectBulk;

	#session: WorkspaceSession;

	constructor(session: WorkspaceSession) {
		this.#session = session;
		this.bulk = new ProjectBulk(session, this.selection);
	}

	get containers(): ContainerDto[] {
		return this.#session.containers;
	}

	get closed(): ContainerDto[] {
		return this.#session.containerState?.closed ?? [];
	}

	readonly mine = $derived.by(() => {
		const me = auth.user?.id ?? null;
		return this.containers.filter((container) => !!me && container.createdBy?.id === me);
	});

	/** The agents and repositories the Filter menu offers. */
	readonly agents = $derived([...new Set(this.containers.map(agentOf))].sort());
	readonly repos = $derived([...new Set(this.containers.map(repoOf).filter((name): name is string => !!name))].sort());

	readonly found = $derived.by<ContainerDto[]>(() => {
		const needle = this.query.trim().toLowerCase();
		const list = this.show === "closed" ? this.closed : this.show === "mine" ? this.mine : this.containers;
		const dir = this.sort === "desc" ? -1 : 1;
		return list
			.filter((c) => !needle || `${c.title} ${c.slug} ${c.repos.map((r) => r.branch).join(" ")}`.toLowerCase().includes(needle))
			.filter((c) => (!this.agent || agentOf(c) === this.agent) && (!this.repo || repoOf(c) === this.repo))
			.sort((a, b) => dir * (this.show === "closed" ? (a.closedAt ?? "").localeCompare(b.closedAt ?? "") : a.updatedAt.localeCompare(b.updatedAt)) || a.id.localeCompare(b.id));
	});

	readonly groups = $derived.by<ProjectRowGroup[]>(() => {
		const found = this.found;
		if (this.groupBy === "none" || this.show === "closed") return [{ id: "all", label: "All", tone: "neutral", items: found }];
		if (this.groupBy === "repo") {
			const names = [...new Set(found.map((c) => repoOf(c) ?? "No repository"))].sort();
			return names.map((name) => ({ id: `repo:${name}`, label: name, tone: "neutral" as const, icon: "repo" as const, items: found.filter((c) => (repoOf(c) ?? "No repository") === name) }));
		}
		return PAGE_GROUPS.map((group) => ({ id: group.id as string, label: group.label, tone: group.tone, icon: group.icon, items: found.filter((c) => pageState(c).group === group.id) })).filter((group) => group.items.length > 0);
	});

	/** The rows as they are shown, which a Shift-click range follows. */
	readonly order = $derived(this.groups.flatMap((group) => group.items.map((c) => c.id)));
	readonly picked = $derived(this.selection.ordered(this.order).map((id) => this.found.find((c) => c.id === id)!).filter(Boolean));

	/** A group's box: every row selected, some, or none. */
	groupState(group: ProjectRowGroup): boolean | "mixed" {
		const n = group.items.filter((c) => this.selection.has(c.id)).length;
		return n === 0 ? false : n === group.items.length ? true : "mixed";
	}

	toggleGroup(group: ProjectRowGroup): void {
		const ids = group.items.map((c) => c.id);
		const all = this.groupState(group) === true;
		const kept = this.selection.ids.filter((id) => !ids.includes(id));
		this.selection.replace(all ? kept : [...kept, ...ids]);
	}

	pick(container: ContainerDto, range: boolean): void {
		if (range) this.selection.range(this.order, container.id);
		else this.selection.toggle(container.id);
	}

	/** Keeps the selection to what is listed. Called from a component's effect. */
	sync(): void {
		this.selection.prune(this.show === "closed" ? [] : this.order);
	}

	setShow(show: ProjectsShow): void {
		this.show = show;
		this.selection.clear();
		// Read again on opening: a project closed while this tab was not listening is listed too.
		if (show === "closed") void this.#session.containerState?.loadClosed();
	}

	/**
	 * The bar's buttons: what `bulkActions` offers (queue for merge, push, open PRs, start, stop, close), in the bar's
	 * words. Review (projects ready for one), Merge and Close stay on the bar; the rest are in More. On a phone, Review
	 * is the bar's one action when it is there, else Merge and Close stay.
	 */
	readonly actions = $derived.by<SelectionAction[]>(() => {
		if (!this.#session.canEdit) return [];
		const actions = bulkActions(this.picked);
		const reviews = actions.some((action) => action.id === "review");
		return actions.map((action): SelectionAction => {
			const n = action.count ?? 0;
			if (action.id === "review") return { ...action, short: "Review", icon: "eye", keep: true };
			if (action.id === "queue") return { ...action, label: `Merge ${n}`, short: "Merge", icon: "merge", keep: !reviews };
			if (action.id === "close") return { ...action, label: `Close ${n}`, short: "Close", icon: "archive", keep: !reviews };
			return { ...action, more: true };
		});
	});

	get running(): string | null {
		return this.bulk.running ?? (this.#session.containerState?.busy?.startsWith("queue:") ? "queue" : null);
	}
}
