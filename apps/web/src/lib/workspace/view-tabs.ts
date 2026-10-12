import type { ViewTab } from "@yard/shared/ui";
import { KEYS } from "#lib/hotkey-match.ts";

/** What a project's address shows: its page (the bare address), or one of the views its header links to. */
export type ProjectViewId = "page" | "files" | "git" | "apps" | "ports";
/** The sections of a project's page, in order; the address may name one (`#context`). */
export type ProjectSectionId = "spec" | "worktrees" | "context" | "made";
export const PROJECT_SECTIONS: ProjectSectionId[] = ["spec", "worktrees", "context", "made"];

const key = (index: number): string => KEYS.views[index] ?? "";

const PROJECT_VIEWS: ProjectViewId[] = ["page", "files", "git", "apps", "ports"];
const LABEL: Record<ProjectViewId, string> = { page: "Project", files: "Files", git: "Git", apps: "Apps", ports: "Ports" };
const ICON: Record<ProjectViewId, NonNullable<ViewTab["icon"]>> = { page: "file-text", files: "folder", git: "branch", apps: "server", ports: "globe" };

/**
 * The places of the workspace the keys 1 to 4 go to, in key order: Home, the board, Projects, Monitors (a phone's
 * bottom bar has the same four). `boardHref` is the board tab that was open last (the workspace's own address for the
 * first one).
 */
export function placeTabs(base: string, boardHref: string = base): ViewTab[] {
	return [
		{ id: "home", label: "Home", icon: "home", href: `${base}/home`, key: key(0) },
		{ id: "board", label: "Board", icon: "board", href: boardHref, key: key(1) },
		{ id: "projects", label: "Projects", icon: "layers", href: `${base}/projects`, key: key(2) },
		{ id: "monitors", label: "Monitors", icon: "activity", href: `${base}/monitors`, key: key(3) },
	];
}

/** The address of a project's page (bare) or of one of its views; Files may name the worktree (`root`) to open. */
export function projectViewHref(base: string, slug: string, view: ProjectViewId, root?: string): string {
	const query = new URLSearchParams();
	if (view !== "page") query.set("tab", view);
	if (view === "files" && root) query.set("root", root);
	const text = query.toString();
	return `${base}/c/${slug}${text ? `?${text}` : ""}`;
}

/** The project's page with the spec opened over it (`open`: on its text, or on the plan under it), or at one of its sections. */
export function projectPageHref(base: string, slug: string, at: { open?: "spec" | "plan"; section?: ProjectSectionId } = {}): string {
	return `${base}/c/${slug}${at.open ? `?open=${at.open}` : ""}${at.section ? `#${at.section}` : ""}`;
}

/** The view a project's address asks for: `?tab=files|git|apps|ports`, its page otherwise. */
export function projectViewOf(params: Pick<URLSearchParams, "get">): ProjectViewId {
	const wanted = params.get("tab");
	return wanted !== "page" && PROJECT_VIEWS.includes(wanted as ProjectViewId) ? (wanted as ProjectViewId) : "page";
}

/**
 * Where an address from before the page had sections leads: `?tab=spec` to the opened spec, `?tab=progress` to the
 * plan in it, `?tab=context` and `?tab=canvas` (the project's board, which is gone) to the Context section. Null for
 * every address that needs no redirect.
 */
export function projectRedirect(params: Pick<URLSearchParams, "get">): { open?: "spec" | "plan"; section: ProjectSectionId } | null {
	switch (params.get("tab")) {
		case "spec":
			return { open: "spec", section: "spec" };
		case "progress":
			return { open: "plan", section: "spec" };
		case "context":
		case "canvas":
			return { section: "context" };
		default:
			return null;
	}
}

/** The section an address names (`#spec`, `#worktrees`, `#context`, `#made`); null for none. */
export function projectSectionOf(hash: string): ProjectSectionId | null {
	const wanted = hash.replace(/^#/, "");
	return PROJECT_SECTIONS.includes(wanted as ProjectSectionId) ? (wanted as ProjectSectionId) : null;
}

/** A project's page and the views its header links to (Files, Git, Apps, Ports); the first four on the keys 1 to 4. */
export function projectTabs(base: string, slug: string, counts: Partial<Record<ProjectViewId, string>> = {}): ViewTab[] {
	return PROJECT_VIEWS.map((id, index) => ({ id, label: LABEL[id], icon: ICON[id], count: counts[id], href: projectViewHref(base, slug, id), key: key(index) }));
}
