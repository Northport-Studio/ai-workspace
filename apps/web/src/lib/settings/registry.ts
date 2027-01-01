/**
 * Every settings section (plan O §2.4, O9): its id, level, title, the words "Find a setting" knows it by, whether only
 * org admins may open it, and what draws it.
 *
 * Addresses (the route contract): the You and Org sections are `/[org]/settings/<id>`, one flat list of ids; a
 * project's are `/[org]/[KEY]/settings/<id>`. Old ids and the old dialogs' tabs go to these by the redirect table
 * (`@yard/shared/redirects`: `settings-section`, `settings-account`, `settings-project`).
 *
 * `draw` says which of today's sections draws it and what it is handed. A section without one is drawn by the page
 * (Danger zone), or lives on another page (`classic`: the Mods page).
 */
import type { Component } from "svelte";
import type { SettingsForm } from "@yard/shared/ui";
import type { IconName } from "@yard/shared/ui/icons.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import type { SettingsTab } from "./tabs.ts";

export type SettingsLevel = "you" | "org" | "project";

/**
 * What the page hands the section's component. `system`: the system `draw.system` makes for it (as `system`), with
 * `orgState` and `ctx`.
 */
export type SectionInput = "user" | "appearance" | "none" | "org" | "org-integrations" | "org-usage" | "system";

/** What a section's system is made from (`draw.system`): the org, the project in scope, and the page's form slot. */
export interface SectionContext {
	org: string;
	orgState: OrgState;
	project: { id: string; slug: string; key: string | null; name: string } | null;
	phone: () => boolean;
	/** A section with a Save button registers its form: the page head shows the count, Discard and Save. Answers the unregister. */
	register: (form: SettingsForm<Record<string, unknown>>, write: (values: Record<string, unknown>, changed: string[]) => Promise<Record<string, unknown> | void>) => () => void;
}

/** A section's system module: `create` makes what its component is handed as `system`. */
export interface SectionSystemModule {
	create: (ctx: SectionContext) => object;
}

/** The page a section lives on instead of here: the Mods page. */
export type ClassicPlace = { kind: "mods" };

export interface SettingsSectionDef {
	id: string;
	level: SettingsLevel;
	title: string;
	icon: IconName;
	/** One line under the title, and words for the search. */
	description: string;
	/** More words "Find a setting" matches: the settings inside the section. */
	keywords: readonly string[];
	/** Only org admins (and owners) may open it; others see it disabled. */
	admin?: boolean;
	/** The component that draws it, loaded when the section opens, and what it is handed. */
	draw?: { input: SectionInput; load: () => Promise<{ default: Component<any> }>; system?: () => Promise<SectionSystemModule> };
	/** The page it lives on instead (Mods). */
	classic?: ClassicPlace;
}

