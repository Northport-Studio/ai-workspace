<script lang="ts">
	/*
	 * The one top bar of the app, the same on organisation, workspace and admin pages: the logo, the breadcrumb
	 * (organisation / workspace, or Instance admin; each segment opens its own switcher), the runner pill, Search in the
	 * middle, then who is here and Invite (workspace pages), Settings, Notifications and the account. A phone has one
	 * switcher in two lines, the faces as one pill, Search as an icon, the runner only when it matters, and every panel
	 * as a sheet.
	 */
	import { accountUrl, openAccount } from "#lib/account/tabs.ts";
	import type { ComponentProps } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { AccountPanel, Button, ContextSwitcher, Icon, OverSeatsStrip, PresenceStack, RunnerChip, SettingsMenu, TopNav, type AccountPanelLink, type ContextOrg, type NavMenuAction, type PresencePerson } from "@yard/shared/ui";
	import { readOnlyText } from "#lib/state/billing.svelte.ts";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { findOrgState } from "#lib/state/orgs.svelte.ts";
	import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
	import { formatKeys, KEYS } from "#lib/hotkeys.svelte.ts";
	import { HOTKEYS_DOCS } from "#lib/palette/palette.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { ROLE_LABEL } from "#lib/state/nav.ts";
	import { pageScope, settingsScopes, type SettingsPage } from "#lib/settings/settings-menu.ts";
	import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { WorkspaceDto } from "#lib/state/workspace.svelte.ts";
	import NotificationsMenu from "./NotificationsMenu.svelte";
	import type { WorkspaceNav } from "./nav.svelte.ts";
	import { orgRunnerPill, runnerOther } from "./top-bar.ts";

	interface Props {
		nav: WorkspaceNav;
		orgSlug: string;
		org: { id: string; name: string; role: string } | null;
		/** The open workspace; none on organisation pages ("All workspaces"). */
		workspace?: WorkspaceDto | null;
		/** An admin of the organisation. */
		admin: boolean;
		/** The instance admin pages: the breadcrumb says "Instance admin" and lists the organisations to go back to. */
		instanceAdmin?: boolean;
		/** The organisation's places as plain links, for the "Menu" panel of a narrow window (organisation pages). */
		links?: { label: string; href: string; count?: number; current?: boolean }[];
		onsearch: () => void;
		/** Invite, beside the faces (workspace pages). */
		onshare?: () => void;
		/** Send feedback, in the account panel. */
		onfeedback?: () => void;
		/** More entries under the workspaces in the switcher: Workspace settings, Repositories, "Show the quick start". */
		workspaceActions?: NavMenuAction[];
		onworkspaceaction?: (id: string) => void;
		/** The organisation's home is the page shown: "All workspaces" is the place you are in. */
		home?: boolean;
		/** A narrow window and a phone: ☰ at the left opens the workspace's sidebar as a drawer; `needsYou` projects wait for the person. */
		sidebar?: { needsYou: number; open: boolean; onopen: () => void };
		/** Who has the workspace open, this person included. */
		people?: PresencePerson[];
		/** The workspace's runner pill (`runnerChip`), on workspace pages; organisation pages show the organisation's runners themselves. */
		runner?: Omit<ComponentProps<typeof RunnerChip>, "open" | "ontoggle" | "phone"> | null;
	}

	let { nav, orgSlug, org, workspace = null, admin, instanceAdmin = false, links = [], onsearch, onshare, onfeedback, home = false, sidebar, people, runner = null, workspaceActions = [], onworkspaceaction }: Props = $props();

	let accountOpen = $state(false);
	let presenceOpen = $state(false);
	let runnerOpen = $state(false);
	const searchKeys = $derived(formatKeys(KEYS.palette));
	const phone = $derived(viewport.phone);
	/** Which level the page is: the breadcrumb, the runner pill and where the Settings menu opens follow it. */
	const level = $derived<SettingsPage>(instanceAdmin ? "admin" : workspace ? "workspace" : "org");

	// Read-only for lack of a license: a strip under this bar on every page of the organization, workspaces included.
	const orgState = findOrgState();
	const billing = $derived(orgState?.billing.billing ?? null);
	const readOnly = $derived(readOnlyText(billing, org?.name ?? orgSlug));

	const orgName = $derived(org?.name ?? orgSlug);
	const roleLabel = (role: string) => ROLE_LABEL[role as keyof typeof ROLE_LABEL] ?? role;
	const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

	// ── The breadcrumb: the organisation segment lists the person's organisations, the workspace segment this
	// organisation's workspaces. A phone has one switcher with both, searched with one field. ──
	const query = $derived(nav.queries.workspace);
	const orgQuery = $derived(phone ? query : nav.queries.org);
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
	const switcherActions = $derived<NavMenuAction[]>([...nav.workspaceMenuActions(true).filter((a) => a.id !== "all"), ...workspaceActions]);
	const orgActions = $derived(instanceAdmin ? nav.orgActions(false, "") : nav.orgActions(admin, orgSettingsUrl(page.url.href, "general")));

	// ── The runner pill: the workspace's runner, or how many runners the organisation has ──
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
	const pill = $derived(level === "workspace" ? runner : orgRunner);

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
		...(onfeedback ? [{ id: "feedback", label: "Send feedback", icon: "megaphone" as const }] : []),
	]);

	$effect(() => {
		// "Runners · 2" in a phone's account panel, and the runners of the Settings menu: read when either opens.
		if ((accountOpen || nav.menu === "settings") && org?.id) void nav.runners.load();
	});

	async function signOut() {
		if (await auth.signOut()) await goto("/signin");
	}
