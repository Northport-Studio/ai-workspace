<script lang="ts">
	/*
	 * The one top bar of the app (organisation and workspace pages): the logo, the organisation and workspace
	 * switchers, the menus of the level you are on, then Search, Notifications and the account. The workspace
	 * adds who is here and Share through `extra`.
	 */
	import { openAccount } from "#lib/account/tabs.ts";
	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Avatar, Icon, Menu, MenuDivider, MenuItem, NavMenu, OverSeatsStrip, TopNav, type NavMenuAction } from "@yard/shared/ui";
	import { overSeatsText } from "#lib/state/billing.svelte.ts";
	import { findOrgState } from "#lib/state/orgs.svelte.ts";
	import { openOrgSettings, orgSettingsUrl } from "#lib/org-settings/tabs.ts";
	import { formatKeys, KEYS } from "#lib/hotkeys.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import type { WorkspaceDto } from "#lib/state/workspace.svelte.ts";
	import { notifications } from "#lib/state/notifications.svelte.ts";
	import NotificationsMenu from "./NotificationsMenu.svelte";
	import type { WorkspaceNav } from "./nav.svelte.ts";

	interface Props {
		nav: WorkspaceNav;
		orgSlug: string;
		org: { id: string; name: string; role: string } | null;
		/** The open workspace; none on organisation pages ("All workspaces"). */
		workspace?: WorkspaceDto | null;
		admin: boolean;
		/** The level's menus; a workspace has none. */
		menus?: Snippet;
		links: { label: string; href: string; count?: number; current?: boolean }[];
		/** Before Search: who is here and Share, on workspace pages. */
		extra?: Snippet;
		onsearch: () => void;
		/** Share, offered in the phone's "Menu" panel (workspace pages). */
		onshare?: () => void;
		/** Send feedback, offered in the phone's "Menu" panel (workspace pages). */
		onfeedback?: () => void;
		/** More entries of the workspace menu, under its list ("Show the quick start"). */
		workspaceActions?: NavMenuAction[];
		onworkspaceaction?: (id: string) => void;
		/** The organisation's home is the page shown: "All workspaces" is the place you are in. */
		home?: boolean;
		/** On a narrow window that is not a phone, the button that opens the workspace's sidebar as a drawer; `needsYou` projects wait for the person. */
		projects?: { count: number; needsYou: number; open: boolean; onopen: () => void };
		/** More rows of the phone's Menu panel (workspace settings); `close` closes the panel. */
		menuRows?: Snippet<[close: () => void]>;
	}

	let { nav, orgSlug, org, workspace = null, admin, menus, links, extra, onsearch, onshare, onfeedback, home = false, projects, menuRows, workspaceActions = [], onworkspaceaction }: Props = $props();

	let accountOpen = $state(false);
	let accountAnchor = $state<HTMLElement | null>(null);
	const searchKeys = $derived(formatKeys(KEYS.palette));

	// Over its plan's seats: a strip under this bar on every page of the organization, workspaces included.
	const orgState = findOrgState();
	const billing = $derived(orgState?.billing.billing ?? null);
	const overSeats = $derived(overSeatsText(billing, org?.name ?? orgSlug));

	async function signOut() {
		if (await auth.signOut()) await goto("/signin");
	}
</script>