const YOU: SettingsSectionDef[] = [
	{ id: "account", level: "you", title: "Account", icon: "user", description: "Your name, email and avatar.", keywords: ["profile", "name", "email", "avatar", "sign out", "log out"], draw: { input: "system", load: () => import("./sections/account/AccountSection.svelte"), system: () => import("./sections/account/account.svelte.ts") } },
	{ id: "appearance", level: "you", title: "Appearance", icon: "palette", description: "Theme, text size, font and motion.", keywords: ["theme", "dark", "light", "system", "font", "size", "compact", "comfortable", "motion"], draw: { input: "system", load: () => import("./sections/appearance/AppearanceSection.svelte"), system: () => import("./sections/appearance/appearance.svelte.ts") } },
	{ id: "my-features", level: "you", title: "Features", icon: "sliders-horizontal", description: "The features you hide for yourself in this org.", keywords: ["features", "hide", "hide for me", "calendar", "insights", "feedback", "preview", "switches"], draw: { input: "system", load: () => import("./sections/my-features/MyFeaturesSection.svelte"), system: () => import("./sections/my-features/my-features.svelte.ts") } },
	{ id: "agent-context", level: "you", title: "Agent context", icon: "brain", description: "What every agent you start is told about you.", keywords: ["context", "instructions", "about me", "rules", "prompt"], draw: { input: "system", load: () => import("./sections/agent-context/AgentContextSection.svelte"), system: () => import("./sections/agent-context/agent-context.svelte.ts") } },
	{ id: "composer", level: "you", title: "Composer", icon: "message-square-text", description: "How the message box sends and what it attaches.", keywords: ["enter", "send", "shortcut", "message", "attach"], draw: { input: "system", load: () => import("./sections/composer/ComposerSection.svelte"), system: () => import("./sections/composer/composer.svelte.ts") } },
	{ id: "security", level: "you", title: "Security", icon: "shield", description: "Password, two-factor, passkeys and sessions.", keywords: ["password", "two-factor", "2fa", "passkey", "recovery codes", "sessions", "totp"], draw: { input: "system", load: () => import("./sections/security/SecuritySection.svelte"), system: () => import("./sections/security/security.svelte.ts") } },
	{ id: "notifications", level: "you", title: "Notifications", icon: "bell", description: "What you hear about, in the Inbox and by email.", keywords: ["email", "inbox", "digest", "unsubscribe", "mentions", "assigned"], draw: { input: "system", load: () => import("./sections/notifications/NotificationsSection.svelte"), system: () => import("./sections/notifications/notifications.svelte.ts") } },
	{ id: "github-accounts", level: "you", title: "GitHub", icon: "github", description: "The GitHub accounts linked to you.", keywords: ["github", "link", "token", "pat", "identity"], draw: { input: "system", load: () => import("./sections/github-accounts/GithubAccountsSection.svelte"), system: () => import("./sections/github-accounts/github-accounts.svelte.ts") } },
	{ id: "agents", level: "you", title: "Agent accounts", icon: "bot", description: "Your own Claude, Codex and other model accounts.", keywords: ["claude", "codex", "model", "subscription", "api key", "connect a model", "accounts"], draw: { input: "system", load: () => import("./sections/agent-accounts/AgentAccountsSection.svelte"), system: () => import("./sections/agent-accounts/agent-accounts.svelte.ts") } },
	{ id: "logins", level: "you", title: "Logins", icon: "log-in", description: "Your own logins to other services.", keywords: ["integrations", "oauth", "connect", "services"], draw: { input: "none", load: () => import("#lib/account/IntegrationsTab.svelte") } },
	{ id: "personal-api-keys", level: "you", title: "API keys", icon: "key-round", description: "Keys for the CLI and scripts, as you.", keywords: ["token", "cli", "api", "key"], draw: { input: "none", load: () => import("#lib/account/ApiKeysTab.svelte") } },
	{ id: "personal-mods", level: "you", title: "Mods", icon: "puzzle", description: "The mods you switched on or off for yourself.", keywords: ["mods", "extensions", "plugins", "just me"], classic: { kind: "mods" } },
];

