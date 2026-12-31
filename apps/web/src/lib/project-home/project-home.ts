/**
 * The project home's pure parts (plan O, O7 and O53): what `#m-run`, `#m-tree` and `#m-branch-new` offer, the cycle's
 * progress, where each row links, and what a run target says. No state; `project-home.svelte.ts` holds that.
 */
import { PROJECT_COLOURS, type ProjectHome, type ProjectHomeApp, type ProjectHomeMachine, type ProjectHomeWorktree } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui/icons.ts";
import type { ChromeEntries, SidebarRow } from "#lib/shell/panel/slots.svelte.ts";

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
		newDoc: `${base}/docs?new=1`,
		chat: (conversation: string) => `/${org}/chat/${conversation}`,
		project: (other: { key: string | null; slug: string }) => `/${org}/${other.key ?? other.slug}`,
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

/** A project's colour as Pane's label hue (`p-hue<n>`): red is 1 … grey is 9; null when it has none. */
export function hueOfColour(colour: string | null | undefined): number | null {
	const at = (PROJECT_COLOURS as readonly string[]).indexOf(colour ?? "");
	return at < 0 ? null : at + 1;
}

type Activity = ProjectHome["activity"][number];
export type ActivityFilter = "all" | Activity["kind"];

/** What the Activity card's filter offers. */
export const ACTIVITY_FILTERS: readonly { id: ActivityFilter; label: string; icon: IconName }[] = [
	{ id: "all", label: "Everything", icon: "activity" },
	{ id: "item", label: "Items", icon: "circle-dot" },
	{ id: "doc", label: "Docs", icon: "file-text" },
	{ id: "prototype", label: "Prototypes", icon: "layout-template" },
	{ id: "app", label: "Apps", icon: "app-window" },
	{ id: "link", label: "Mentions from other projects", icon: "link" },
];

export const filterActivity = (rows: readonly Activity[], filter: ActivityFilter): Activity[] => (filter === "all" ? [...rows] : rows.filter((a) => a.kind === filter));

/** The verb of an activity line, after its actor: "mentioned", "is working on", "edited". */
export function activityVerb(a: Pick<Activity, "kind" | "actor">): string {
	if (a.kind === "link") return "mentioned";
	if (a.kind === "item") return a.actor?.kind === "agent" ? "is working on" : "updated";
	if (a.kind === "doc") return "edited";
	return a.kind === "prototype" ? "updated prototype" : "changed app";
}

/** A doc's or prototype's meta line: "Sam · for SHED-4 · 2h ago" (the parts it has). */
export function objectMeta(o: { author: { name: string } | null; madeFor: string | null }, ago: string): string {
	return [o.author?.name, o.madeFor ? `for ${o.madeFor}` : null, ago].filter(Boolean).join(" · ");
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/**
 * The project home's part of the chrome (round-3 project, cross-screen gaps 1 and 2): the sidebar's counts per app,
 * "Repos · N" with each repo's worktrees, "Shared from the org" (the project's channel), and the status bar's
 * "N worktrees in M repos" and "Demo live on <machine>". `open` follows a status item.
 */
export function homeChrome(home: ProjectHome, links: ReturnType<typeof homeLinks>, open: (href: string) => void): ChromeEntries {
	const live = home.apps.find((a) => a.status === "live");
	// The project's places and their counts are the shell's own Home nav; this adds only what that nav lacks.
	const repos: SidebarRow[] = home.repos.map((r) => {
		const trees = home.worktrees.filter((t) => t.repo === r.slug).length;
		return { key: `repo:${r.id}`, label: r.slug, icon: "folder-git-2", href: links.code(), count: trees ? plural(trees, "tree") : undefined };
	});
	const shared: SidebarRow[] = home.channel ? [{ key: "channel", label: home.channel.name, icon: "hash", href: links.chat(home.channel.id) }] : [];
	const inRepos = new Set(home.worktrees.map((t) => t.repo)).size;
	return {
		sections: [
			...(repos.length ? [{ key: "project-home.repos", label: `Repos · ${repos.length}`, rows: repos }] : []),
			...(shared.length ? [{ key: "project-home.shared", label: "Shared from the org", rows: shared }] : []),
		],
		items: [
			...(home.worktrees.length ? [{ key: "project-home.trees", label: `${plural(home.worktrees.length, "worktree")} in ${plural(inRepos, "repo")}`, icon: "folder-tree" as const, onpress: () => open(links.code()) }] : []),
			...(live ? [{ key: "project-home.demo", label: live.runsOn ? `Demo live on ${live.runsOn.name}` : "Demo live", icon: "app-window" as const, tone: "ok" as const, onpress: () => open(links.app(live.id)) }] : []),
		],
	};
}

/** Items a person can start work on from the card: not yet started and nobody on them. */
export const canStart = (i: ProjectHome["items"]["rows"][number]): boolean => !i.assignee && (i.status === "queued" || i.status === "planned");