</script>

<TopNav homeHref={instanceAdmin ? "/app" : `/${orgSlug}`} {links} menuOpen={nav.mobileOpen} onmenu={(open) => (nav.mobileOpen = open)} {onsearch}>
	{#snippet lead()}
		{#if sidebar}
			<button
				type="button"
				class={["relative grid size-11 flex-none place-items-center rounded-control border-none text-fg", sidebar.open ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover"]}
				aria-label="Open the sidebar{sidebar.needsYou ? `, ${sidebar.needsYou} need you` : ''}"
				aria-haspopup="dialog"
				aria-expanded={sidebar.open}
				data-sidebar-open
				onclick={sidebar.onopen}
			>
				<Icon name="menu" size={20} />
				{#if sidebar.needsYou}<span class="absolute right-2 top-2 size-2 rounded-full bg-warn" aria-hidden="true"></span>{/if}
			</button>
		{/if}
	{/snippet}
	{#snippet switchers()}
		{#if phone && !instanceAdmin}
		<ContextSwitcher
			org={{ id: org?.id ?? orgSlug, name: orgName }}
			workspace={workspace ? workspace.name : "All workspaces"}
			current={home}
			open={nav.menu === "workspace"}
			ontoggle={(open) => nav.toggle("workspace", open)}
			{orgs}
			{orgActions}
			{workspaces}
			allHref="/{nav.preview?.slug ?? orgSlug}"
			preview={nav.preview?.id ?? null}
			onpreview={(o) => void nav.previewOrg(auth.orgs.find((a) => a.id === o.id) ?? null)}
			actions={switcherActions}
			{query}
			onquery={(q) => nav.setQuery("workspace", q)}
			loading={nav.preview ? !nav.previewLoaded : !nav.workspaces.loaded}
			onaction={(action) => (action.id === "new" ? nav.openNew() : onworkspaceaction?.(action.id))}
			{phone}
			class="max-w-[220px]"
		/>
		{:else}
			<ContextSwitcher
				part="org"
				title={instanceAdmin ? { label: "Instance admin", icon: "lock" } : undefined}
				org={{ id: org?.id ?? orgSlug, name: orgName }}
				workspace={workspace ? workspace.name : "All workspaces"}
				open={nav.menu === "org"}
				ontoggle={(open) => nav.toggle("org", open)}
				{orgs}
				{orgActions}
				workspaces={[]}
				allHref="/{orgSlug}"
				query={orgQuery}
				onquery={(q) => nav.setQuery("org", q)}
				class={instanceAdmin ? "" : "max-w-[240px]"}
			/>
			{#if !instanceAdmin}
				<span class="flex-none px-0.5 text-fg-muted" aria-hidden="true">/</span>
				<ContextSwitcher
					part="workspace"
					org={{ id: org?.id ?? orgSlug, name: orgName }}
					workspace={workspace ? workspace.name : "All workspaces"}
					current={home}
					open={nav.menu === "workspace"}
					ontoggle={(open) => nav.toggle("workspace", open)}
					{orgs}
					{workspaces}
					allHref="/{orgSlug}"
					actions={switcherActions}
					{query}
					onquery={(q) => nav.setQuery("workspace", q)}
					loading={!nav.workspaces.loaded}
					onaction={(action) => (action.id === "new" ? nav.openNew() : onworkspaceaction?.(action.id))}
					class="max-w-[280px]"
				/>
			{/if}
		{/if}
	{/snippet}
	{#snippet status()}
		{#if pill && !phone}
			<!-- Where the bar is narrow the runner's name truncates before the breadcrumb does. -->
			<span class="ml-1 flex min-w-[112px] shrink-[4]"><RunnerChip {...pill} open={runnerOpen} ontoggle={(open) => (runnerOpen = open)} /></span>
		{/if}
	{/snippet}
	{#snippet search()}
		{#if phone}
			<!-- A phone has no room for the field: the icon opens the same palette. -->
		{:else}
			<button
				type="button"
				class="inline-flex h-10 w-[300px] min-w-10 shrink items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-body text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg max-md:w-10 max-md:flex-none max-md:justify-center max-md:px-0"
				aria-label="Search"
				aria-keyshortcuts="Meta+K Control+K"
				data-tip="Search ({searchKeys})"
				data-top-search
				onclick={onsearch}
			>
				<Icon name="search" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate whitespace-nowrap text-left max-md:hidden">Search or jump to…</span><kbd class="flex-none rounded-control border border-line px-1.5 text-small max-md:hidden">{searchKeys}</kbd>
			</button>
		{/if}
	{/snippet}
	{#snippet actions()}
		{#if people?.length}
			<PresenceStack {people} {phone} oninvite={onshare} open={presenceOpen} ontoggle={(open) => (presenceOpen = open)} />
		{/if}
		{#if onshare && !phone}
			<span class="contents max-md:hidden" data-invite><Button variant="secondary" size="md" onclick={onshare}><Icon name="users" size={16} />Invite</Button></span>
		{/if}
		{#if phone}
			<button type="button" class="grid size-11 flex-none place-items-center rounded-control border-none bg-transparent text-fg hover:bg-surface-hover" aria-label="Search" data-top-search onclick={onsearch}><Icon name="search" size={20} /></button>
		{:else if people?.length || onshare}
			<span class="mx-1 h-6 w-px flex-none bg-line" aria-hidden="true"></span>
		{/if}
		{#if !phone}
			<SettingsMenu scopes={settingsMenu} scope={pageScope(level)} open={nav.menu === "settings"} ontoggle={(open) => nav.toggle("settings", open)} query={nav.queries.settings} onquery={(q) => nav.setQuery("settings", q)} />
		{/if}
		<NotificationsMenu />
		{#if auth.user}
			<AccountPanel
				user={{ id: auth.user.id, name: auth.user.name, email: auth.user.email }}
				org={accountOrg}
				onswitch={() => nav.toggle(phone ? "workspace" : "org", true)}
				orgLinks={phone ? orgLinks : []}
				links={accountLinks}
				theme={appearance.skin ? null : (appearance.theme as "system" | "light" | "dark")}
				ontheme={(theme) => appearance.setTheme(theme)}
				onselect={(id) => (id === "feedback" ? onfeedback?.() : id === "profile" ? void openAccount("profile") : undefined)}
				onsignout={signOut}
				{phone}
				open={accountOpen}
				ontoggle={(open) => (accountOpen = open)}
			/>
		{/if}
	{/snippet}
</TopNav>
{#if runner && phone && level === "workspace" && runner.kind !== "ok"}
	<!-- A phone has no room for the pill: the strip shows only when the runner is in trouble. -->
	<RunnerChip {...runner} phone open={runnerOpen} ontoggle={(open) => (runnerOpen = open)} />
{/if}
{#if readOnly}
	<OverSeatsStrip headline={readOnly.headline} detail={readOnly.detail} planHref="/account/license" actionLabel="Get a license" />
{/if}