const ORG: SettingsSectionDef[] = [
	{ id: "general", level: "org", title: "General", icon: "settings", description: "Name, URL and what the org shares.", keywords: ["name", "slug", "url", "rename", "delete org", "feedback", "readable names"], draw: { input: "system", load: () => import("./sections/org-general/OrgGeneralSection.svelte"), system: () => import("./sections/org-general/org-general.svelte.ts") } },
	{ id: "members", level: "org", title: "Members", icon: "users", description: "People, roles, invites and email domains.", keywords: ["people", "invite", "role", "owner", "admin", "viewer", "guest", "domain", "link"], draw: { input: "system", load: () => import("./sections/people/PeopleSection.svelte"), system: () => import("./sections/people/people.svelte.ts") } },
	{ id: "github", level: "org", title: "GitHub app", icon: "folder-git-2", description: "The Yard app's installations and the repos it reaches.", keywords: ["github", "installation", "app", "repositories", "connect repos", "pull requests"], draw: { input: "system", load: () => import("./sections/org-github/OrgGithubSection.svelte"), system: () => import("./sections/org-github/org-github.svelte.ts") } },
	{ id: "repos", level: "org", title: "Repos", icon: "git-branch", description: "Every repo attached to a project.", keywords: ["repositories", "worktrees", "draft prs", "main repo"], draw: { input: "system", load: () => import("./sections/repos/ReposSection.svelte"), system: () => import("./sections/repos/repos.svelte.ts") } },
	{ id: "machines", level: "org", title: "Machines", icon: "hard-drive", description: "Computers and boxes that run work and keep files.", keywords: ["runner", "computer", "box", "connect a machine", "storage", "primary", "hosting", "wake"], draw: { input: "system", load: () => import("./sections/machines/MachinesSection.svelte"), system: () => import("./sections/machines/machines.svelte.ts") } },
	{ id: "models", level: "org", title: "Agents", icon: "bot", description: "The org's default agent, model and effort.", keywords: ["models", "default agent", "effort", "claude", "codex", "presets"], draw: { input: "system", load: () => import("./sections/org-agents/OrgAgentsSection.svelte"), system: () => import("./sections/org-agents/org-agents.svelte.ts") } },
	{ id: "integrations", level: "org", title: "Integrations & logins", icon: "plug", description: "Services the org's agents and automations use.", keywords: ["oauth", "slack", "linear", "connect", "logins"], draw: { input: "org-integrations", load: () => import("#lib/org-settings/IntegrationsSection.svelte") } },
	{ id: "secrets", level: "org", title: "Secrets", icon: "lock", description: "Sealed values the runner hands to work.", keywords: ["vault", "secret", "env", "environment", "rotate", "seal"], draw: { input: "org", load: () => import("#lib/org-settings/VaultSection.svelte") } },
	{ id: "storage", level: "org", title: "Storage & git", icon: "database", description: "Where files are kept, and for how long.", keywords: ["buckets", "s3", "retention", "trash", "git"], draw: { input: "org", load: () => import("#lib/org-settings/StorageSection.svelte") } },
	{ id: "usage", level: "org", title: "Usage", icon: "chart-column", description: "Agent use and run minutes, by project.", keywords: ["cost", "tokens", "minutes", "spend", "limits"], admin: true, draw: { input: "system", load: () => import("./sections/usage/UsageSection.svelte"), system: () => import("./sections/usage/usage.svelte.ts") } },
	{ id: "billing", level: "org", title: "Billing", icon: "credit-card", description: "Plan, invoices and add-ons.", keywords: ["plan", "invoice", "payment", "subscription", "backup"], admin: true, draw: { input: "system", load: () => import("./sections/billing/BillingSection.svelte"), system: () => import("./sections/billing/billing.svelte.ts") } },
	{ id: "api-keys", level: "org", title: "API keys", icon: "key-round", description: "Keys that act for the org.", keywords: ["token", "cli", "api", "key", "service"], admin: true, draw: { input: "org", load: () => import("#lib/org-settings/ApiKeysSection.svelte") } },
	{ id: "features", level: "org", title: "Features", icon: "sliders-horizontal", description: "Calendar, insights, feedback and preview, on or off.", keywords: ["calendar", "insights", "feedback", "preview", "turn off", "hide", "switch"], draw: { input: "system", load: () => import("./sections/features/FeaturesSection.svelte"), system: () => import("./sections/features/features.svelte.ts").then((m) => ({ create: m.createOrg })) } },
	{ id: "mods", level: "org", title: "Mods", icon: "puzzle", description: "Add-ons on for everyone in the org.", keywords: ["mods", "extensions", "plugins", "add-ons", "integrations"], classic: { kind: "mods" } },
];

/** A project section drawn by an old workspace settings tab, over the project's session (`sections/project-tab`). */
const oldTab = (tab: SettingsTab): SettingsSectionDef["draw"] => ({
	input: "system",
	load: () => import("./sections/project-tab/ProjectTabSection.svelte"),
	system: () => import("./sections/project-tab/project-tab.svelte.ts").then((m) => m.tab(tab)),
});

