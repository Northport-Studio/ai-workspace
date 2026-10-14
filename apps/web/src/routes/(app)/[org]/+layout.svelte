<script lang="ts">
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { isOrgAdmin } from "@yard/shared";
	import { Banner, Button, Logo, NavMenu, Spinner } from "@yard/shared/ui";
	import { CommandPalette } from "#lib/palette/palette.svelte.ts";
	import PaletteHost from "#lib/palette/PaletteHost.svelte";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { PROVIDER_LABEL } from "#lib/state/buckets.svelte.ts";
	import { LAST_ORG_KEY } from "#lib/state/nav.ts";
	import { OrgState, setOrgState } from "#lib/state/orgs.svelte.ts";
	import AppTopBar from "#lib/workspace/AppTopBar.svelte";
	import { feedback } from "#lib/feedback/feedback.svelte.ts";
	import AccountSettingsDialog from "#lib/account/AccountSettingsDialog.svelte";
	import RunnerSettingsDialog from "#lib/runners/RunnerSettingsDialog.svelte";
	import { parseRunnerTab, RUNNER_PARAM, RUNNER_TAB_PARAM, runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import { ACCOUNT_PARAM, accountUrl, closeAccount, openAccount, parseAccountTab } from "#lib/account/tabs.ts";
	import OrgSettingsDialog from "#lib/org-settings/OrgSettingsDialog.svelte";
	import { closeOrgSettings, openOrgSettings, ORG_SETTINGS_PARAM, orgSettingsUrl, parseOrgSection } from "#lib/org-settings/tabs.ts";
	import { provideOrgNav, WorkspaceNav } from "#lib/workspace/nav.svelte.ts";
	import NewWorkspaceDialog from "#lib/workspace/NewWorkspaceDialog.svelte";

	let { children } = $props();

	const org = setOrgState(new OrgState());
	const slug = $derived(page.params.org ?? "");

	$effect(() => {
		const wanted = slug;
		// A rename changes the slug of the org that is already loaded: nothing to fetch then.
		untrack(() => {
			if (org.org?.slug !== wanted) org.load(wanted);
		});
	});

	$effect(() => {
		if (org.org) localStorage.setItem(LAST_ORG_KEY, org.org.slug);
	});

	const base = $derived(`/${slug}`);
	const path = $derived(page.url.pathname.replace(/\/$/, ""));
	// A workspace is a full-window surface with its own top bar: while one is open this chrome is not rendered,
	// so nothing behind the workspace frame can be focused or is read out.
	const inWorkspace = $derived(path.startsWith(`${base}/w/`));
	const admin = $derived(isOrgAdmin(org.org?.role));

	// The top bar: switchers, the organisation's menus and their counts, the projects that need you.
	const nav = provideOrgNav(
		new WorkspaceNav(
			() => org.org?.id,
			() => slug,
		),
	);
	$effect(() => {
		if (!org.org?.id || inWorkspace) return;
		return nav.workspaces.watch();
	});
	$effect(() => {
		if (!org.org?.id || inWorkspace) return;
		untrack(() => void nav.runners.load());
	});
	// "Needs you": the open projects of every workspace, read again when the list changes.
	$effect(() => {
		void nav.workspaces.workspaces;
		if (!nav.workspaces.loaded || inWorkspace) return;
		untrack(() => void nav.loadProjects());
	});
	$effect(() => {
		if (nav.newOpen && org.org?.id) return nav.runners.watch();
	});

	const onRunners = $derived(path.startsWith(`${base}/runners`));
	// Organization settings: a dialog over any page of the organization, workspaces included (`?org-settings=members`).
	const orgSection = $derived(parseOrgSection(page.url.searchParams.get(ORG_SETTINGS_PARAM)));
	const onSettings = $derived(!!orgSection);
	// Account settings: a dialog over any page of the organization, workspaces included (`?account=security`).
	const accountTab = $derived(parseAccountTab(page.url.searchParams.get(ACCOUNT_PARAM)));
	// A runner's settings: a dialog over any page of the organization (`?runner=<id>`), from the Runners menu and page.
	const runnerId = $derived(page.url.searchParams.get(RUNNER_PARAM));
	const settingsRunner = $derived(runnerId ? (nav.runners.runners.find((r) => r.id === runnerId) ?? null) : null);
	$effect(() => {
		// "New workspace" watches them too while it is open.
		if (runnerId && !nav.newOpen && org.org?.id) return nav.runners.watch();
	});
	/** An organization's admins manage its runners; a person manages their own personal ones. */
	const managesRunner = (runner: { kind: string; mine?: boolean }) => (runner.kind === "org" && org.isAdmin) || (runner.kind === "personal" && !!runner.mine);
	const links = $derived([
		{ label: "All workspaces", href: base, current: path === base },
		{ label: "Runners", href: `${base}/runners`, count: nav.runners.loaded ? nav.runners.runners.length : undefined, current: onRunners },
		{ label: "Settings", href: orgSettingsUrl(page.url.href, "general"), current: onSettings },
	]);

	const palette = new CommandPalette({
		session: () => null,
		orgSlug: () => slug,
		orgAdmin: () => admin,
		canTerminal: () => false,
		newWorkspace: () => nav.openNew(),
		share: () => {},
		signOut: async () => {
			if (await auth.signOut()) await goto("/signin");
		},
		workspaces: () => nav.workspaces.workspaces,
	});

	async function createWorkspace(name: string, runnerId: string, useGpu: boolean, storageBucketId: string | null) {
		const href = await nav.create(name, runnerId, useGpu, storageBucketId);
		if (href) await goto(href);
	}
</script>

{#if org.notFound}
	<div class="grid min-h-dvh place-items-center bg-bg p-6 text-fg pad-safe" data-page="org-not-found">
		<div class="flex max-w-[400px] flex-col items-center gap-4 text-center">
			<Logo href="/" />
			<h1 class="m-0 mt-2 text-h2 font-bold">Organisation not found</h1>
			<p class="m-0 text-body text-fg-muted">
				There is no organisation at <span class="break-all font-mono text-small text-fg">useyard.app/{slug}</span>, or you are not a member of it.
			</p>
			<Button variant="secondary" href="/app">Go to your organisations</Button>
		</div>
	</div>
{:else}
	<div class="flex min-h-dvh flex-col bg-bg text-fg pad-safe">
		{#if !inWorkspace}
			<AppTopBar {nav} orgSlug={slug} org={org.org ? { id: org.org.id, name: org.org.name, role: org.org.role } : null} {admin} {links} home={path === base} onsearch={() => palette.show()} onfeedback={() => feedback.show({ orgId: org.org?.id })}>
				{#snippet menus()}
					<NavMenu
						id="runners"
						label="Runners"
						count={nav.runners.loaded ? nav.runners.runners.length : undefined}
						countLabel="runners"
						current={onRunners}
						open={nav.menu === "runners"}
						ontoggle={(open) => nav.toggle("runners", open)}
						groups={nav.runnerGroups((id) => runnerSettingsUrl(page.url.href, id))}
						actions={[
							{ id: "all", label: "All runners", href: `${base}/runners`, icon: "server" },
							...(admin ? [{ id: "connect", label: "Connect a runner", href: `${base}/runners?register=1`, icon: "plus" as const }] : []),
						]}
						description="Runners are the machines your workspaces and agents run on: yours, or a server of the organisation. With Hosting on, they run your projects' apps too."
						searchLabel="Find a runner"
						query={nav.queries.runners}
						onquery={(q) => nav.setQuery("runners", q)}
						loading={!nav.runners.loaded}
						empty="No runners yet."
					/>
					<NavMenu
						id="settings"
						label="Settings"
						current={onSettings}
						open={nav.menu === "settings"}
						ontoggle={(open) => nav.toggle("settings", open)}
						groups={nav.settingsGroups(admin, orgSection, (section) => orgSettingsUrl(page.url.href, section), (tab) => accountUrl(page.url.href, tab))}
						actions={[
							{ id: "account", label: "Account settings", href: accountUrl(page.url.href, "profile"), icon: "user" },
							{ id: "appearance", label: "Appearance", href: accountUrl(page.url.href, "appearance"), icon: "sun" },
						]}
						description="Settings of the organisation (members, repositories, storage) and of your own account."
						searchLabel="Find a setting"
						query={nav.queries.settings}
						onquery={(q) => nav.setQuery("settings", q)}
					/>
				{/snippet}
			</AppTopBar>
		{/if}

		<main class="min-w-0 flex-1">
			<div class={inWorkspace ? "contents" : "mx-auto box-content flex max-w-[1100px] flex-col gap-6 px-4 pb-16 pt-6 md:px-8 md:pt-8"}>
				{#if org.org}
					{@render children()}
				{:else if org.error}
					<Banner tone="red">
						{org.error}
						{#snippet action()}<Button variant="secondary" size="sm" onclick={() => org.load(slug)}>Try again</Button>{/snippet}
					</Banner>
				{:else}
					<div class="flex justify-center py-20"><Spinner size={20} /></div>
				{/if}
			</div>
		</main>
	</div>
	{#if !inWorkspace}<PaletteHost {palette} placeholder="Search workspaces, settings and actions" />{/if}
	{#if settingsRunner}
		{#key settingsRunner.id}
			<RunnerSettingsDialog
				runners={nav.runners}
				runner={settingsRunner}
				canManage={managesRunner(settingsRunner)}
				tab={parseRunnerTab(page.url.searchParams.get(RUNNER_TAB_PARAM))}
				ontab={(tab) => goto(runnerSettingsUrl(page.url.href, settingsRunner.id, tab), { replace: true, reset: false })}
				onclose={() => goto(runnerSettingsUrl(page.url.href, null), { replace: true, reset: false })}
			/>
		{/key}
	{/if}
	{#if orgSection && org.org}
		<OrgSettingsDialog section={orgSection} onsection={(section) => openOrgSettings(section)} onclose={() => closeOrgSettings()} />
	{/if}
	{#if accountTab}
		<AccountSettingsDialog tab={accountTab} ontab={(tab) => openAccount(tab)} onclose={() => closeAccount()} />
	{/if}
	{#if nav.newOpen}
		<NewWorkspaceDialog runners={nav.runners.runners} loaded={nav.runners.loaded} runnersHref="/{slug}/runners" buckets={nav.buckets.choices.map((b) => ({ ...b, provider: PROVIDER_LABEL[b.provider] }))} busy={nav.creating} error={nav.createError} oncreate={createWorkspace} onclose={() => (nav.newOpen = false)} />
	{/if}
{/if}
