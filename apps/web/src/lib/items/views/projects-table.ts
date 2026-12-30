/*
 * The Projects table and Ready to ship views of Items (W22, spec 2.7), pure: which group an item with work is in and
 * what its row reads. The groups are the old Projects page's (`workspace/projects-page.svelte.ts`, `pageState`), so
 * a project sits where it sat there; "Ready to merge" is folded into Ready to ship, as the spec has seven groups.
 */
import type { MergeQueueItem } from "@yard/shared/contract";
import type { IconName, ItemsTableGroup, ItemsTableRow } from "@yard/shared/ui";
import { projectTestRuns } from "#lib/container/progress.ts";
import { shortAgo } from "#lib/items/format.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { pageState, type PageGroup } from "#lib/workspace/project-groups.ts";

export type WorkContainer = ContainerDto;
export type { MergeQueueItem };

/** The table's seven groups, in order, with the old page's headings (`PAGE_GROUPS`). */
export type TableGroup = Exclude<PageGroup, "merge">;
export const TABLE_GROUPS: readonly { id: TableGroup; label: string; icon: IconName; tone: "ok" | "warn" | "neutral" }[] = [
	{ id: "needs_you", label: "Needs you", icon: "circle-alert", tone: "warn" },
	{ id: "running", label: "Working", icon: "loader-circle", tone: "ok" },
	{ id: "review", label: "Ready to review", icon: "circle-check", tone: "ok" },
	{ id: "ship", label: "Ready to ship", icon: "upload", tone: "ok" },
	{ id: "merged", label: "Merged", icon: "git-merge", tone: "ok" },
	{ id: "stopped", label: "Stopped", icon: "pause", tone: "neutral" },
	{ id: "drafts", label: "Draft", icon: "circle", tone: "neutral" },
];

const AGENT: Record<string, string> = { claude: "Claude", codex: "Codex", cursor: "Cursor", fake: "Test agent" };

/** The group a project is in on the table: the old page's, with Ready to merge under Ready to ship. */
export function tableGroupOf(container: WorkContainer): TableGroup {
	const group = pageState(container).group;
	return group === "merge" ? "ship" : group;
}

/** An item has work once an agent was started on it or it has a worktree; a closed or deleting project is not listed. */
export function hasWork(container: WorkContainer): boolean {
	if (container.closedAt || container.deletingAt) return false;
	return container.status !== "draft" || !!container.agent?.provider || (container.repos ?? []).some((r) => r.mode === "worktree");
}

/** "e2e 42 passed", "e2e 2 failed", "e2e running", from the project's last test run. */
export function checksOf(container: WorkContainer): ItemsTableRow["checks"] {
	const runs = projectTestRuns(container);
	const last = runs.at(-1);
	if (!last) return null;
	if (!last.endedAt) return { state: "running", label: `${last.label} running` };
	if (last.failed > 0 || (last.exitCode !== null && last.exitCode !== 0)) return { state: "fail", label: last.failed > 0 ? `${last.failed} failed` : "Failed" };
	return { state: "pass", label: last.passed > 0 ? `${last.passed} passed` : "Passed" };
}

export function rowOf(container: WorkContainer, now = Date.now()): ItemsTableRow {
	const worktrees = (container.repos ?? []).filter((r) => r.mode !== "readonly");
	const pr = worktrees.map((r) => r.pr).find((p) => !!p) ?? null;
	const state = pageState(container).label;
	return {
		id: container.id,
		title: container.title || container.slug,
		sub: [container.slug, state].filter(Boolean).join(" · "),
		agent: container.agent?.provider ? (AGENT[container.agent.provider] ?? container.agent.provider) : null,
		branches: [...new Set(worktrees.map((r) => r.branch).filter(Boolean))],
		additions: worktrees.reduce((n, r) => n + r.additions, 0),
		deletions: worktrees.reduce((n, r) => n + r.deletions, 0),
		pr: pr ? { number: pr.number, url: pr.url, state: pr.state, draft: pr.draft } : null,
		checks: checksOf(container),
		updated: shortAgo(container.updatedAt, now),
	};
}

/** The table's groups over the projects that have work, newest first in each; empty groups are left out. */
export function projectsTable(containers: readonly WorkContainer[], now = Date.now()): ItemsTableGroup[] {
	const shown = containers.filter(hasWork).toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
	return TABLE_GROUPS.map((g) => ({ ...g, rows: shown.filter((c) => tableGroupOf(c) === g.id).map((c) => rowOf(c, now)) })).filter((g) => g.rows.length > 0);
}

/** Ready to ship: the projects ready to ship or merge that are not in the merge queue yet. */
export function readyToShip(containers: readonly WorkContainer[], queue: readonly MergeQueueItem[]): WorkContainer[] {
	const queued = new Set(queue.filter((i) => i.state !== "merged" && i.state !== "removed").map((i) => i.containerId));
	return containers.filter((c) => hasWork(c) && tableGroupOf(c) === "ship" && !queued.has(c.id));
}

/** The queue's waiting items moved: `id` goes to where `before` is (the end when null). Only `queued` items move. */
export function moveInQueue(order: readonly string[], id: string, before: string | null): string[] {
	const rest = order.filter((x) => x !== id);
	const at = before === null ? rest.length : rest.indexOf(before);
	if (at < 0) return [...order];
	return [...rest.slice(0, at), id, ...rest.slice(at)];
}
