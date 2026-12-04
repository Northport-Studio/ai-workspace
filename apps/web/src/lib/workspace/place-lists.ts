/**
 * The sections of the list beside the rail, place by place, from rows the sidebar already builds: Work's projects by
 * what they wait for, the Library's kinds cut to a few rows (or filtered), Home's "Needs you", Live's monitors.
 * Pure, so the grouping is tested without a page.
 */
import { AGENT_CATALOG } from "@yard/shared/contract";
import type { NavDoc, NavKindSection, StatusTone } from "@yard/shared/ui";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { projectGroup, projectStatus, nextStep, type ProjectGroup } from "./project-groups.ts";
import { relativeTime } from "./time.ts";

const AGENT: Record<string, string> = { claude: "Claude", codex: "Codex", cursor: "Cursor", fake: "Test agent" };

/** The agent a project runs, in words: "Claude". */
export const agentOf = (container: Pick<ContainerDto, "agent">): string => (container.agent?.provider ? (AGENT[container.agent.provider] ?? AGENT_CATALOG.find((one) => one.provider === container.agent!.provider)?.name ?? container.agent.provider) : "Agent");

/** The second line of a project's row, by what it waits for. */
export function projectDetail(container: ContainerDto, now = Date.now()): string {
	const group = projectGroup(container);
	if (group === "needs_you") return [nextStep(container), container.createdBy?.name].filter(Boolean).join(" · ");
	if (group === "running") return [agentOf(container), relativeTime(container.updatedAt, now)].filter(Boolean).join(" · ");
	return projectStatus(container).label;
}

/** Work's sections, in the sidebar's order (Drafts right under Needs you); empty ones are left out. */
const WORK: { id: NavKindSection["id"]; group: ProjectGroup; label: string; dot?: StatusTone }[] = [
	{ id: "needs_you", group: "needs_you", label: "Needs you" },
	{ id: "drafts", group: "drafts", label: "Drafts" },
	{ id: "working", group: "running", label: "Working", dot: "info" },
	{ id: "ready", group: "review", label: "Ready to merge" },
];

/**
 * Work's list: the open projects (`rows`, each with its container) grouped by what they wait for. `folded` says which
 * sections the person folded.
 */
export function workSections(rows: readonly { row: NavDoc; container: ContainerDto }[], folded: (id: NavKindSection["id"]) => boolean, now = Date.now()): NavKindSection[] {
	return WORK.map(({ id, group, label, dot }) => {
		const items = rows.filter((entry) => projectGroup(entry.container) === group).map(({ row, container }): NavDoc => ({ ...row, detail: projectDetail(container, now), note: undefined, ...(group === "review" ? { mark: { icon: "check-circle" as const, label: projectStatus(container).label } } : {}) }));
		return { id, label, items, folded: folded(id), ...(dot && items.length ? { dot } : {}) };
	}).filter((section) => section.items.length > 0);
}

/** Active lists this many open projects (and the one on screen); "Show N more" unfolds the rest in place, "Show less" folds them again. */
export const ACTIVE_ROWS = 8;

/**
 * Active's rows: every one when `all`, else the first `rows` and those `keep` says must stay (the one holding the
 * project on screen) wherever they are. `toggle` is the row under them: "Show N more" while some are left out,
 * "Show less" while unfolded past `rows`, none when all fit.
 */
export function cutActive<T>(ordered: readonly T[], all: boolean, keep: (item: T) => boolean, rows = ACTIVE_ROWS): { shown: T[]; toggle: { label: string; expanded: boolean } | null } {
	if (ordered.length <= rows) return { shown: [...ordered], toggle: null };
	if (all) return { shown: [...ordered], toggle: { label: "Show less", expanded: true } };
	const shown = ordered.filter((item, at) => at < rows || keep(item));
	return { shown, toggle: { label: `Show ${ordered.length - shown.length} more`, expanded: false } };
}

/** How many rows of a Library kind show before its "All n" link. */
export const LIBRARY_ROWS = 3;

/**
 * A Library kind cut to its first rows, the one on screen kept even when it is further down; with a filter, every
 * row whose title holds it. Archived rows go with the cut ones (the overview page lists them).
 */
export function cutSection(section: NavKindSection, query: string, more?: { label: string; href: string }): NavKindSection {
	const needle = query.trim().toLowerCase();
	if (needle) {
		const items = section.items.filter((item) => item.title.toLowerCase().includes(needle));
		return { ...section, items, total: items.length, folded: false, more: undefined };
	}
	const live = section.items.filter((item) => !item.archived);
	if (!more || live.length <= LIBRARY_ROWS) return { ...section, total: live.length };
	const first = live.slice(0, LIBRARY_ROWS);
	const current = live.find((item) => item.current);
	const items = current && !first.includes(current) ? [...first, current] : first;
	return { ...section, items, total: live.length, more };
}

/** Home's "Needs you": what waits for an answer, each row saying what it is and what it waits for, with a warn dot. */
export function needsYouRows(waiting: readonly { row: NavDoc; kind: string; why: string }[]): NavDoc[] {
	return waiting.map(({ row, kind, why }) => ({ ...row, detail: [kind, why].filter(Boolean).join(" · "), dot: "warn" as const, note: undefined, running: false }));
}

interface MonitorLike {
	id: string;
	name: string;
	failing: boolean;
	href: string;
	/** When it failed, or last ran. */
	at: string | null;
	environment: string | null;
}

/** Live's Monitors: failing ones first, with "failing" and when, the rest with a green dot. */
export function monitorRows(monitors: readonly MonitorLike[], now = Date.now()): NavDoc[] {
	const failing = monitors.filter((monitor) => monitor.failing);
	const rest = monitors.filter((monitor) => !monitor.failing);
	return [
		...failing.map((monitor): NavDoc => ({ id: monitor.id, title: monitor.name, href: monitor.href, icon: "activity", kind: "monitor", note: { label: "failing", tone: "danger" }, detail: [relativeTime(monitor.at, now), monitor.environment].filter(Boolean).join(" · ") || undefined })),
		...rest.map((monitor): NavDoc => ({ id: monitor.id, title: monitor.name, href: monitor.href, icon: "activity", kind: "monitor", dot: "ok" })),
	];
}
