<script lang="ts">
	/*
	 * The one top bar of the app (organisation and workspace pages): the logo, one organisation / workspace switcher,
	 * the runner only when it matters, the menus of the level you are on, Search in the middle, then who is here and
	 * Invite (workspace pages), Notifications and the account. A phone has the switcher as two lines, the faces as one
	 * pill, Search as an icon, and every panel as a sheet.
	 */
	import { accountUrl, openAccount } from "#lib/account/tabs.ts";
	import type { Snippet } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { planById } from "@yard/shared";
	import { AccountPanel, Button, ContextSwitcher, Icon, OverSeatsStrip, PresenceStack, RunnerChip, TopNav, type AccountPanelLink, type ContextOrg, type NavMenuAction, type PresencePerson } from "@yard/shared/ui";
	import { overSeatsText } from "#lib/state/billing.svelte.ts";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { findOrgState } from "#lib/state/orgs.svelte.ts";
	import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
	import { formatKeys, KEYS } from "#lib/hotkeys.svelte.ts";
	import { HOTKEYS_DOCS } from "#lib/palette/palette.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { ROLE_LABEL } from "#lib/state/nav.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { WorkspaceDto } from "#lib/state/workspace.svelte.ts";
	import NotificationsMenu from "./NotificationsMenu.svelte";
	import type { WorkspaceNav } from "./nav.svelte.ts";
	import type { RunnerChipState } from "./top-bar.ts";

	interface Props {
		nav: WorkspaceNav;
		orgSlug: string;
		org: { id: string; name: string; role: string } | null;
		/** The open workspace; none on organisation pages ("All workspaces"). */
		workspace?: WorkspaceDto | null;
		admin: boolean;
		/** The level's menus (organisation pages: Runners, Settings); a workspace has none. */
		menus?: Snippet;
		/** The same as plain links, for the "Menu" panel of a narrow window (organisation pages). */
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
		/** On a narrow window that is not a phone, the button that opens the workspace's sidebar as a drawer; `needsYou` projects wait for the person. */
		projects?: { count: number; needsYou: number; open: boolean; onopen: () => void };
		/** Who has the workspace open, this person included. */
		people?: PresencePerson[];
		/** The runner, when it is offline, lagging or near a limit (`runnerChip`); null when it is fine. */
		runner?: (RunnerChipState & { onretry?: () => void; retrying?: boolean; onmove?: () => void; settingsHref?: string }) | null;
		/** More of the phone's switcher sheet: the workspace's places that its bottom bar has no room for; `close` closes the sheet. */
		places?: Snippet<[close: () => void]>;
	}

	let { nav, orgSlug, org, workspace = null, admin, menus, links = [], onsearch, onshare, onfeedback, home = false, projects, people, runner = null, places, workspaceActions = [], onworkspaceaction }: Props = $props();

	let accountOpen = $state(false);
	let presenceOpen = $state(false);
	let runnerOpen = $state(false);
	const searchKeys = $derived(formatKeys(KEYS.palette));
	const phone = $derived(viewport.phone);

	// Over its plan's seats: a strip under this bar on every page of the organization, workspaces included.
	const orgState = findOrgState();
	const billing = $derived(orgState?.billing.billing ?? null);
	const overSeats = $derived(overSeatsText(billing, org?.name ?? orgSlug));

	const orgName = $derived(org?.name ?? orgSlug);
	const roleLabel = (role: string) => ROLE_LABEL[role as keyof typeof ROLE_LABEL] ?? role;
	const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

	// ── The switcher: the person's organisations at the left, this organisation's workspaces at the right ──
	const query = $derived(nav.queries.workspace);
	const orgs = $derived<ContextOrg[]>(
		auth.orgs
			.filter((o) => !query.trim() || o.name.toLowerCase().includes(query.trim().toLowerCase()) || o.id === org?.id)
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
	const orgActions = $derived(nav.orgActions(admin, orgSettingsUrl(page.url.href, "general")));

	// ── The account: you, your organisation with its plan and seats, and your own settings ──
	const plan = $derived(billing ? planById(billing.plan) : null);
	const accountOrg = $derived(
		org
			? {
					id: org.id,
					name: orgName,
					detail: [roleLabel(org.role), plan ? `${plan.name} plan` : null].filter(Boolean).join(" · "),
					seats: billing && billing.seats.included ? { used: billing.seats.used, included: billing.seats.included } : undefined,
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
		// "Runners · 2": read when the account panel opens.
		if (accountOpen && org?.id) void nav.runners.load();
	});

	async function signOut() {
		if (await auth.signOut()) await goto("/signin");
	}
</script>

<TopNav homeHref="/{orgSlug}" {links} menuOpen={nav.mobileOpen} onmenu={(open) => (nav.mobileOpen = open)} {menus} {onsearch}>
	{#snippet switchers()}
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
			more={places}
			class={phone ? "max-w-[220px]" : "max-w-[440px]"}
		/>
		{#if projects}
			<button
				type="button"
				class={["relative inline-flex h-10 flex-none items-center gap-1.5 rounded-control border border-line-strong px-2.5 text-body text-fg", projects.open ? "bg-surface-active" : "bg-surface hover:bg-surface-hover"]}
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
	{#snippet status()}
		{#if runner && !phone}
			<RunnerChip {...runner} open={runnerOpen} ontoggle={(open) => (runnerOpen = open)} />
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
		<NotificationsMenu />
		{#if auth.user}
			<AccountPanel
				user={{ id: auth.user.id, name: auth.user.name, email: auth.user.email }}
				org={accountOrg}
				onswitch={() => nav.toggle("workspace", true)}
				{orgLinks}
				links={accountLinks}
				theme={appearance.theme}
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
{#if runner && phone}
	<RunnerChip {...runner} phone open={runnerOpen} ontoggle={(open) => (runnerOpen = open)} />
{/if}
{#if overSeats}
	<OverSeatsStrip headline={overSeats.headline} detail={overSeats.detail} planHref={billing?.canManage ? orgSettingsUrl(page.url.href, "billing") : undefined} membersHref={billing?.canManage ? orgSettingsUrl(page.url.href, "members") : undefined} membersLabel={overSeats.membersLabel} />
{/if}
