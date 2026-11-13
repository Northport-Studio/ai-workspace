import type { IconName, SettingsEntry, SettingsScope } from "@yard/shared/ui";
import { accountUrl } from "#lib/account/tabs.ts";
import { ADMIN_SECTIONS } from "#lib/admin/sections.ts";
import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
import { RUNNER_TABS, runnerSettingsUrl } from "#lib/runners/settings-param.ts";
import { ACCOUNT_SECTIONS, SETTINGS_SECTIONS } from "#lib/format/settings-sections.ts";
import { SETTINGS_TABS, settingsUrl } from "./tabs.ts";

/**
 * The top bar's Settings menu: one scope per level (this workspace, its runner, the organisation, your account, and
 * instance admin for its admins), each listing the tabs of its settings dialog. Every entry is the page on screen with
 * the dialog's parameter (`?settings=`, `?runner=`, `?org-settings=`, `?account=`), so it opens over the page and you
 * stay where you were; instance admin is its own pages. Pure, so what each page offers is tested without one.
 */

/** Which level the page on screen is: the menu opens on its scope. */
export type SettingsPage = "workspace" | "org" | "admin";

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** What each tab is about, under its name, and the words "Find a setting" also matches. */
interface About {
	detail: string;
	icon: IconName;
	keywords?: string;
}

const WORKSPACE: Record<(typeof SETTINGS_TABS)[number]["value"], About> = {
	general: { detail: "Name, description, archive", icon: "gear", keywords: "rename delete" },
	agents: { detail: "Agents, your accounts, limits", icon: "user", keywords: "crew models instructions delegation" },
	repositories: { detail: "Connected repositories", icon: "repo", keywords: "github git" },
	runner: { detail: "Move to another runner", icon: "server", keywords: "machine move gpu" },
	resources: { detail: "CPU, memory, /dev/shm", icon: "sliders", keywords: "limits ram" },
	processes: { detail: "What runs in the box", icon: "activity", keywords: "ports services" },
	projects: { detail: "Defaults for new projects", icon: "layers", keywords: "closed" },
	actions: { detail: "Git, runs, agents", icon: "zap", keywords: "scripts workflows git remote runs" },
	access: { detail: "People and roles", icon: "users", keywords: "members invite share" },
	"field-access": { detail: "Who sees which fields", icon: "lock", keywords: "privacy" },
};

const RUNNER: Record<(typeof RUNNER_TABS)[number]["id"], About> = {
	general: { detail: "Name, kind, version", icon: "gear", keywords: "update rename" },
	agents: { detail: "Concurrency and load", icon: "activity", keywords: "cpu memory threshold" },
	queue: { detail: "Work waiting for room", icon: "list" },
	hosting: { detail: "Apps, domain, public URLs", icon: "globe", keywords: "ports dns" },
	network: { detail: "Direct connection", icon: "link", keywords: "ports url" },
	security: { detail: "Device and token", icon: "key", keywords: "rotate" },
	official: { detail: "Offer it to every organization", icon: "server", keywords: "promote official instance admin" },
};

const ORG: Record<string, About> = {
	general: { detail: "Name, address, logo", icon: "gear", keywords: "rename" },
	members: { detail: "People and invitations", icon: "users", keywords: "invite roles" },
	billing: { detail: "Plan, seats, invoices", icon: "key", keywords: "license payment" },
	repositories: { detail: "GitHub app", icon: "repo", keywords: "git" },
	models: { detail: "Which models agents use", icon: "sliders", keywords: "ai claude" },
	integrations: { detail: "Slack, Linear and others", icon: "link" },
	storage: { detail: "Backups and buckets", icon: "archive", keywords: "s3 git" },
	vault: { detail: "Shared secrets", icon: "lock", keywords: "keys tokens" },
	usage: { detail: "What agents used", icon: "activity", keywords: "cost tokens" },
	"api-keys": { detail: "Keys for the API", icon: "key", keywords: "tokens" },
};

const ACCOUNT: Record<(typeof ACCOUNT_SECTIONS)[number]["id"], About> = {
	profile: { detail: "Name, email, password", icon: "user" },
	license: { detail: "Your seat", icon: "key", keywords: "billing" },
	appearance: { detail: "Theme and text size", icon: "sun", keywords: "dark light theme" },
	context: { detail: "What agents know about you", icon: "note" },
	composer: { detail: "Long pasted text as a file", icon: "paperclip", keywords: "paste attach characters limit" },
	security: { detail: "Two-factor, passkeys, sessions", icon: "lock", keywords: "password 2fa" },
	email: { detail: "Notification settings", icon: "mail", keywords: "notifications" },
	agents: { detail: "Agent sign-ins and tokens", icon: "terminal", keywords: "claude codex" },
	github: { detail: "Your GitHub account", icon: "github" },
	integrations: { detail: "Your connected services", icon: "link" },
	"api-keys": { detail: "Your keys for the API", icon: "key", keywords: "tokens cli" },
};

