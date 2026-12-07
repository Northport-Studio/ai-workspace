import type { ViewTab } from "@yard/shared/ui";
import { KEYS } from "#lib/hotkey-match.ts";

/** The work tabs of a project (which of them it shows: `project/work-tabs.ts`). The bare address is its first one. */
export type ProjectViewId = "overview" | "changes" | "context" | "plan" | "screens" | "sheet" | "files" | "apps" | "talk" | "mods" | "crew";
/** The sections of a project's page an address may name (`#context`); each lives on a tab (`sectionTab`). */
export type ProjectSectionId = "spec" | "worktrees" | "context" | "made";
export const PROJECT_SECTIONS: ProjectSectionId[] = ["spec", "worktrees", "context", "made"];

const key = (index: number): string => KEYS.views[index] ?? "";

export const PROJECT_VIEWS: ProjectViewId[] = ["overview", "changes", "context", "plan", "screens", "sheet", "files", "apps", "talk", "mods", "crew"];
/** `talk`: the project's one conversation everyone writes in (its agents' own sessions are the chat pane). `mods`: the views mods add to a project tab. */
export const PROJECT_VIEW_LABEL: Record<ProjectViewId, string> = { overview: "Overview", changes: "Changes", context: "Context", plan: "Plan", screens: "Screens", sheet: "Sheet", files: "Files", apps: "Apps", talk: "Chat", mods: "Mods", crew: "Crew" };
export const PROJECT_VIEW_ICON: Record<ProjectViewId, NonNullable<ViewTab["icon"]>> = { overview: "home", changes: "branch", context: "paperclip", plan: "list", screens: "monitor", sheet: "grid", files: "folder", apps: "globe", talk: "chat", mods: "puzzle", crew: "users" };
/** Tab names from before these, and the tab each one is now (linked docs are on Context since the Docs tab went; Context was Attached). */
const OLD_VIEWS: Record<string, ProjectViewId | null> = { page: null, attached: "context", docs: "context", git: "changes", ports: "apps", progress: "plan", canvas: "context", spec: "plan", terminal: null };

/**
 * The places of the workspace the keys 1 to 3 go to, in key order: Home, Work, Monitors (a phone's bottom bar has the
 * same three).
 */
export function placeTabs(base: string): ViewTab[] {
	return [
		{ id: "home", label: "Home", icon: "home", href: base, key: key(0) },
		{ id: "projects", label: "Projects", icon: "layers", href: `${base}/projects`, key: key(1) },
		{ id: "monitors", label: "Monitors", icon: "activity", href: `${base}/monitors`, key: key(2) },
	];
}

/** The address of a project's tab; Files may name the worktree (`root`) to open. */
export function projectViewHref(base: string, slug: string, view: ProjectViewId | null, root?: string): string {
	const query = new URLSearchParams();
	if (view) query.set("tab", view);
	if (view === "files" && root) query.set("root", root);
	const text = query.toString();
	return `${base}/c/${slug}${text ? `?${text}` : ""}`;
}

/** The address of what holds a project's merge: Plan, narrowed to its open must-haves (`criteriaNarrowed`). */
export function projectCriteriaHref(base: string, slug: string): string {
	return `${projectViewHref(base, slug, "plan")}&criteria=must-open`;
}

/** Whether an address asks for the Plan tab narrowed to what holds the merge. */
export const criteriaNarrowed = (params: Pick<URLSearchParams, "get">): boolean => params.get("criteria") === "must-open";

/** The project at its plan (`open`, the spec and plan are the Plan tab now), or at one of its sections (on the tab it lives on). */
export function projectPageHref(base: string, slug: string, at: { open?: "spec" | "plan"; section?: ProjectSectionId } = {}): string {
	const tab = at.section ? sectionTab(at.section) : at.open ? "plan" : null;
	return `${projectViewHref(base, slug, tab)}${at.section ? `#${at.section}` : ""}`;
}

/** The tab a project's address asks for (`?tab=…`, an old name leads to the tab that has it now); null: its first one. */
export function projectViewOf(params: Pick<URLSearchParams, "get">): ProjectViewId | null {
	const wanted = params.get("tab") ?? "";
	if (PROJECT_VIEWS.includes(wanted as ProjectViewId)) return wanted as ProjectViewId;
	return OLD_VIEWS[wanted] ?? null;
}

/**
 * Where an address from before these tabs leads: `?tab=git` to Changes, `?tab=ports` to Apps, `?tab=progress` and
 * `?tab=spec` to Plan, `?tab=canvas`, `?tab=attached` and `?tab=docs` to Context, `?tab=page` to the first tab,
 * `?open=spec` to Plan. Null for every address that needs no redirect.
 */
export function projectRedirect(params: Pick<URLSearchParams, "get">): { tab: ProjectViewId | null } | null {
	const wanted = params.get("tab");
	if (wanted && wanted in OLD_VIEWS) return { tab: OLD_VIEWS[wanted]! };
	const open = params.get("open");
	if (open === "spec" || open === "plan") return { tab: "plan" };
	return null;
}

/** The section an address names (`#spec`, `#worktrees`, `#context`, `#made`); null for none. */
export function projectSectionOf(hash: string): ProjectSectionId | null {
	const wanted = hash.replace(/^#/, "");
	return PROJECT_SECTIONS.includes(wanted as ProjectSectionId) ? (wanted as ProjectSectionId) : null;
}

/** The tab a section is on: the spec on Plan, the rest on Context. */
export const sectionTab = (section: ProjectSectionId): ProjectViewId => (section === "spec" ? "plan" : "context");

/** A project's tabs on the keys 1 to 4: what most projects have. */
export function projectTabs(base: string, slug: string, counts: Partial<Record<ProjectViewId, string>> = {}): ViewTab[] {
	return (["overview", "plan", "changes", "files"] as ProjectViewId[]).map((id, index) => ({ id, label: PROJECT_VIEW_LABEL[id], icon: PROJECT_VIEW_ICON[id], count: counts[id], href: projectViewHref(base, slug, id), key: key(index) }));
}
