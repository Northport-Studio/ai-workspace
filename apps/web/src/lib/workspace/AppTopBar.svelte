<script lang="ts">
	/*
	 * The one top bar of the app, the same on organisation, workspace and admin pages: the logo, one
	 * organisation / workspace switcher (on admin pages "Instance admin"), the runner pill, Search in the
	 * middle, then who is here and Invite (workspace pages), Settings, Notifications and the account. A phone has one
	 * switcher in two lines, the faces as one pill, Search as an icon, the runner only when it matters, and every panel
	 * as a sheet.
	 */
	import { openAccount } from "#lib/account/tabs.ts";
	import { AccountPanel, Button, ContextSwitcher, Dot, Icon, PresenceStack, RunnersPill, SettingsMenu, TopNav, type NavMenuAction, type PresencePerson } from "@yard/shared/ui";
	import { pageScope } from "#lib/settings/settings-menu.ts";
	import type { WorkspaceDto } from "#lib/state/workspace.svelte.ts";
	import { appTopBar } from "./app-top-bar.svelte.ts";
	import NotificationsMenu from "./NotificationsMenu.svelte";
	import type { WorkspaceNav } from "./nav.svelte.ts";

	interface Props {
		nav: WorkspaceNav;
		orgSlug: string;
		org: { id: string; name: string; role: string } | null;
		/** The open workspace; none on organisation pages ("All workspaces"). */
		workspace?: WorkspaceDto | null;
		/** An admin of the organisation. */
		admin: boolean;
		/** The instance admin pages: the switcher says "Instance admin" and lists the organisations to go back to. */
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
	}

	let { nav, orgSlug, org, workspace = null, admin, instanceAdmin = false, links = [], onsearch, onshare, onfeedback, home = false, sidebar, people, workspaceActions = [], onworkspaceaction }: Props = $props();

	const bar = appTopBar(() => ({ nav, orgSlug, org, workspace, admin, instanceAdmin, onfeedback }));
	let presenceOpen = $state(false); // ui-state: the presence list is open
	const searchKeys = $derived(bar.searchKeys);
	const phone = $derived(bar.phone);
	const level = $derived(bar.level);

	const orgName = $derived(bar.orgName);
	const query = $derived(nav.queries.workspace);
	const orgQuery = $derived(bar.orgQuery);
	const orgs = $derived(bar.orgs);
	const workspaces = $derived(bar.workspaces);
	const switcherActions = $derived<NavMenuAction[]>([...bar.switcherActions, ...workspaceActions]);
	const orgActions = $derived(bar.orgActions);
	const pill = $derived(bar.runnersPill);
	const settingsMenu = $derived(bar.settingsMenu);
	const accountOrg = $derived(bar.accountOrg);
	const orgLinks = $derived(bar.orgLinks);
	const accountLinks = $derived(bar.accountLinks);
	const user = $derived(bar.user);
</script>

<TopNav homeHref={instanceAdmin ? "/app" : `/${orgSlug}`} {links} menuOpen={nav.mobileOpen} onmenu={(open) => (nav.mobileOpen = open)} {onsearch}>
	{#snippet lead()}
		{#if sidebar}
			<button
				type="button"
				class={["relative grid size-11 flex-none place-items-center rounded-(--r-2) border-none text-fg", sidebar.open ? "bg-(--press)" : "bg-transparent hover:bg-(--hover)"]}
				aria-label="Open the sidebar{sidebar.needsYou ? `, ${sidebar.needsYou} need you` : ''}"
				aria-haspopup="dialog"
				aria-expanded={sidebar.open}
				data-sidebar-open
				onclick={sidebar.onopen}
			>
				<Icon name="menu" size={20} />
				{#if sidebar.needsYou}<Dot tone="warn" class="absolute right-2 top-2" />{/if}
			</button>
		{/if}
	{/snippet}
	{#snippet switchers()}
		{#if instanceAdmin}
			<!-- The admin pages are no organisation's: "Instance admin", and the organisations to go back to. -->
			<ContextSwitcher
				part="org"
				title={{ label: "Instance admin", icon: "lock" }}
				org={{ id: org?.id ?? orgSlug, name: orgName }}
				workspace="All workspaces"
				open={nav.menu === "org"}
				ontoggle={(open) => nav.toggle("org", open)}
				{orgs}
				{orgActions}
				workspaces={[]}
				allHref="/{orgSlug}"
				query={orgQuery}
				onquery={(q) => nav.setQuery("org", q)}
			/>
		{:else}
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
				onpreview={(o) => void bar.previewOrg(o.id)}
				actions={switcherActions}
				{query}
				onquery={(q) => nav.setQuery("workspace", q)}
				loading={nav.preview ? !nav.previewLoaded : !nav.workspaces.loaded}
				onaction={(action) => (action.id === "new" ? nav.openNew() : onworkspaceaction?.(action.id))}
				{phone}
				class={phone ? "max-w-[220px]" : "max-w-[440px]"}
			/>
		{/if}
	{/snippet}

	{#snippet search()}
		{#if phone}
			<!-- A phone has no room for the field: the icon opens the same palette. -->
		{:else}
			<button
				type="button"
				class="inline-flex h-10 w-[300px] min-w-10 shrink items-center gap-2 rounded-(--r-2) border border-line-strong bg-(--panel) px-3 text-(length:--text-md)/(--lh) text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg max-md:w-10 max-md:flex-none max-md:justify-center max-md:px-0"
				aria-label="Search"
				aria-keyshortcuts="Meta+K Control+K"
				data-tip="Search ({searchKeys})"
				data-top-search
				onclick={onsearch}
			>
				<Icon name="search" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate whitespace-nowrap text-left max-md:hidden">Search or jump to…</span><kbd class="flex-none rounded-(--r-2) border border-line px-1.5 text-(length:--text-sm)/(--lh) max-md:hidden">{searchKeys}</kbd>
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
			<button type="button" class="grid size-11 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-fg hover:bg-(--hover)" aria-label="Search" data-top-search onclick={onsearch}><Icon name="search" size={20} /></button>
		{:else if people?.length || onshare}
			<span class="mx-1 h-6 w-px flex-none bg-line" aria-hidden="true"></span>
		{/if}
		{#if pill}
			<!-- The Runners pill: in the same place on every page (in a workspace, at the end of the tab strip). -->
			<RunnersPill {...pill} compact={phone} />
		{/if}
		{#if !phone}
			<SettingsMenu scopes={settingsMenu} scope={pageScope(level)} open={nav.menu === "settings"} ontoggle={(open) => nav.toggle("settings", open)} query={nav.queries.settings} onquery={(q) => nav.setQuery("settings", q)} />
		{/if}
		<NotificationsMenu />
		{#if user}
			<AccountPanel
				user={{ id: user.id, name: user.name, email: user.email }}
				org={accountOrg}
				onswitch={() => nav.toggle(instanceAdmin ? "org" : "workspace", true)}
				orgLinks={phone ? orgLinks : []}
				links={accountLinks}
				theme={bar.theme}
				ontheme={(theme) => bar.setTheme(theme)}
				onselect={(id) => (id === "feedback" ? onfeedback?.() : id === "profile" ? void openAccount("profile") : undefined)}
				onsignout={() => bar.signOut()}
				{phone}
				open={bar.accountOpen}
				ontoggle={(open) => (bar.accountOpen = open)}
			/>
		{/if}
	{/snippet}
</TopNav>


