/**
 * The top bar's system: who is here and where, the switcher's lists, the Settings menu, the account panel. The route
 * hands it the organisation and the workspace; call while the component starts.
 */
import { goto } from "$app/navigation";
import { page } from "$app/state";
import type { AccountPanelLink, ContextOrg, NavMenuAction } from "@yard/shared/ui";
import { accountUrl } from "#lib/account/tabs.ts";
import { readOnlyText } from "#lib/format/billing.ts";
import { ROLE_LABEL } from "#lib/format/nav.ts";
import { formatKeys, hotkeys, KEYS } from "#lib/hotkeys.svelte.ts";
import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
import { HOTKEYS_DOCS } from "#lib/palette/palette.svelte.ts";
import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
import { settingsScopes, type SettingsPage } from "#lib/settings/settings-menu.ts";
import { appearance, type Theme } from "#lib/state/appearance.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import { findOrgState } from "#lib/state/orgs.svelte.ts";
import { viewport } from "#lib/state/viewport.svelte.ts";
import type { WorkspaceDto } from "#lib/state/workspace.svelte.ts";
import type { WorkspaceNav } from "./nav.svelte.ts";
import { orgRunnerPill, runnerOther } from "./top-bar.ts";

export interface AppTopBarProps {
	nav: WorkspaceNav;
	orgSlug: string;
	org: { id: string; name: string; role: string } | null;
	workspace: WorkspaceDto | null;
	admin: boolean;
	instanceAdmin: boolean;
	onfeedback?: () => void;
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const roleLabel = (role: string) => ROLE_LABEL[role as keyof typeof ROLE_LABEL] ?? role;

export function appTopBar(props: () => AppTopBarProps) {
	const nav = $derived(props().nav);
	const orgSlug = $derived(props().orgSlug);
	const org = $derived(props().org);
	const workspace = $derived(props().workspace);
	const admin = $derived(props().admin);
	const instanceAdmin = $derived(props().instanceAdmin);

	let accountOpen = $state(false);
	const searchKeys = $derived(formatKeys(KEYS.palette));
	const phone = $derived(viewport.phone);
	/** Which level the page is: the switcher, the runner pill and where the Settings menu opens follow it. */
	const level = $derived<SettingsPage>(instanceAdmin ? "admin" : workspace ? "workspace" : "org");

	// Read-only for lack of a license: a strip under this bar on every page of the organization, workspaces included.
	const orgState = findOrgState();
	const billing = $derived(orgState?.billing.billing ?? null);
	const readOnly = $derived(readOnlyText(billing, org?.name ?? orgSlug));

	const orgName = $derived(org?.name ?? orgSlug);

	// ── The switcher: the person's organisations at the left, this organisation's workspaces at the right. On the
	// admin pages it is one "Instance admin" button that lists the organisations. ──
	const query = $derived(nav.queries.workspace);
	const orgQuery = $derived(instanceAdmin ? nav.queries.org : query);
	const orgs = $derived<ContextOrg[]>(
		auth.orgs
			.filter((o) => !orgQuery.trim() || o.name.toLowerCase().includes(orgQuery.trim().toLowerCase()) || o.id === org?.id)
			.map((o) => ({
				id: o.id,
				name: o.id === org?.id ? orgName : o.name,
				href: `/${o.slug}`,
				detail: o.id === org?.id && nav.workspaces.loaded ? `${roleLabel(o.role)} · ${plural(nav.workspaces.workspaces.length, "workspace")}` : o.id in nav.previewWorkspaces ? `${roleLabel(o.role)} · ${plural(nav.previewWorkspaces[o.id]!.length, "workspace")}` : roleLabel(o.role),
				current: o.id === org?.id,
			})),
	);
	const workspaces = $derived(nav.workspaceGroups(workspace?.id ?? null, workspace ?? undefined)[0]?.items ?? []);
	const orgActions = $derived(instanceAdmin ? nav.orgActions(false, "") : nav.orgActions(admin, orgSettingsUrl(page.url.href, "general")));

	// ── The runner pill: how many runners the organisation has ──
	const runnersHref = $derived(`/${orgSlug}/runners`);
	const orgRunner = $derived.by(() => {
		if (level !== "org" || !nav.runners.loaded) return null;
		return {
			...orgRunnerPill(nav.runners.runners),
			tip: "The organisation's runners",
			others: nav.runners.runners.map((r) => runnerOther(r, runnerSettingsUrl(page.url.href, r.id))),
			othersLabel: "Runners",
			allHref: runnersHref,
			connectHref: admin ? `${runnersHref}?register=1` : undefined,
		};
	});

	// ── Settings: one scope per level, opening on the page's own ──
	const settingsMenu = $derived(
		settingsScopes({
			url: page.url.href,
			page: level,
			workspace: workspace ? { name: workspace.name, repoCount: workspace.repoCount } : null,
			runner: level === "workspace" && workspace?.runner ? { id: workspace.runner.id, name: workspace.runner.name } : null,
			runners: level === "org" && nav.runners.loaded ? nav.runners.runners : null,
			runnersHref: level === "admin" ? undefined : runnersHref,
			org: org ? { id: org.id, name: orgName } : null,
			orgAdmin: admin,
			user: auth.user ? { id: auth.user.id, name: auth.user.name } : null,
			instanceAdmin: !!auth.user?.isAdmin,
		}),
	);

	// ── The account: you, your organisation and whether you can edit there, and your own settings ──
	const standing = $derived(!billing?.enabled ? null : billing.enterprise ? "Enterprise" : billing.caller.licensed ? "Licensed" : billing.caller.free ? "Owner" : "Read-only");
	const accountOrg = $derived(
		org
			? {
					id: org.id,
					name: orgName,
					detail: [roleLabel(org.role), standing].filter(Boolean).join(" · "),
				}
			: null,
	);
	const orgLinks = $derived<AccountPanelLink[]>([
		{ id: "members", label: "Members", icon: "users", href: orgSettingsUrl(page.url.href, "members") },
		{ id: "runners", label: nav.runners.loaded ? `Runners · ${nav.runners.runners.length}` : "Runners", icon: "server", href: `/${orgSlug}/runners` },
		...(admin
			? [
					{ id: "billing", label: "Billing", icon: "key" as const, href: orgSettingsUrl(page.url.href, "billing") },
					{ id: "org-settings", label: "Settings", icon: "gear" as const, href: orgSettingsUrl(page.url.href, "general") },
				]
			: []),
	]);
	const accountLinks = $derived<AccountPanelLink[]>([
		{ id: "profile", label: "Profile and account", icon: "user", href: accountUrl(page.url.href, "profile") },
		{ id: "email", label: "Notification settings", icon: "bell", href: accountUrl(page.url.href, "email") },
		{ id: "agents", label: "API tokens and agents", icon: "key", href: accountUrl(page.url.href, "agents") },
		{ id: "docs", label: "Docs", icon: "help", href: "/docs", external: true, divider: true },
		...(phone ? [] : [{ id: "shortcuts", label: "Keyboard shortcuts", icon: "grid" as const, href: HOTKEYS_DOCS }]),
		...(props().onfeedback ? [{ id: "feedback", label: "Send feedback", icon: "megaphone" as const }] : []),
	]);

	$effect(() => {
		// "Runners · 2" in a phone's account panel, and the runners of the Settings menu: read when either opens.
		if ((accountOpen || nav.menu === "settings") && org?.id) void nav.runners.load();
	});

	$effect(() => hotkeys.register([{ keys: KEYS.settingsMenu, label: "Open the Settings menu", group: "General", when: () => !phone, run: () => nav.toggle("settings", true) }]));

	return {
		get accountOpen() { return accountOpen; },
		set accountOpen(value) { accountOpen = value; },
		get searchKeys() { return searchKeys; },
		get phone() { return phone; },
		get level() { return level; },
		get readOnly() { return readOnly; },
		get orgName() { return orgName; },
		get orgQuery() { return orgQuery; },
		get orgs() { return orgs; },
		get workspaces() { return workspaces; },
		get switcherActions(): NavMenuAction[] { return nav.workspaceMenuActions(true).filter((a) => a.id !== "all"); },
		get orgActions() { return orgActions; },
		get orgRunner() { return orgRunner; },
		get settingsMenu() { return settingsMenu; },
		get accountOrg() { return accountOrg; },
		get orgLinks() { return orgLinks; },
		get accountLinks() { return accountLinks; },
		get user() { return auth.user; },
		get theme() { return appearance.theme; },
		setTheme: (theme: Theme) => appearance.setTheme(theme),
		previewOrg: (id: string) => nav.previewOrg(auth.orgs.find((a) => a.id === id) ?? null),
		async signOut() {
			if (await auth.signOut()) await goto("/signin");
		},
	};
}