const PROJECT: SettingsSectionDef[] = [
	{ id: "general", level: "project", title: "General", icon: "settings-2", description: "Name, key, colour and logo.", keywords: ["name", "key", "colour", "color", "logo", "description"], draw: { input: "system", load: () => import("./sections/project-general/ProjectGeneralSection.svelte"), system: () => import("./sections/project-general/project-general.svelte.ts") } },
	{ id: "work", level: "project", title: "Work settings", icon: "sliders-horizontal", description: "Verification, automatic approvals, pushes, pull requests and worktrees.", keywords: ["verification", "approve", "push", "pull request", "worktree", "archive"], draw: oldTab("general") },
	{ id: "members", level: "project", title: "Members", icon: "users", description: "Who is in the project, and their role.", keywords: ["people", "access", "role", "invite", "guest"], draw: { input: "system", load: () => import("./sections/project-members/ProjectMembersSection.svelte"), system: () => import("./sections/project-members/project-members.svelte.ts") } },
	{ id: "repos", level: "project", title: "Repos", icon: "git-branch", description: "The project's repos, main repo and who can edit.", keywords: ["repositories", "github", "worktrees", "main repo", "fork"], draw: { input: "system", load: () => import("./sections/project-repos/ProjectReposSection.svelte"), system: () => import("./sections/project-repos/project-repos.svelte.ts") } },
	{ id: "access", level: "project", title: "Access to org resources", icon: "key-round", description: "Machines, secrets and logins the project may use.", keywords: ["runner", "machine", "secrets", "logins", "computer"], draw: { input: "system", load: () => import("./sections/project-access/ProjectAccessSection.svelte"), system: () => import("./sections/project-access/project-access.svelte.ts") } },
	{ id: "agents", level: "project", title: "Agents", icon: "bot", description: "The project's default agent and presets.", keywords: ["model", "default agent", "effort", "presets"], draw: oldTab("agents") },
	{ id: "resources", level: "project", title: "Resources", icon: "cpu", description: "Limits for the project's work.", keywords: ["cpu", "memory", "limits", "concurrency"], draw: oldTab("resources") },
	{ id: "processes", level: "project", title: "Processes", icon: "list-checks", description: "Long-running processes and dev servers.", keywords: ["dev server", "process", "ports", "start"], draw: oldTab("processes") },
	{ id: "field-access", level: "project", title: "Field access", icon: "lock", description: "Who may see and change each field.", keywords: ["fields", "permissions", "hide"], draw: oldTab("field-access") },
	{ id: "items", level: "project", title: "Items", icon: "circle-dot", description: "Statuses, labels and item kinds.", keywords: ["statuses", "labels", "issues", "tasks", "workflow"], draw: oldTab("projects") },
	{ id: "automations", level: "project", title: "Automations", icon: "workflow", description: "The project's actions and their defaults.", keywords: ["actions", "cron", "webhook", "schedule"], draw: oldTab("actions") },

	{ id: "features", level: "project", title: "Features", icon: "sliders-horizontal", description: "Calendar, insights, feedback and preview for this project.", keywords: ["calendar", "insights", "feedback", "preview", "turn off", "hide", "switch"], draw: { input: "system", load: () => import("./sections/features/FeaturesSection.svelte"), system: () => import("./sections/features/features.svelte.ts").then((m) => ({ create: m.createProject })) } },
	{ id: "mods", level: "project", title: "Mods", icon: "puzzle", description: "The project's add-ons.", keywords: ["mods", "extensions", "plugins", "add-ons", "integrations"], draw: { input: "system", load: () => import("./sections/project-mods/ProjectModsSection.svelte"), system: () => import("./sections/project-mods/project-mods.svelte.ts") } },
	{ id: "danger", level: "project", title: "Danger zone", icon: "octagon-alert", description: "Archive, transfer or delete the project.", keywords: ["delete", "archive", "transfer", "remove"] },
];

export const SETTINGS_SECTIONS: readonly SettingsSectionDef[] = [...YOU, ...ORG, ...PROJECT];

/** The You and Org sections, which share `/[org]/settings/<id>`. */
export const ORG_PAGE_SECTIONS: readonly SettingsSectionDef[] = [...YOU, ...ORG];
export const PROJECT_SECTIONS: readonly SettingsSectionDef[] = PROJECT;

/** The section a `/[org]/settings/<id>` (`level` you or org) or `/[org]/[KEY]/settings/<id>` (project) names. */
export function sectionById(id: string, level: "org-page" | "project"): SettingsSectionDef | undefined {
	return (level === "project" ? PROJECT_SECTIONS : ORG_PAGE_SECTIONS).find((s) => s.id === id);
}

/** Where settings open when no section is named: the org's General, or the project's. */
export const DEFAULT_SECTION = "general";

/** A section's address. `projectKey` for a project section. */
export function sectionHref(org: string, section: Pick<SettingsSectionDef, "id" | "level">, projectKey?: string | null): string {
	return section.level === "project" ? `/${org}/${projectKey}/settings/${section.id}` : `/${org}/settings/${section.id}`;
}

/** The page a section lives on instead (the Mods page: the project's, or the org's). */
export function classicHref(org: string, _place: ClassicPlace, project?: { slug: string; key: string | null } | null): string {
	return project?.key ? `/${org}/${project.key}/mods` : `/${org}/mods`;
}
