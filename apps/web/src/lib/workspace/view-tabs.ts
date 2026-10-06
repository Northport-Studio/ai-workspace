import type { ViewTab } from "@yard/shared/ui";
import { KEYS } from "#lib/hotkey-match.ts";

/** The views of a workspace and of a project, in the order of the tab bar (the first four also on the keys 1–4). */
export type WorkspaceViewId = "canvas" | "files" | "git";
export type ProjectViewId = "canvas" | "spec" | "files" | "git" | "apps";

const key = (index: number): string => KEYS.views[index] ?? "";

/** Canvas · Files · Git of the workspace at `base` (`/org/w/workspace`). */
export function workspaceTabs(base: string): ViewTab[] {
	return [
		{ id: "canvas", label: "Canvas", href: base, key: key(0) },
		{ id: "files", label: "Files", href: `${base}/files`, key: key(1) },
		{ id: "git", label: "Git", href: `${base}/git`, key: key(2) },
	];
}

/** The address of a project's view; Files may name the worktree (`root`) to open. */
export function projectViewHref(base: string, slug: string, view: ProjectViewId, root?: string): string {
	const query = new URLSearchParams();
	if (view !== "canvas") query.set("tab", view);
	if (view === "files" && root) query.set("root", root);
	const text = query.toString();
	return `${base}/c/${slug}${text ? `?${text}` : ""}`;
}

/** The view a project's address asks for: `?tab=spec|files|git|apps`, the canvas otherwise. */
export function projectViewOf(params: Pick<URLSearchParams, "get">): ProjectViewId {
	const wanted = params.get("tab");
	return wanted === "spec" || wanted === "files" || wanted === "git" || wanted === "apps" ? wanted : "canvas";
}

/** Canvas · Spec · Files · Git · Apps of the project `slug`. */
export function projectTabs(base: string, slug: string): ViewTab[] {
	return (["canvas", "spec", "files", "git", "apps"] as const).map((id, index) => ({ id, label: id === "canvas" ? "Canvas" : id[0]!.toUpperCase() + id.slice(1), href: projectViewHref(base, slug, id), key: key(index) }));
}