<TopNav homeHref="/{orgSlug}" {links} menuOpen={nav.mobileOpen} onmenu={(open) => (nav.mobileOpen = open)} {menus} {onsearch} {onshare} {onfeedback} menuDot={notifications.unread > 0}>
	{#snippet switchers()}
		<NavMenu
			id="org"
			kind="switcher"
			label={org?.name ?? orgSlug}
			class={["max-w-[180px]", workspace && "max-sm:hidden"].filter(Boolean).join(" ")}
			open={nav.menu === "org"}
			ontoggle={(open) => nav.toggle("org", open)}
			groups={nav.orgGroups(auth.orgs, org)}
			actions={nav.orgActions(admin, orgSettingsUrl(page.url.href, "general"))}
			description="Organisations hold your workspaces, runners and members. Switch to another one here."
			searchLabel="Find an organisation"
			query={nav.queries.org}
			onquery={(q) => nav.setQuery("org", q)}
		/>
		<span class="flex-none text-fg-muted max-sm:hidden" aria-hidden="true">/</span>
		<NavMenu
			id="workspace"
			kind="switcher"
			label={workspace ? workspace.name : "All workspaces"}
			count={workspace ? undefined : nav.needsYouCount || undefined}
			countLabel="projects need you"
			current={home}
			class={["max-w-[240px] max-sm:max-w-[150px]", !workspace && "max-sm:hidden"].filter(Boolean).join(" ")}
			open={nav.menu === "workspace"}
			ontoggle={(open) => nav.toggle("workspace", open)}
			groups={nav.workspaceGroups(workspace?.id ?? null, workspace ?? undefined)}
			actions={[...workspaceActions, ...nav.workspaceMenuActions(true)]}
			description="A workspace is one board, its repositories and the projects agents work on. Pick one to open it."
			searchLabel="Find a workspace"
			query={nav.queries.workspace}
			onquery={(q) => nav.setQuery("workspace", q)}
			loading={!nav.workspaces.loaded}
			empty="No workspaces match."
			onaction={(action) => (action.id === "new" ? nav.openNew() : onworkspaceaction?.(action.id))}
		/>
		{#if projects}
			<button
				type="button"
				class={["relative inline-flex h-11 flex-none items-center gap-1.5 rounded-control border border-line-strong px-2.5 text-body text-fg", projects.open ? "bg-surface-active" : "bg-surface hover:bg-surface-hover"]}
				aria-label="Boards and projects{projects.needsYou ? `, ${projects.needsYou} need you` : ''}"
				aria-haspopup="dialog"
				aria-expanded={projects.open}
				data-projects-button
				onclick={projects.onopen}
			>
				<Icon name="panel-left" size={16} /><span>Places</span>
				{#if projects.needsYou}<span class="absolute right-[3px] top-[3px] size-2 rounded-full bg-accent" aria-hidden="true"></span>{/if}
			</button>
		{/if}
	{/snippet}
	{#snippet rows(close)}
		<span class="contents sm:hidden">
			{@render menuRows?.(close)}
			<NotificationsMenu variant="menu" />
		</span>
	{/snippet}
	{#snippet actions()}
		{@render extra?.()}
		<button
			type="button"
			class="inline-flex h-10 flex-none items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-body text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg max-lg:w-10 max-lg:justify-center max-lg:px-0 max-sm:hidden"
			aria-label="Search"
			aria-keyshortcuts="Meta+K Control+K"
			data-tip="Search ({searchKeys})"
			data-top-search
			onclick={onsearch}
		>
			<Icon name="search" size={16} /><span class="max-lg:hidden">Search</span><kbd class="rounded-control border border-line px-1.5 text-small max-lg:hidden">{searchKeys}</kbd>
		</button>
		<span class="contents max-sm:hidden"><NotificationsMenu /></span>
		{#if auth.user}
			<button
				bind:this={accountAnchor}
				type="button"
				aria-label="Account"
				aria-haspopup="menu"
				aria-expanded={accountOpen}
				class={["flex size-10 flex-none items-center justify-center rounded-full max-sm:size-11 border-none transition-colors duration-150", accountOpen ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover"]}
				data-account-menu
				onclick={() => (accountOpen = !accountOpen)}
			>
				<Avatar name={auth.user.name} seed={auth.user.id} size={28} />
			</button>
			{#if accountOpen}
				<Menu anchor={accountAnchor} placement="bottom-end" width={240} label="Account" onclose={() => (accountOpen = false)}>
					<div class="flex flex-col px-3 py-2">
						<span class="truncate font-medium text-fg">{auth.user.name}</span>
						<span class="truncate text-small text-fg-muted">{auth.user.email}</span>
					</div>
					<MenuDivider />
					<MenuItem onselect={() => openAccount("profile")}>Account settings</MenuItem>
					<MenuItem onselect={() => openAccount("appearance")}>Appearance</MenuItem>
					{#if admin}<MenuItem onselect={() => openOrgSettings()}>Organisation settings</MenuItem>{/if}
					<MenuDivider />
					<MenuItem onselect={signOut}>Sign out</MenuItem>
				</Menu>
			{/if}
		{/if}
	{/snippet}
</TopNav>
{#if overSeats}
	<OverSeatsStrip headline={overSeats.headline} detail={overSeats.detail} planHref={billing?.canManage ? orgSettingsUrl(page.url.href, "billing") : undefined} membersHref={billing?.canManage ? orgSettingsUrl(page.url.href, "members") : undefined} membersLabel={overSeats.membersLabel} />
{/if}
