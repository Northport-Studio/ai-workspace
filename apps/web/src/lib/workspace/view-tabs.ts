import type { ViewTab } from "@yard/shared/ui";
import { KEYS } from "#lib/hotkey-match.ts";

/** The tabs of a started project's page; the bare address is its Overview. */
export type ProjectViewId = "overview" | "plan" | "changes" | "files" | "apps" | "context";
/** The sections of a project's page an address may name (`#context`); each lives on a tab (`sectionTab`). */
export type ProjectSectionId = "spec" | "worktrees" | "context" | "made";
export const PROJECT_SECTIONS: ProjectSectionId[] = ["spec", "worktrees", "context", "made"];

const key = (index: number): string => KEYS.views[index] ?? "";

export const PROJECT_VIEWS: ProjectViewId[] = ["overview", "plan", "changes", "files", "apps", "context"];
export const PROJECT_VIEW_LABEL: Record<ProjectViewId, string> = { overview: "Overview", plan: "Plan", changes: "Changes", files: "Files", apps: "Apps", context: "Context" };
const ICON: Record<ProjectViewId, NonNullable<ViewTab["icon"]>> = { overview: "file-text", plan: "list", changes: "branch", files: "folder", apps: "server", context: "layers" };
/** Tab names from before the page had tabs, and the tab each one is now. */
const OLD_VIEWS: Record<string, ProjectViewId> = { page: "overview", git: "changes", ports: "apps", progress: "plan", canvas: "context", spec: "overview" };

/**
 * The places of the workspace the keys 1 to 3 go to, in key order: Home, Work, Monitors (a phone's bottom bar has the
 * same three).
 */
export function placeTabs(base: string): ViewTab[] {
	return [
		{ id: "home", label: "Home", icon: "home", href: `${base}/home`, key: key(0) },
		{ id: "projects", label: "Work", icon: "layers", href: `${base}/projects`, key: key(1) },
		{ id: "monitors", label: "Monitors", icon: "activity", href: `${base}/monitors`, key: key(2) },
	];
}

/** The address of a project's tab (the Overview is the bare address); Files may name the worktree (`root`) to open. */
export function projectViewHref(base: string, slug: string, view: ProjectViewId, root?: string): string {
	const query = new URLSearchParams();
	if (view !== "overview") query.set("tab", view);
	if (view === "files" && root) query.set("root", root);
	const text = query.toString();
	return `${base}/c/${slug}${text ? `?${text}` : ""}`;
}

/** The project's Overview with the spec opened over it (`open`: on its text, or on the plan under it), or at one of its sections (on the tab it lives on). */
export function projectPageHref(base: string, slug: string, at: { open?: "spec" | "plan"; section?: ProjectSectionId } = {}): string {
	const tab = at.section ? sectionTab(at.section) : "overview";
	const query = new URLSearchParams();
	if (tab !== "overview") query.set("tab", tab);
	if (at.open) query.set("open", at.open);
	const text = query.toString();
	return `${base}/c/${slug}${text ? `?${text}` : ""}${at.section ? `#${at.section}` : ""}`;
}

/** The tab a project's address asks for (`?tab=…`, an old name leads to the tab that has it now); the Overview otherwise. */
export function projectViewOf(params: Pick<URLSearchParams, "get">): ProjectViewId {
	const wanted = params.get("tab") ?? "";
	if (PROJECT_VIEWS.includes(wanted as ProjectViewId)) return wanted as ProjectViewId;
	return OLD_VIEWS[wanted] ?? "overview";
}

/**
 * Where an address from before the page had tabs leads: `?tab=git` to Changes, `?tab=ports` to Apps, `?tab=progress`
 * to Plan, `?tab=canvas` (the project's board, which is gone) to Context, `?tab=spec` to the Overview with the spec
 * opened, `?tab=page` to the Overview. Null for every address that needs no redirect.
 */
export function projectRedirect(params: Pick<URLSearchParams, "get">): { tab: ProjectViewId; open?: "spec" } | null {
	const wanted = params.get("tab");
	if (!wanted || !(wanted in OLD_VIEWS)) return null;
	return wanted === "spec" ? { tab: "overview", open: "spec" } : { tab: OLD_VIEWS[wanted]! };
}

/** The section an address names (`#spec`, `#worktrees`, `#context`, `#made`); null for none. */
export function projectSectionOf(hash: string): ProjectSectionId | null {
	const wanted = hash.replace(/^#/, "");
	return PROJECT_SECTIONS.includes(wanted as ProjectSectionId) ? (wanted as ProjectSectionId) : null;
}

/** The tab a section is on: the spec on the Overview, the rest on Context. */
export const sectionTab = (section: ProjectSectionId): ProjectViewId => (section === "spec" ? "overview" : "context");

/** A project's tabs (Overview, Plan, Changes, Files, Apps, Context); the first four on the keys 1 to 4. */
export function projectTabs(base: string, slug: string, counts: Partial<Record<ProjectViewId, string>> = {}): ViewTab[] {
	return PROJECT_VIEWS.map((id, index) => ({ id, label: PROJECT_VIEW_LABEL[id], icon: ICON[id], count: counts[id], href: projectViewHref(base, slug, id), key: index < 4 ? key(index) : "" }));
}
