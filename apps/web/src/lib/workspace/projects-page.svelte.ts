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
import { descendants, projectLines, projectTree, type ProjectNode } from "./project-tree.ts";
import { Selection } from "./selection.svelte.ts";
import { relativeTime } from "./time.ts";

export type ProjectsShow = "open" | "mine" | "closed";
export type ProjectsGroupBy = "state" | "repo" | "parent" | "none";

/**
 * The page's groups, top to bottom: what needs you, what is at work, what is ready to review, what waits to be shipped,
 * what is merged, the stopped ones, the drafts. Which group a row is in, and the word it reads, is `pageState`'s.
 */
export const PAGE_GROUPS: { id: PageGroup; label: string; tone: StatusTone; icon: IconName }[] = [
	{ id: "needs_you", label: "Needs you", tone: "warn", icon: "circle-alert" },
	{ id: "running", label: "Working", tone: "ok", icon: "loader-circle" },
	{ id: "review", label: "Ready to review", tone: "ok", icon: "circle-check" },
	{ id: "ship", label: "Ready to ship", tone: "ok", icon: "upload" },
	{ id: "merge", label: "Ready to merge", tone: "ok", icon: "git-pull-request" },
	{ id: "merged", label: "Merged", tone: "ok", icon: "git-merge" },
	{ id: "stopped", label: "Stopped", tone: "neutral", icon: "pause" },
	{ id: "drafts", label: "Draft", tone: "neutral", icon: "circle" },
];
export const GROUP_BY_LABEL: Record<ProjectsGroupBy, string> = { state: "Group: state", repo: "Group: repository", parent: "Group: parent", none: "Group: none" };

/**
 * How a row sits in the table's tree of sub-projects: how deep, the parent's title when the parent is listed elsewhere
 * (another group, or filtered out), and whether it folds sub-projects under it (with how many).
 */
export interface ProjectRowLine {
	depth: number;
	/** The parent's title, as a muted prefix ("Security review ›"), when the row is not under it here. */
	prefix: string | null;
	/** Its sub-projects in this group: shown (`open`) or folded. Null without any. */
	fold: "open" | "folded" | null;
	count: number;
}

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
	/** Parents whose sub-projects the person folded on this page (they are shown by default). */
	foldedParents = $state<string[]>([]);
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

	/** Each group's rows, unnested: which projects are in which group. */
	readonly #flatGroups = $derived.by<ProjectRowGroup[]>(() => {
		const found = this.found;
		if (this.groupBy === "none" || this.show === "closed") return [{ id: "all", label: "All", tone: "neutral", items: found }];
		if (this.groupBy === "repo") {
			const names = [...new Set(found.map((c) => repoOf(c) ?? "No repository"))].sort();
			return names.map((name) => ({ id: `repo:${name}`, label: name, tone: "neutral" as const, icon: "book-marked" as const, items: found.filter((c) => (repoOf(c) ?? "No repository") === name) }));
		}
		if (this.groupBy === "parent") {
			// Each project with sub-projects is a group of itself and everything under it; the others are listed after.
			const roots = projectTree(found);
			const families = roots.filter((node) => node.children.length > 0);
			const lone = roots.filter((node) => node.children.length === 0).map((node) => node.item);
			return [
				...families.map((node) => ({ id: `parent:${node.item.id}`, label: node.item.title || node.item.slug, tone: "neutral" as const, icon: "layers" as const, items: [node.item, ...descendants(node)] })),
				...(lone.length ? [{ id: "parent:none", label: "No sub-projects", tone: "neutral" as const, items: lone }] : []),
			];
		}
		return PAGE_GROUPS.map((group) => ({ id: group.id as string, label: group.label, tone: group.tone, icon: group.icon, items: found.filter((c) => pageState(c).group === group.id) })).filter((group) => group.items.length > 0);
	});

	/**
	 * The groups as the table shows them: in each, a project's sub-projects of the same group are under it, indented,
	 * unless the person folded them; a sub-project whose parent is elsewhere is at the top with the parent's title.
	 */
	readonly #nested = $derived.by(() => {
		const lines = new Map<string, ProjectRowLine>();
		const titleOf = new Map([...this.containers, ...this.closed].map((c) => [c.id, c.title || c.slug]));
		const groups = this.#flatGroups.map((group) => {
			const shown = projectLines(projectTree(group.items), (node) => !this.foldedParents.includes(node.item.id));
			const ids = new Set(group.items.map((c) => c.id));
			for (const line of shown) {
				const parentId = line.item.parentId ?? null;
				const hasKids = group.items.some((c) => c.parentId === line.item.id);
				lines.set(line.item.id, { depth: line.depth, prefix: line.depth === 0 && parentId && !ids.has(parentId) ? (titleOf.get(parentId) ?? null) : null, fold: hasKids ? (line.open ? "open" : "folded") : null, count: line.count });
			}
			return { ...group, items: shown.map((line) => line.item) };
		});
		return { groups, lines };
	});

	readonly groups = $derived(this.#nested.groups);

	/** Where a row sits in the tree (depth, parent prefix, fold). */
	lineOf(container: ContainerDto): ProjectRowLine {
		return this.#nested.lines.get(container.id) ?? { depth: 0, prefix: null, fold: null, count: 0 };
	}

	/** Folds a parent's sub-projects on this page, or unfolds them. */
	foldParent(id: string): void {
		this.foldedParents = this.foldedParents.includes(id) ? this.foldedParents.filter((one) => one !== id) : [...this.foldedParents, id];
	}

	/** The open sub-projects (at every level) of the selected projects that are not selected yet. */
	readonly unpickedChildren = $derived.by(() => {
		const picked = new Set(this.picked.map((c) => c.id));
		const tree = projectTree(this.containers);
		const under = (nodes: ProjectNode<ContainerDto>[]): ContainerDto[] => nodes.flatMap((node) => (picked.has(node.item.id) ? descendants(node) : under(node.children)));
		return [...new Set(under(tree))].filter((c) => !picked.has(c.id));
	});

	/** "Select sub-projects": adds every open sub-project of the selected projects to the selection. */
	selectChildren(): void {
		const more = this.unpickedChildren.map((c) => c.id);
		if (more.length) this.selection.replace([...this.selection.ids, ...more]);
	}

	/** A press on the bar: "Select sub-projects" here, every other action is `ProjectBulk`'s. */
	act(id: string): void {
		if (id === "children") this.selectChildren();
		else this.bulk.ask(id, this.picked);
	}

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
		const children = this.unpickedChildren.length;
		const select: SelectionAction[] = children ? [{ id: "children", label: `Select ${children === 1 ? "1 sub-project" : `${children} sub-projects`}`, short: "Sub-projects", icon: "layers", tone: "ghost", data: { "data-select-sub-projects": String(children) } }] : [];
		return [...select, ...actions.map((action): SelectionAction => {
			const n = action.count ?? 0;
			if (action.id === "review") return { ...action, short: "Review", icon: "eye", keep: true };
			if (action.id === "queue") return { ...action, label: `Merge ${n}`, short: "Merge", icon: "git-merge", keep: !reviews };
			if (action.id === "close") return { ...action, label: `Close ${n}`, short: "Close", icon: "archive", keep: !reviews };
			return { ...action, more: true };
		})];
	});

	get running(): string | null {
		return this.bulk.running ?? (this.#session.containerState?.busy?.startsWith("queue:") ? "queue" : null);
	}
}
