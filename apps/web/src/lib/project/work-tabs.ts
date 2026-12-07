/** Which work tabs a project shows: what it has. Plain logic, so it can be tested without a page. */
import { PROJECT_VIEW_ICON, PROJECT_VIEW_LABEL, PROJECT_VIEWS, type ProjectViewId } from "#lib/workspace/view-tabs.ts";

export interface WorkFacts {
	/** Writable worktrees. */
	worktrees: number;
	/** A report or screenshots: they are on Overview. */
	proof: boolean;
	/** What the Context tab holds: linked blocks, files, docs, what the project made. */
	context: number;
	/** A spec or criteria: D1, a direct project has no Plan tab. */
	plan: boolean;
	prototypes: number;
	sheets: number;
	/** The project's mod switches (plan 16): opened from the project menu, never a tab on the row. A mod's own views
	 * (`project.tab`) are tabs of their own, named by the mod: `modTabs`. */
	modSwitches?: boolean;
}

export function workTabIds(facts: WorkFacts): ProjectViewId[] {
	const has: Record<ProjectViewId, boolean> = {
		// Overview sums up what there is: a report, screenshots, a worktree's changes or a plan.
		overview: facts.proof || facts.worktrees > 0 || facts.plan,
		changes: facts.worktrees > 0,
		context: facts.context > 0,
		plan: facts.plan,
		screens: facts.prototypes > 0,
		sheet: facts.sheets > 0,
		files: true,
		apps: true,
		talk: true,
		mods: !!facts.modSwitches,
		crew: true,
	};
	return PROJECT_VIEWS.filter((id) => has[id]);
}

/**
 * The views that are not tabs of their own: the full context list, the crew and the project's mod switches. The
 * context row and the header say what they hold; the project menu opens them, and the open one shows as a tab while it is.
 */
export const MORE_VIEWS: ProjectViewId[] = ["context", "crew", "mods"];
/** Their names in the project menu: "Context" there is the full list behind the context row. */
export const MORE_VIEW_LABEL: Record<string, string> = { context: "All context", crew: "Crew", mods: "Mods for this project" };
/** The row's order: the summary, what was asked for, what changed, what was made, then the files and the app. */
const ROW_ORDER: ProjectViewId[] = ["overview", "plan", "changes", "screens", "sheet", "files", "apps", "talk"];

/**
 * A mod's tab: each view a mod adds to `project.tab` is a tab of its own on the row, named by the view's title (the
 * mod chooses it), after Yard's own tabs. Its address is `?tab=mod:<mod>/<view>`.
 */
export const MOD_TAB = "mod:";
export const modTabValue = (key: string) => `${MOD_TAB}${key}`;
/** The view key a `?tab=` value asks for, or null when it is not a mod's tab. */
export const modTabOf = (tab: string | null): string | null => (tab?.startsWith(MOD_TAB) && tab.length > MOD_TAB.length ? tab.slice(MOD_TAB.length) : null);
/** The row's mod tabs, in the order the views were registered; a title two mods share says whose it is. */
export function modTabs(views: { key: string; mod: string; title: string }[]): { value: string; key: string; label: string }[] {
	const seen = new Map<string, number>();
	for (const view of views) seen.set(view.title, (seen.get(view.title) ?? 0) + 1);
	return views.map((view) => ({ value: modTabValue(view.key), key: view.key, label: (seen.get(view.title) ?? 0) > 1 ? `${view.title} · ${view.mod}` : view.title }));
}

/** The tabs on the row: Overview and the project's own work (Plan, Changes, Screens, Sheet, Files, App), and the view open from the menu. */
export function rowTabIds(ids: ProjectViewId[], current: ProjectViewId): ProjectViewId[] {
	const main = ROW_ORDER.filter((id) => ids.includes(id));
	return main.includes(current) ? main : [...main, current];
}

/** The tab a project opens on: its spec while that waits for a review, else its summary, else its changes, else the first on the row. */
export function firstWorkTab(ids: ProjectViewId[], specPage: boolean): ProjectViewId {
	if (specPage && ids.includes("plan")) return "plan";
	if (ids.includes("overview")) return "overview";
	if (ids.includes("changes")) return "changes";
	return ids.find((id) => !MORE_VIEWS.includes(id)) ?? "files";
}

/**
 * The number on a tab: what holds the merge on Plan, the files changed on Changes ("Changes 7", once its git has been
 * read; the lines added and removed are on the tab's own "7 files changed +212 −40"), what Context holds. None at 0
 * (Apps has its badge instead).
 */
export function workTabCount(id: ProjectViewId, facts: { holding: number; context: number; changed?: number | null }): number | null {
	const count = id === "plan" ? facts.holding : id === "context" ? facts.context : id === "changes" ? (facts.changed ?? 0) : 0;
	return count > 0 ? count : null;
}

/**
 * The lines added and removed over the project's worktrees, as the repos report them: the Changes tab's badge until its
 * own git has been read (a project that opens on Plan still says what changed). Null when none.
 */
export function workTabDiff(repos: { mode: string; worktreeRemoved?: boolean; additions: number; deletions: number }[]): { additions: number; deletions: number } | null {
	let additions = 0;
	let deletions = 0;
	for (const repo of repos) {
		if (repo.mode !== "worktree" || repo.worktreeRemoved) continue;
		additions += repo.additions;
		deletions += repo.deletions;
	}
	return additions || deletions ? { additions, deletions } : null;
}

/** The pane's names where they differ from the view's: a project runs one app at a time, so it is App. */
const ROW_LABEL: Partial<Record<ProjectViewId, string>> = { apps: "App" };
export const workTab = (id: ProjectViewId) => ({ id, label: ROW_LABEL[id] ?? PROJECT_VIEW_LABEL[id], icon: PROJECT_VIEW_ICON[id] });
