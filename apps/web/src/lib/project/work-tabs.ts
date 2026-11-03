/** Which work tabs a project shows: what it has. Plain logic, so it can be tested without a page. */
import { PROJECT_VIEW_ICON, PROJECT_VIEW_LABEL, PROJECT_VIEWS, type ProjectViewId } from "#lib/workspace/view-tabs.ts";

export interface WorkFacts {
	/** Writable worktrees. */
	worktrees: number;
	/** A report or screenshots: they are on Overview. */
	proof: boolean;
	attached: number;
	/** A spec or criteria: D1, a direct project has no Plan tab. */
	plan: boolean;
	prototypes: number;
	sheets: number;
}

export function workTabIds(facts: WorkFacts): ProjectViewId[] {
	const has: Record<ProjectViewId, boolean> = {
		// Overview sums up what there is: a report, screenshots, a worktree's changes or a plan.
		overview: facts.proof || facts.worktrees > 0 || facts.plan,
		changes: facts.worktrees > 0,
		attached: facts.attached > 0,
		plan: facts.plan,
		screens: facts.prototypes > 0,
		sheet: facts.sheets > 0,
		files: true,
		apps: true,
		crew: true,
	};
	return PROJECT_VIEWS.filter((id) => has[id]);
}

/** The tab a project opens on: its spec while that waits for a review, else the first it has. */
export function firstWorkTab(ids: ProjectViewId[], specPage: boolean): ProjectViewId {
	if (specPage && ids.includes("plan")) return "plan";
	return ids[0] ?? "files";
}

/** The number on a tab: what runs on Apps, what holds the merge on Plan. None at 0. */
export function workTabCount(id: ProjectViewId, facts: { running: number; holding: number }): number | null {
	const count = id === "apps" ? facts.running : id === "plan" ? facts.holding : 0;
	return count > 0 ? count : null;
}

export const workTab = (id: ProjectViewId) => ({ id, label: PROJECT_VIEW_LABEL[id], icon: PROJECT_VIEW_ICON[id] });
