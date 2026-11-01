/** Which work tabs a project shows: what it has. Plain logic, so it can be tested without a page. */
import { PROJECT_VIEW_ICON, PROJECT_VIEW_LABEL, PROJECT_VIEWS, type ProjectViewId } from "#lib/workspace/view-tabs.ts";

export interface WorkFacts {
	/** Writable worktrees. */
	worktrees: number;
	/** A report or screenshots: they lead Changes. */
	proof: boolean;
	attached: number;
	/** A spec or criteria: D1, a direct project has no Plan tab. */
	plan: boolean;
	prototypes: number;
	docs: number;
	sheets: number;
	/** Viewers do not get a shell. */
	canTerminal: boolean;
}

export function workTabIds(facts: WorkFacts): ProjectViewId[] {
	const has: Record<ProjectViewId, boolean> = {
		changes: facts.worktrees > 0 || facts.proof,
		attached: facts.attached > 0,
		plan: facts.plan,
		screens: facts.prototypes > 0,
		docs: facts.docs > 0,
		sheet: facts.sheets > 0,
		files: true,
		apps: true,
		terminal: facts.canTerminal,
		crew: true,
	};
	return PROJECT_VIEWS.filter((id) => has[id]);
}

/** The tab a project opens on: its spec while that waits for a review, else the first it has. */
export function firstWorkTab(ids: ProjectViewId[], specPage: boolean): ProjectViewId {
	if (specPage && ids.includes("plan")) return "plan";
	return ids[0] ?? "files";
}

export const workTab = (id: ProjectViewId) => ({ id, label: PROJECT_VIEW_LABEL[id], icon: PROJECT_VIEW_ICON[id] });
