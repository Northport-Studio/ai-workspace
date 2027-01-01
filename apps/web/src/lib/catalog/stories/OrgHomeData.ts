/**
 * Fixtures for the org home (O3) and New project (O5) stories: Northport's projects, machines, agents and next runs,
 * and what the New project dialog offers. Plain data with a fixed clock, so screenshots do not change between runs.
 */
import type { AgentAccount, OrgHome, OrgHomeProject, ProjectTemplate, Repo, SecretNameView } from "@yard/shared/contract";
import type { NewProjectSources } from "#lib/project-new/new-project.svelte.ts";
import type { Runner } from "#lib/state/runners.svelte.ts";
import type { ProjectDto as WorkspaceDto } from "#lib/project/project-context.svelte.ts";

const T0 = Date.UTC(2026, 11, 30, 9, 41, 0);
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();

const card = (n: number, name: string, key: string, colour: OrgHomeProject["colour"], over: Partial<OrgHomeProject> = {}): OrgHomeProject => ({
	id: `ws_home${n}`,
	slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
	key,
	name,
	colour,
	position: n,
	status: "ready",
	machine: { id: "rn_studio", name: "Studio Mac", online: true },
	counts: { openItems: 12 + n, needsYou: 0, docs: 4 + n, runsToday: n, running: 0, prototypes: n % 3, automations: n, apps: n % 2, repos: n === 5 ? 0 : 1 + (n % 2) },
	updatedAt: at(-30 * n),
	...over,
});

export const HOME: OrgHome = {
	org: { id: "org_demo", slug: "northport", name: "Northport" },
	guest: false,
	projects: [
		card(1, "Website", "WEB", "blue", { counts: { openItems: 18, needsYou: 2, docs: 9, runsToday: 4, running: 1, prototypes: 3, automations: 4, apps: 1, repos: 2 } }),
		card(2, "Gull app", "GULL", "teal", { counts: { openItems: 31, needsYou: 3, docs: 12, runsToday: 2, running: 0, prototypes: 1, automations: 2, apps: 1, repos: 1 } }),
		card(3, "Shed", "SHED", "amber", { cycle: { name: "Cycle 4", endsOn: "2027-01-09" }, failingTests: 0, liveApps: 1 }),
		card(4, "Billing", "BILL", "violet", { status: "provisioning", machine: { id: "rn_box", name: "Build box", online: true } }),
		card(5, "Field notes", "NOTE", "green", { machine: null, liveApps: 1 }),
	],
	shared: { inbox: 7, people: 9, agents: 3, integrations: 4, machines: { online: 2, total: 3 }, chat: { org: 3, project: 6 }, logins: { total: 3, expired: 1 }, secrets: 5, guests: 2 },
	agents: [
		{ id: "ag_1", name: "Ada", provider: "claude", model: "claude-opus-5-5", task: { ref: "WEB-41", title: "Pricing page copy", projectKey: "WEB", machine: "Studio Mac" } },
		{ id: "ag_2", name: "Rowan", provider: "codex", model: "gpt-5", task: null },
	],
	nextRuns: [
		{ automationId: "au_1", slug: "nightly-build", title: "Nightly build", projectKey: "WEB", at: at(80), trigger: "schedule", health: "up", machine: "Build box" },
		{ automationId: "au_2", slug: "triage", title: "Triage the inbox", projectKey: null, at: at(200), trigger: "webhook", health: "degraded", machine: "Studio Mac" },
	],
	machines: [
		{ id: "rn_studio", name: "Studio Mac", kind: "computer", online: true, lastSeenAt: at(0), cpuPercent: 34 },
		{ id: "rn_box", name: "Build box", kind: "box", online: true, lastSeenAt: at(-1), cpuPercent: 71 },
		{ id: "rn_laptop", name: "Office iMac", kind: "computer", online: false, lastSeenAt: at(-180), canManage: true },
		{ id: "rn_phone", name: "Hannah's phone", kind: "phone", online: false, lastSeenAt: at(-600) },
	],
	activity: [
		{ id: "it_41", kind: "item", ref: "WEB-41", title: "Pricing page copy", projectKey: "WEB", status: "agents_working", at: at(-12), actor: { name: "Ada", agent: true } },
		{ id: "it_108", kind: "item", ref: "GULL-108", title: "Crash on resume", projectKey: "GULL", status: "in_progress", at: at(-40), actor: { name: "Hannah Lee", agent: false } },
		{ id: "it_7", kind: "item", ref: "SHED-7", title: "Order the timber", projectKey: "SHED", status: "done", at: at(-180), actor: { name: "Sam Ortiz", agent: false } },
	],
	needsYou: 5,
	github: { login: "northport", repos: 6 },
	members: [
		{ id: "u1", name: "Hannah Lee" },
		{ id: "u2", name: "Sam Ortiz" },
		{ id: "u3", name: "Priya Shah" },
		{ id: "u4", name: "Leo Brandt" },
		{ id: "u5", name: "Mina Cho" },
		{ id: "u6", name: "Theo Grant" },
		{ id: "u7", name: "Ines Duval" },
	],
	templates: [
		{ slug: "software", name: "Software" },
		{ slug: "research", name: "Research" },
	],
	automations: 9,
	runDefault: "own_machine",
};

