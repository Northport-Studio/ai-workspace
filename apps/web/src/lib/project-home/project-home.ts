/**
 * The project home's pure parts (plan O, O7 and O53): what `#m-run`, `#m-tree` and `#m-branch-new` offer, the cycle's
 * progress, where each row links, and what a run target says. No state; `project-home.svelte.ts` holds that.
 */
import type { ProjectHome, ProjectHomeApp, ProjectHomeMachine, ProjectHomeWorktree } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui/icons.ts";

export type RunChoice = "local" | "box" | "playtest" | "deploy";

export interface RunMenuItem {
	id: RunChoice;
	label: string;
	hint: string;
	icon: IconName;
	shortcut?: string;
	disabled: boolean;
	/** Why it cannot run, for the row's title (a disabled row stays in the menu). */
	reason: string | null;
}

/** Why a machine cannot run the app now, or null when it can. */
export function targetProblem(m: ProjectHomeMachine | null, what: "computer" | "box"): string | null {
	if (!m) return what === "computer" ? "Connect this computer to Yard first (Yard for desktop)" : "No box of the org hosts apps";
	if (!m.online) return `${m.name} is offline`;
	if (!m.hosting) return `Turn on hosting for ${m.name} in its settings`;
	return null;
}

/** `#m-run` ("Run <project>"): Run locally, Run on box, Build for playtest, Deploy demo. */
export function runMenu(home: Pick<ProjectHome, "run" | "project">): RunMenuItem[] {
	const { local, box, app } = home.run;
	const noApp = app ? null : "Deploy a demo first: it is what runs";
	const readOnly = home.project.canEdit ? null : "Only editors run the project";
	const localWhy = readOnly ?? noApp ?? targetProblem(local, "computer");
	const boxWhy = readOnly ?? noApp ?? targetProblem(box, "box");
	return [
		{ id: "local", label: "Run locally", hint: local ? `Local · ${local.name}` : "Local", icon: "laptop", shortcut: "⌘R", disabled: !!localWhy, reason: localWhy },
		{ id: "box", label: box ? `Run on ${box.name}` : "Run on box", hint: box ? `Remote · ${box.name} · host runner` : "Remote", icon: "server", shortcut: "⌥⌘R", disabled: !!boxWhy, reason: boxWhy },
		{ id: "playtest", label: "Build for playtest", hint: "A link for testers", icon: "gamepad-2", disabled: !!readOnly, reason: readOnly },
		{ id: "deploy", label: "Deploy demo…", hint: "Apps", icon: "rocket", disabled: !!readOnly, reason: readOnly },
	];
}

/** The app is on this machine and running (or on its way). */
export function runningOn(app: ProjectHomeApp | null, machine: ProjectHomeMachine | null): boolean {
	return !!app && !!machine && app.runsOn?.id === machine.id && (app.status === "live" || app.status === "deploying");
}

/** What the app does now, in the run card's words. */
export function appState(app: ProjectHomeApp): { label: string; tone: "success" | "info" | "warning" | "danger" | "neutral" } {
	switch (app.status) {
		case "live":
			return { label: "Live", tone: "success" };
		case "deploying":
			return { label: "Starting", tone: "info" };
		case "waiting":
			return { label: app.runsOn ? `Waiting for ${app.runsOn.name}` : "Waiting", tone: "warning" };
		case "crashing":
			return { label: "Crashing", tone: "danger" };
		default:
			return { label: "Stopped", tone: "neutral" };
	}
}

export type TreeAction = "open" | "rename" | "pr" | "hand" | "remove";

export interface TreeMenuItem {
	id: TreeAction;
	label: string;
	icon: IconName;
	danger?: boolean;
	disabled: boolean;
}

/** `#m-tree`: a worktree row's menu. Open pull request needs one; changing it needs edit rights. */
export function treeMenu(tree: ProjectHomeWorktree, canEdit: boolean, agent: string | null): TreeMenuItem[] {
	return [
		{ id: "open", label: "Open in editor", icon: "code", disabled: false },
		{ id: "rename", label: "Rename branch", icon: "pencil", disabled: !canEdit },
		{ id: "pr", label: tree.pr ? `Open pull request #${tree.pr.number}` : "Open pull request", icon: "git-pull-request", disabled: !tree.pr?.url },
		{ id: "hand", label: agent ? `Hand to ${agent}` : "Hand to an agent", icon: "bot", disabled: !canEdit || !tree.itemRef },
		{ id: "remove", label: "Remove worktree", icon: "trash-2", danger: true, disabled: !canEdit },
	];
}

/** `#m-branch-new`: "From <default branch> in <repo>", one per repository of the project. */
export function branchMenu(repos: ProjectHome["repos"]): { id: string; label: string }[] {
	return repos.map((r) => ({ id: r.slug, label: `From ${r.defaultBranch} in ${r.slug}` }));
}

/** A doc's or prototype's page name: its file's name without the extension (`.yard/docs/plan.ydoc` → `plan`). */
export function slugOf(path: string): string {
	const name = path.split("/").at(-1) ?? path;
	return name.replace(/\.[a-z0-9]+$/i, "");
}

/** Where the project's pages are: `/<org>/<KEY>/…`. */
export function homeLinks(org: string, key: string) {
	const base = `/${org}/${key}`;
	return {
		base,
		items: `${base}/items`,
		board: `${base}/items?layout=board`,
		newItem: `${base}/items?new=1`,
		item: (ref: string) => `${base}/items/${ref}`,
		docs: `${base}/docs`,
		doc: (path: string) => `${base}/docs/${encodeURIComponent(slugOf(path))}`,
		prototypes: `${base}/prototypes`,
		prototype: (path: string) => `${base}/prototypes/${encodeURIComponent(slugOf(path))}`,
		files: `${base}/files`,
		automations: `${base}/automations`,
		orgAutomations: `/${org}/all/automations`,
		apps: `${base}/apps`,
		deploy: `${base}/apps?deploy=1`,
		app: (id: string) => `${base}/apps/${id}`,
		runs: `${base}/runs`,
		code: (tree?: Pick<ProjectHomeWorktree, "container" | "repo">) => (tree ? `${base}/code?root=${encodeURIComponent(`worktree:${tree.container}:${tree.repo}`)}` : `${base}/code`),
		settings: `${base}/settings`,
	};
}

/** The cycle bar: done of total, as a percentage (0 with nothing in it). */
export function cyclePercent(cycle: { done: number; total: number } | null): number {
	return cycle && cycle.total > 0 ? Math.round((cycle.done / cycle.total) * 100) : 0;
}

/** "ends 9 Jan" for a date-only `YYYY-MM-DD`. */
export function endsOn(day: string): string {
	const d = new Date(`${day}T00:00:00`);
	return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
