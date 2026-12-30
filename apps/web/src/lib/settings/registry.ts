/**
 * Every settings section (plan O §2.4, O9): its id, level, title, the words "Find a setting" knows it by, whether only
 * org admins may open it, and what draws it.
 *
 * Addresses (the route contract): the You and Org sections are `/[org]/settings/<id>`, one flat list of ids; a
 * project's are `/[org]/[KEY]/settings/<id>`. Old ids and the old dialogs' tabs go to these by the redirect table
 * (`@yard/shared/redirects`: `settings-section`, `settings-account`, `settings-project`).
 *
 * `draw` says which of today's sections draws it and what it is handed; a section without one has no page in the new
 * shell yet (it moves in a later O step) and shows the way to it in the classic view (`classic`).
 */
import type { Component } from "svelte";
import type { IconName } from "@yard/shared/ui/icons.ts";

export type SettingsLevel = "you" | "org" | "project";

/** What the page hands the section's component. */
export type SectionInput = "user" | "appearance" | "none" | "org" | "org-integrations" | "org-usage";

/** Where a section not drawn here yet is in the classic view: a dialog's section, a workspace settings tab, a page. */
export type ClassicPlace = { kind: "org"; section: string } | { kind: "account"; tab: string } | { kind: "project"; tab: string } | { kind: "runners" } | { kind: "mods" };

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
	draw?: { input: SectionInput; load: () => Promise<{ default: Component<any> }> };
	/** Where it is in the classic view, while it has no page here. */
	classic?: ClassicPlace;
}

const YOU: SettingsSectionDef[] = [
	{ id: "account", level: "you", title: "Account", icon: "user", description: "Your name, email and avatar.", keywords: ["profile", "name", "email", "avatar", "sign out", "log out"], draw: { input: "user", load: () => import("#lib/account/ProfileTab.svelte") } },
	{ id: "appearance", level: "you", title: "Appearance", icon: "palette", description: "Theme, size and font on this device.", keywords: ["theme", "dark", "light", "system", "font", "size", "compact", "comfortable", "motion"], draw: { input: "appearance", load: () => import("#lib/account/AppearanceTab.svelte") } },
	{ id: "agent-context", level: "you", title: "Agent context", icon: "brain", description: "What every agent you start is told about you.", keywords: ["context", "instructions", "about me", "rules", "prompt"], draw: { input: "none", load: () => import("#lib/account/ContextTab.svelte") } },
	{ id: "composer", level: "you", title: "Composer", icon: "message-square-text", description: "How the message box sends and what it attaches.", keywords: ["enter", "send", "shortcut", "message", "attach"], draw: { input: "none", load: () => import("#lib/account/ComposerTab.svelte") } },
	{ id: "security", level: "you", title: "Security", icon: "shield", description: "Password, two-factor, passkeys and sessions.", keywords: ["password", "two-factor", "2fa", "passkey", "recovery codes", "sessions", "totp"], draw: { input: "user", load: () => import("#lib/account/SecurityTab.svelte") } },
	{ id: "notifications", level: "you", title: "Notifications", icon: "bell", description: "Which emails Yard sends you.", keywords: ["email", "digest", "unsubscribe", "mentions", "assigned"], draw: { input: "user", load: () => import("#lib/account/EmailTab.svelte") } },
	{ id: "github-accounts", level: "you", title: "GitHub", icon: "github", description: "The GitHub accounts linked to you.", keywords: ["github", "link", "token", "pat", "identity"], draw: { input: "none", load: () => import("#lib/account/GithubTab.svelte") } },
	{ id: "agents", level: "you", title: "Agent accounts", icon: "bot", description: "Your own Claude, Codex and other model accounts.", keywords: ["claude", "codex", "model", "subscription", "api key", "connect a model", "accounts"], draw: { input: "none", load: () => import("#lib/account/AgentsTab.svelte") } },
	{ id: "logins", level: "you", title: "Logins", icon: "log-in", description: "Your own logins to other services.", keywords: ["integrations", "oauth", "connect", "services"], draw: { input: "none", load: () => import("#lib/account/IntegrationsTab.svelte") } },
	{ id: "personal-api-keys", level: "you", title: "API keys", icon: "key-round", description: "Keys for the CLI and scripts, as you.", keywords: ["token", "cli", "api", "key"], draw: { input: "none", load: () => import("#lib/account/ApiKeysTab.svelte") } },
	{ id: "personal-mods", level: "you", title: "Mods", icon: "puzzle", description: "The mods you switched on or off for yourself.", keywords: ["mods", "extensions", "plugins", "just me"], classic: { kind: "mods" } },
];