/** An org with nothing in it yet: the first-run state. */
export const EMPTY_HOME: OrgHome = { ...HOME, github: null, members: [], automations: 0, projects: [], agents: [], nextRuns: [], machines: [], activity: [], needsYou: 0, shared: { inbox: 0, people: 1, agents: 0, integrations: 0, machines: { online: 0, total: 0 } } };

export const ARCHIVED = [{ id: "ws_old1", slug: "old-site", name: "Old site", archivedAt: at(-60 * 24 * 9) }] as unknown as WorkspaceDto[];

const template = (n: number, slug: string, name: string, description: string, parts: ProjectTemplate["parts"], repos: ProjectTemplate["repos"] = []): ProjectTemplate => ({
	id: `pt_${n}`,
	orgId: null,
	builtIn: true,
	slug,
	name,
	description,
	parts,
	repos,
	automations: [],
	items: [],
	createdAt: at(-60 * 24 * 90),
});

export const SOURCES: NewProjectSources = {
	templates: [
		template(1, "software", "Software", "Items, docs, a channel, automations and an app, with the repos you pick", ["items", "docs", "files", "channel", "automations", "app"], [
			{ kind: "worktree", name: "web", base: "main" },
			{ kind: "new", name: "infra" },
		]),
		template(2, "research", "Research", "Docs, files and photos for notes in the field", ["docs", "files", "photos", "channel"]),
	],
	runners: [
		{ id: "rn_studio", name: "Studio Mac", kind: "personal", online: true },
		{ id: "rn_box", name: "Build box", kind: "shared", online: true },
		{ id: "rn_phone", name: "Hannah's phone", kind: "personal", online: false },
	] as unknown as Runner[],
	accounts: [
		{ id: "aa_1", label: "Claude (work)", provider: "claude", status: "active", isActive: true },
		{ id: "aa_2", label: "Codex", provider: "codex", status: "active", isActive: true },
	] as unknown as AgentAccount[],
	secrets: [
		{ id: "sn_1", name: "STRIPE_KEY", projectId: null },
		{ id: "sn_2", name: "SENTRY_DSN", projectId: null },
		{ id: "sn_3", name: "NPM_TOKEN", projectId: null },
	] as unknown as SecretNameView[],
	repos: [
		{ id: "rp_1", slug: "web", fullName: "northport/web", defaultBranch: "main" },
		{ id: "rp_2", slug: "gull-ios", fullName: "northport/gull-ios", defaultBranch: "main" },
		{ id: "rp_3", slug: "design-tokens", fullName: "northport/design-tokens", defaultBranch: "trunk" },
	] as unknown as Repo[],
	takenKeys: ["WEB", "GULL", "SHED", "BILL", "NOTE"],
};

/** No machine online: the dialog says so and offers Connect a machine. */
export const OFFLINE_SOURCES: NewProjectSources = { ...SOURCES, runners: SOURCES.runners.map((r) => ({ ...r, online: false })) };