const entry = (id: string, label: string, href: string, about: About | undefined, detail?: string): SettingsEntry => ({ id, label, href, icon: about?.icon ?? "gear", detail: detail ?? about?.detail, keywords: about?.keywords });

export interface SettingsMenuInput {
	/** The page on screen: every entry keeps it and adds its dialog's parameter. */
	url: URL | string;
	page: SettingsPage;
	/** The open workspace (workspace pages). */
	workspace?: { name: string; repoCount?: number } | null;
	/** The runner of the open workspace (workspace pages). */
	runner?: { id: string; name: string } | null;
	/** The organisation's runners (organisation pages), and where they are all listed. */
	runners?: { id: string; name: string }[] | null;
	runnersHref?: string;
	org?: { id: string; name: string } | null;
	/** An admin of the organisation: its admin-only sections show. */
	orgAdmin?: boolean;
	user?: { id: string; name: string } | null;
	/** An admin of the whole instance. */
	instanceAdmin?: boolean;
}

export function settingsScopes(input: SettingsMenuInput): SettingsScope[] {
	const { url } = input;
	const scopes: SettingsScope[] = [];
	if (input.workspace) {
		scopes.push({
			id: "workspace",
			label: "This workspace",
			detail: input.workspace.name,
			icon: "grid",
			entries: SETTINGS_TABS.map((tab) =>
				entry(
					tab.value,
					tab.label,
					settingsUrl(url, tab.value),
					WORKSPACE[tab.value],
					tab.value === "runner" && input.runner ? `${input.runner.name}, move to another` : tab.value === "repositories" && input.workspace?.repoCount !== undefined ? `${input.workspace.repoCount} connected` : undefined,
				),
			),
		});
	}
	if (input.runner) {
		const runner = input.runner;
		scopes.push({ id: "runner", label: "Runner", detail: runner.name, mono: true, icon: "server", entries: RUNNER_TABS.filter((tab) => tab.id !== "official").map((tab) => entry(tab.id, tab.label, runnerSettingsUrl(url, runner.id, tab.id), RUNNER[tab.id])) });
	} else if (input.runners) {
		// Organisation pages: one entry per runner, each its own settings, and the page that lists them all.
		scopes.push({
			id: "runner",
			label: "Runners",
			detail: plural(input.runners.length, "runner"),
			mono: true,
			icon: "server",
			entries: [
				...input.runners.map((r) => ({ id: r.id, label: r.name, href: runnerSettingsUrl(url, r.id), icon: "server" as const, detail: "Runner settings", keywords: "runner machine" })),
				...(input.runnersHref ? [{ id: "all", label: "All runners", href: input.runnersHref, icon: "grid" as const, detail: "Connect, update and compare", keywords: "runner machine connect" }] : []),
			],
		});
	}
	if (input.org) {
		const org = input.org;
		scopes.push({
			id: "org",
			label: "Organisation",
			detail: org.name,
			avatar: { name: org.name, seed: org.id },
			entries: [
				...SETTINGS_SECTIONS.filter((s) => !s.admin || input.orgAdmin).map((s) => entry(s.id, s.label, orgSettingsUrl(url, s.id), ORG[s.id])),
				...(input.runnersHref ? [{ id: "runners", label: "Runners", href: input.runnersHref, icon: "server" as const, detail: input.runners ? plural(input.runners.length, "runner") : "The organisation's machines", keywords: "machines hosting" }] : []),
			],
		});
	}
	if (input.user) {
		scopes.push({
			id: "account",
			label: "Your account",
			detail: input.user.name,
			avatar: { name: input.user.name, seed: input.user.id, round: true },
			entries: ACCOUNT_SECTIONS.map((s) => entry(s.id, s.label, accountUrl(url, s.id), ACCOUNT[s.id])),
		});
	}
	if (input.instanceAdmin) {
		scopes.push({
			id: "admin",
			label: "Instance admin",
			detail: "Only for instance admins",
			icon: "lock",
			divider: true,
			note: "Instance admin opens its own pages, outside the organisation.",
			entries: ADMIN_SECTIONS.map((s) => ({ id: s.id || "overview", label: s.label, href: s.id ? `/admin/${s.id}` : "/admin", icon: "lock" as const })),
		});
	}
	return scopes;
}

/** The scope the menu opens on: the level of the page on screen. */
export function pageScope(page: SettingsPage): string {
	return page === "workspace" ? "workspace" : page === "org" ? "org" : "admin";
}