const ORG: SettingsSectionDef[] = [
	{ id: "general", level: "org", title: "General", icon: "settings", description: "Name, URL and what the org shares.", keywords: ["name", "slug", "url", "rename", "delete org", "feedback", "readable names"], draw: { input: "org", load: () => import("#lib/org-settings/GeneralSection.svelte") } },
	{ id: "members", level: "org", title: "Members", icon: "users", description: "People, roles, invites and email domains.", keywords: ["people", "invite", "role", "owner", "admin", "viewer", "guest", "domain", "link"], draw: { input: "org", load: () => import("#lib/org-settings/MembersSection.svelte") } },
	{ id: "github", level: "org", title: "GitHub app", icon: "folder-git-2", description: "The Yard app's installations and the repos it reaches.", keywords: ["github", "installation", "app", "repositories", "connect repos", "pull requests"], draw: { input: "org", load: () => import("#lib/org-settings/RepositoriesSection.svelte") } },
	{ id: "repos", level: "org", title: "Repos", icon: "git-branch", description: "Every repo attached to a project.", keywords: ["repositories", "worktrees", "draft prs", "main repo"], classic: { kind: "org", section: "repositories" } },
	{ id: "machines", level: "org", title: "Machines", icon: "hard-drive", description: "Computers and boxes that run work and keep files.", keywords: ["runner", "computer", "box", "connect a machine", "storage", "primary", "hosting", "wake"], classic: { kind: "runners" } },
	{ id: "models", level: "org", title: "Agents", icon: "bot", description: "The org's default agent, model and effort.", keywords: ["models", "default agent", "effort", "claude", "codex", "presets"], draw: { input: "org", load: () => import("#lib/org-settings/ModelsSection.svelte") } },
	{ id: "integrations", level: "org", title: "Integrations & logins", icon: "plug", description: "Services the org's agents and automations use.", keywords: ["oauth", "slack", "linear", "connect", "logins"], draw: { input: "org-integrations", load: () => import("#lib/org-settings/IntegrationsSection.svelte") } },
	{ id: "secrets", level: "org", title: "Secrets", icon: "lock", description: "Sealed values the runner hands to work.", keywords: ["vault", "secret", "env", "environment", "rotate", "seal"], draw: { input: "org", load: () => import("#lib/org-settings/VaultSection.svelte") } },
	{ id: "storage", level: "org", title: "Storage & git", icon: "database", description: "Where files are kept, and for how long.", keywords: ["buckets", "s3", "retention", "trash", "git"], draw: { input: "org", load: () => import("#lib/org-settings/StorageSection.svelte") } },
	{ id: "usage", level: "org", title: "Usage", icon: "chart-column", description: "Agent use and run minutes, by project.", keywords: ["cost", "tokens", "minutes", "spend", "limits"], admin: true, draw: { input: "org-usage", load: () => import("#lib/org-settings/UsageSection.svelte") } },
	{ id: "billing", level: "org", title: "Billing", icon: "credit-card", description: "Plan, invoices and add-ons.", keywords: ["plan", "invoice", "payment", "subscription", "backup"], admin: true },
	{ id: "api-keys", level: "org", title: "API keys", icon: "key-round", description: "Keys that act for the org.", keywords: ["token", "cli", "api", "key", "service"], admin: true, draw: { input: "org", load: () => import("#lib/org-settings/ApiKeysSection.svelte") } },
	{ id: "mods", level: "org", title: "Mods", icon: "puzzle", description: "Mods on for everyone in the org.", keywords: ["mods", "extensions", "plugins"], classic: { kind: "mods" } },
];

const PROJECT: SettingsSectionDef[] = [
	{ id: "general", level: "project", title: "General", icon: "settings-2", description: "Name, key, colour and logo.", keywords: ["name", "key", "colour", "color", "logo", "description"], classic: { kind: "project", tab: "general" } },
	{ id: "members", level: "project", title: "Members", icon: "users", description: "Who is in the project, and their role.", keywords: ["people", "access", "role", "invite", "guest"], classic: { kind: "project", tab: "access" } },
	{ id: "repos", level: "project", title: "Repos", icon: "git-branch", description: "The project's repos, main repo and who can edit.", keywords: ["repositories", "github", "worktrees", "main repo", "fork"], classic: { kind: "project", tab: "repositories" } },
	{ id: "access", level: "project", title: "Access to org resources", icon: "key-round", description: "Machines, secrets and logins the project may use.", keywords: ["runner", "machine", "secrets", "logins", "computer"], classic: { kind: "project", tab: "runner" } },
	{ id: "agents", level: "project", title: "Agents", icon: "bot", description: "The project's default agent and presets.", keywords: ["model", "default agent", "effort", "presets"], classic: { kind: "project", tab: "agents" } },
	{ id: "resources", level: "project", title: "Resources", icon: "cpu", description: "Limits for the project's work.", keywords: ["cpu", "memory", "limits", "concurrency"], classic: { kind: "project", tab: "resources" } },
	{ id: "processes", level: "project", title: "Processes", icon: "list-checks", description: "Long-running processes and dev servers.", keywords: ["dev server", "process", "ports", "start"], classic: { kind: "project", tab: "processes" } },
	{ id: "field-access", level: "project", title: "Field access", icon: "lock", description: "Who may see and change each field.", keywords: ["fields", "permissions", "hide"], classic: { kind: "project", tab: "field-access" } },
	{ id: "items", level: "project", title: "Items", icon: "circle-dot", description: "Statuses, labels and item kinds.", keywords: ["statuses", "labels", "issues", "tasks", "workflow"], classic: { kind: "project", tab: "projects" } },
	{ id: "automations", level: "project", title: "Automations", icon: "workflow", description: "The project's actions and their defaults.", keywords: ["actions", "cron", "webhook", "schedule"], classic: { kind: "project", tab: "actions" } },
	{ id: "api-keys", level: "project", title: "API keys", icon: "key-round", description: "Keys scoped to this project.", keywords: ["token", "cli", "api", "key"], classic: { kind: "project", tab: "general" } },
	{ id: "mods", level: "project", title: "Mods", icon: "puzzle", description: "The project's mods.", keywords: ["mods", "extensions", "plugins"], classic: { kind: "mods" } },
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

/** The way to a section in the classic view (`?shell=old`), while it has no page here. */
export function classicHref(org: string, place: ClassicPlace, project?: { slug: string; key: string | null } | null): string {
	switch (place.kind) {
		case "org":
			return `/${org}?org-settings=${place.section}&shell=old`;
		case "account":
			return `/${org}?account=${place.tab}&shell=old`;
		case "runners":
			return `/${org}?runners&shell=old`;
		case "project":
			return project ? `/${org}/w/${project.slug}?settings=${place.tab}&shell=old` : `/${org}?shell=old`;
		case "mods":
			return project?.key ? `/${org}/${project.key}/mods` : `/${org}/mods`;
	}
}
