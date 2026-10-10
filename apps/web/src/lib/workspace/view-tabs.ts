import type { ViewTab } from "@yard/shared/ui";
import { KEYS } from "#lib/hotkey-match.ts";

/** The views of a project, in the order of its tab bar (the first four also on the keys 1–4). */
export type ProjectViewId = "spec" | "context" | "progress" | "files" | "git" | "apps";

const key = (index: number): string => KEYS.views[index] ?? "";

const PROJECT_VIEWS: ProjectViewId[] = ["spec", "context", "progress", "files", "git", "apps"];
const LABEL: Record<ProjectViewId, string> = { spec: "Spec", context: "Context", progress: "Progress", files: "Files", git: "Git", apps: "Apps" };
const ICON: Record<ProjectViewId, NonNullable<ViewTab["icon"]>> = { spec: "file-text", context: "layers", progress: "list", files: "folder", git: "branch", apps: "server" };

/** The views of the workspace, at the top left of its toolbar row. */
export type WorkspaceViewId = "board" | "files" | "monitors";

/** Board · Files · Monitors of the workspace at `base`; Board opens the sheet `sheet` (null for the first). */
export function workspaceTabs(base: string, sheet: string | null = null): ViewTab[] {
	return [
		{ id: "board", label: "Board", icon: "board", href: sheet ? `${base}?sheet=${encodeURIComponent(sheet)}` : base, key: key(0) },
		{ id: "files", label: "Files", icon: "folder", href: `${base}/files`, key: key(1) },
		{ id: "monitors", label: "Monitors", icon: "activity", href: `${base}/monitors`, key: key(2) },
	];
}

/** The address of a project's view, bare for Spec (the default); Files may name the worktree (`root`) to open. */
export function projectViewHref(base: string, slug: string, view: ProjectViewId, root?: string): string {
	const query = new URLSearchParams();
	if (view !== "spec") query.set("tab", view);
	if (view === "files" && root) query.set("root", root);
	const text = query.toString();
	return `${base}/c/${slug}${text ? `?${text}` : ""}`;
}

/** The view a project's address asks for: `?tab=context|progress|files|git|apps` (old `?tab=canvas` links mean Context), Spec otherwise (`?tab=spec` too). */
export function projectViewOf(params: Pick<URLSearchParams, "get">): ProjectViewId {
	const wanted = params.get("tab");
	if (wanted === "canvas") return "context";
	return PROJECT_VIEWS.includes(wanted as ProjectViewId) ? (wanted as ProjectViewId) : "spec";
}

/** Spec · Context · Progress · Files · Git · Apps of the project `slug`, each with what it holds ("4 of 9", "#214"). */
export function projectTabs(base: string, slug: string, counts: Partial<Record<ProjectViewId, string>> = {}): ViewTab[] {
	return PROJECT_VIEWS.map((id, index) => ({ id, label: LABEL[id], icon: ICON[id], count: counts[id], href: projectViewHref(base, slug, id), key: key(index) }));
}
