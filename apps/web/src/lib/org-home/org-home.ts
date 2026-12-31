/** The org home's pure half (plan O3): what a card's foot says, where a project opens, and the New menu's rows. */
import { timeAgo } from "@yard/shared";
import type { OrgHome, OrgHomeActivity, OrgHomeMachine, OrgHomeNextRun, OrgHomeProject, OrgHomeShared } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui/icons.ts";
import type { ChromeEntries } from "#lib/shell/panel/slots.svelte.ts";

export interface Foot {
	icon: IconName;
	tone: string;
	text: string;
	spin: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A cycle's last day, the way a card says it ("9 Jan"). */
export const shortDay = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * What a card's foot says: set-up first, then work running, then what waits for the person, then failing tests, the
 * cycle it is in and apps live now, else when it changed.
 */
export function projectFoot(p: OrgHomeProject, now?: number): Foot {
	if (p.status === "provisioning") return { icon: "loader-circle", tone: "p-t-info", text: "Setting up…", spin: true };
	if (p.status === "error") return { icon: "circle-x", tone: "p-t-danger", text: "Set-up failed", spin: false };
	if (p.counts.running) return { icon: "loader-circle", tone: "p-t-info", text: `${p.counts.running} running now`, spin: true };
	if (p.counts.needsYou) return { icon: "hand", tone: "p-t-warning", text: `${p.counts.needsYou} ${p.counts.needsYou === 1 ? "item needs" : "items need"} you`, spin: false };
	if (p.failingTests) return { icon: "circle-x", tone: "p-t-danger", text: `${plural(p.failingTests, "test")} failing`, spin: false };
	if (p.cycle) return { icon: "calendar", tone: "", text: `${p.cycle.name} · ends ${shortDay(p.cycle.endsOn)}`, spin: false };
	if (p.liveApps) return { icon: "circle-check", tone: "p-t-success", text: p.liveApps === 1 ? "App live" : `${p.liveApps} apps live`, spin: false };
	return { icon: "circle-check", tone: "p-t-success", text: `Updated ${timeAgo(p.updatedAt, now === undefined ? {} : { now })}`, spin: false };
}

export interface Stat {
	id: string;
	label: string;
	icon: IconName;
	/** Null reads "none", muted (`.none`). */
	value: number | null;
}

/** A card's counts (`.p-projcard-stats`): items and docs always; the rest when the home sent them. Repos say "none". */
export function projectStats(p: OrgHomeProject): Stat[] {
	const c = p.counts;
	const out: Stat[] = [
		{ id: "items", label: "Items", icon: "circle-dot", value: c.openItems },
		{ id: "docs", label: "Docs", icon: "file-text", value: c.docs },
	];
	if (c.prototypes !== undefined) out.push({ id: "prototypes", label: "Prototypes", icon: "frame", value: c.prototypes });
	if (c.automations !== undefined) out.push({ id: "automations", label: "Automations", icon: "workflow", value: c.automations });
	if (c.apps !== undefined) out.push({ id: "apps", label: "Apps", icon: "app-window", value: c.apps });
	if (c.repos !== undefined) out.push({ id: "repos", label: "Repos", icon: "folder-git-2", value: c.repos || null });
	// Runs today only on a home without the fuller counts: the foot says what is running.
	if (c.prototypes === undefined) out.push({ id: "runs", label: "Runs today", icon: "activity", value: c.runsToday });
	return out;
}

/** The shared tiles' second lines: what each count is made of, only from what the home sent. */
export function sharedLines(s: OrgHomeShared, agents: { provider: string }[]): Record<"inbox" | "chat" | "agents" | "machines" | "integrations" | "people", string> {
	const providers = [...new Set(agents.map((a) => a.provider))].map((p) => p.charAt(0).toUpperCase() + p.slice(1));
	const off = s.machines.total - s.machines.online;
	const intg = [s.logins?.expired ? `${plural(s.logins.expired, "login")} to renew` : s.logins?.total ? plural(s.logins.total, "login") : "", s.secrets ? plural(s.secrets, "secret") : ""].filter(Boolean);
	const staff = s.people - (s.guests ?? 0);
	return {
		inbox: s.inbox ? "Waiting for you, from every project" : "Nothing waiting",
		chat: s.chat ? `${s.chat.org} org · ${s.chat.project} project` : "Channels and messages",
		agents: providers.length ? providers.join(", ") : "Connect a model",
		machines: s.machines.total ? `${s.machines.online} online${off ? ` · ${off} offline` : ""}` : "Connect a machine",
		integrations: intg.length ? intg.join(" · ") : "Services, logins and secrets",
		people: s.guests ? `${staff} staff · ${plural(s.guests, "guest")}` : plural(s.people, "member"),
	};
}

export const TRIGGER: Record<NonNullable<OrgHomeNextRun["trigger"]>, { icon: IconName; label: string }> = {
	schedule: { icon: "clock", label: "Schedule" },
	webhook: { icon: "webhook", label: "Webhook" },
	event: { icon: "zap", label: "On an event" },
	tag: { icon: "tag", label: "On a tag" },
	ping: { icon: "radio", label: "Ping" },
	manual: { icon: "mouse-pointer-click", label: "By hand" },
	files: { icon: "folder", label: "On new files" },
};

/** How an automation's last runs went, as a badge; nothing when it is fine or not known. */
export function healthBadge(h: OrgHomeNextRun["health"]): { tone: "warning" | "danger"; label: string } | null {
	if (h === "degraded") return { tone: "warning", label: "Degraded" };
	if (h === "down") return { tone: "danger", label: "Failing" };
	return null;
}

/** What an activity row says the actor did, from the item's status now. */
export function activityVerb(a: Pick<OrgHomeActivity, "status">): string {
	switch (a.status) {
		case "done":
			return "closed";
		case "agents_working":
			return "is working on";
		case "needs_you":
			return "asked about";
		case "queued":
			return "queued";
		default:
			return "updated";
	}
}

/** Two letters for an avatar. */
export const initials = (name: string) =>
	name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((w) => w[0]!.toUpperCase())
		.join("") || "?";

export const projectHref = (org: string, p: Pick<OrgHomeProject, "key" | "slug">) => (p.key ? `/${org}/${p.key}` : `/${org}/w/${p.slug}`);

export const MACHINE_ICON: Record<OrgHomeMachine["kind"], IconName> = { computer: "laptop", box: "server", phone: "smartphone" };

/** What New makes (the `#m-new` menu): a project four ways, then the org's other things. */
export type NewChoice = "project" | "template" | "repos" | "duplicate" | "automation" | "agent" | "folder" | "upload" | "repo" | "invite";

export interface NewRow {
	id: NewChoice;
	label: string;
	icon: IconName;
	hint?: string;
}

export const NEW_PROJECT_ROWS: NewRow[] = [
	{ id: "project", label: "Blank project…", icon: "box", hint: "Items, docs, files; add repos any time" },
	{ id: "template", label: "From template", icon: "layout-template" },
	{ id: "repos", label: "With repos from GitHub…", icon: "folder-git-2", hint: "Each gets a worktree" },
	{ id: "duplicate", label: "Duplicate a project…", icon: "copy" },
];

export const NEW_OTHER_ROWS: NewRow[] = [
	{ id: "automation", label: "Automation", icon: "workflow" },
	{ id: "agent", label: "Agent", icon: "bot" },
	{ id: "folder", label: "Folder", icon: "folder-plus" },
	{ id: "upload", label: "Upload files…", icon: "upload" },
	{ id: "repo", label: "Attach repo to a project…", icon: "folder-git-2" },
	{ id: "invite", label: "Invite people…", icon: "user-plus" },
];

/** New › Automation: how it starts. Each opens the new-automation page, whose editor picks the trigger. */
export const NEW_AUTOMATION_ROWS: { label: string; icon: IconName }[] = [
	{ label: "On a schedule", icon: "clock" },
	{ label: "From a webhook", icon: "webhook" },
	{ label: "When something happens", icon: "zap" },
	{ label: "Run by hand", icon: "mouse-pointer-click" },
];

/** Where the org-wide rows of New go (the project ones open the dialog). */
export function newHref(org: string, id: NewChoice): string | null {
	switch (id) {
		case "automation":
			return `/${org}/all/automations?new=1`;
		case "agent":
			return `/${org}/settings/models`;
		case "folder":
		case "upload":
			return `/${org}/all/files${id === "upload" ? "?upload=1" : "?new=folder"}`;
		case "repo":
			return `/${org}/settings/integrations`;
		case "invite":
			return `/${org}/settings/members`;
		default:
			return null;
	}
}

/** What the first-run checklist knows: read from the org home, the caller's machines and their agent accounts. */
export interface FirstRunFacts {
	/** The name of a machine of the caller's (their own, or the org's) that is online; null when none is. */
	machine: string | null;
	projects: number;
	agentSignedIn: boolean;
	people: number;
}

export interface FirstRunStep {
	id: "machine" | "project" | "agent" | "invite";
	label: string;
	/** Says what it is for, or what is done. */
	detail: string;
	done: boolean;
	/** Where its one action goes; `project` opens the New project dialog instead. */
	href: string | null;
	action: string;
	optional?: boolean;
}

/**
 * The org home's first-run checklist (getting-started.md): this computer, a first project, an agent, then people.
 * Each step has one action; the next one to do is the first that is not done. Nothing here needs GitHub, hosting or
 * a cloud: those are turned on in their settings section when a project needs them.
 */
export function firstRunSteps(org: string, f: FirstRunFacts): FirstRunStep[] {
	return [
		{ id: "machine", label: "Connect this computer", detail: f.machine ? `${f.machine} is online.` : "Projects keep their files and run agents on a machine. Open Yard for desktop and press Connect.", done: !!f.machine, href: `/${org}/settings/machines`, action: "Connect a machine" },
		{ id: "project", label: "Create your first project", detail: f.projects ? "Done." : f.machine ? "Items, docs, files and chat, kept on your machine." : "Needs a connected machine first.", done: f.projects > 0, href: null, action: "New project" },
		{ id: "agent", label: "Sign in to an agent", detail: f.agentSignedIn ? "Signed in." : "Your own Claude, Codex or other account, so agents can start work on items.", done: f.agentSignedIn, href: `/${org}/settings/agents`, action: "Sign in" },
		{ id: "invite", label: "Invite your team", detail: f.people > 1 ? `${f.people} people.` : "Optional: Yard works for one person too.", done: f.people > 1, href: `/${org}/settings/members`, action: "Invite", optional: true },
	];
}

/** The first step still to do, the one the checklist leads with; null once all required ones are done. */
export function nextFirstRunStep(steps: FirstRunStep[]): FirstRunStep | null {
	return steps.find((s) => !s.done && !s.optional) ?? null;
}

/**
 * The org home's part of the chrome (cross-screen gaps 1 and 2): the sidebar's Projects, Shared and Machines groups
 * and the status bar's "5 projects · 9 worktrees", all from the home. Worktrees are the repos attached to projects;
 * without those counts the item says only the projects.
 */
export function homeChrome(org: string, home: OrgHome, hue: (colour: string | null | undefined) => number | null): ChromeEntries {
	const projects = home.projects;
	const repoCounts = projects.map((p) => p.counts.repos);
	const worktrees = repoCounts.every((n) => n !== undefined) ? repoCounts.reduce<number>((a, n) => a + (n ?? 0), 0) : null;
	const sections: NonNullable<ChromeEntries["sections"]> = [
		{
			key: "home-projects",
			label: "Projects",
			rows: projects.map((p) => ({ key: p.id, label: p.name, href: projectHref(org, p), hue: hue(p.colour), count: p.key ?? undefined })),
		},
	];
	const s = home.shared;
	if (s) {
		const rows: NonNullable<ChromeEntries["sections"]>[number]["rows"] = [
			{ key: "inbox", label: "Inbox", icon: "inbox", href: `/${org}/inbox`, count: s.inbox || undefined },
			...(s.chat ? [{ key: "chat", label: "Chat", icon: "messages-square" as IconName, href: `/${org}/chat`, count: s.chat.org + s.chat.project }] : []),
			{ key: "agents", label: "Agents", icon: "bot", href: `/${org}/settings/models`, count: s.agents || undefined },
			{ key: "people", label: "People", icon: "users", href: `/${org}/settings/members`, count: s.people },
			{ key: "integrations", label: "Integrations and logins", icon: "plug", href: `/${org}/settings/integrations`, count: s.integrations || undefined, ...(s.logins?.expired ? { status: "warn" as const } : {}) },
		];
		if (home.github) rows.push({ key: "github", label: `GitHub · ${home.github.login}`, icon: "folder-git-2", href: `/${org}/settings/integrations`, status: "ok" });
		sections.push({ key: "home-shared", label: "Shared across the org", rows });
	}
	if (home.machines.length)
		sections.push({
			key: "home-machines",
			label: "Machines",
			rows: home.machines.map((m) => ({ key: m.id, label: m.name, icon: MACHINE_ICON[m.kind], href: `/${org}/settings/machines`, ...(m.online ? { status: "ok" as const } : { count: "offline" }) })),
		});
	const label = worktrees === null ? plural(projects.length, "project") : `${plural(projects.length, "project")} · ${plural(worktrees, "worktree")}`;
	return { sections, items: [{ key: "home-projects", label, icon: "box" }] };
}
