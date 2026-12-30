<script lang="ts">
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { isOrgAdmin } from "@yard/shared";
	import { Banner, Button, Logo, Spinner } from "@yard/shared/ui";
	import { CommandPalette } from "#lib/palette/palette.svelte.ts";
	import PaletteHost from "#lib/palette/PaletteHost.svelte";
	import { hotkeys } from "#lib/hotkeys.svelte.ts";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { PROVIDER_LABEL } from "#lib/state/buckets.svelte.ts";
	import { LAST_ORG_KEY } from "#lib/format/nav.ts";
	import { OrgState, setOrgState } from "#lib/state/orgs.svelte.ts";
	import AppTopBar from "#lib/workspace/AppTopBar.svelte";
	import { feedback } from "#lib/feedback/feedback.svelte.ts";
	import { runnersPanelUrl } from "#lib/runners/settings-param.ts";
	import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
	import { provideOrgNav, WorkspaceNav } from "#lib/workspace/nav.svelte.ts";
	import NewWorkspaceDialog from "#lib/workspace/NewWorkspaceDialog.svelte";
	import DialogRoute from "#lib/shell/DialogRoute.svelte";
	import { DialogRouteState } from "#lib/shell/dialog-route.svelte.ts";
	import { ShellFrame } from "#lib/shell/frame.svelte.ts";
	import Shell from "#lib/shell/Shell.svelte";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import BottomHost from "#lib/shell/bottom/BottomHost.svelte";
	import { BottomView, output, problems } from "#lib/shell/bottom/bottom.svelte.ts";
	import { PaneState } from "#lib/shell/panes/panes.svelte.ts";
	import ShellPanes from "#lib/shell/panes/ShellPanes.svelte";
	import { setShellState, ShellState } from "#lib/shell/shell.svelte.ts";
	import { preferences } from "#lib/state/preferences.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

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

	// The top bar: the breadcrumb's switchers, the runner pill and the Settings menu, the projects that need you.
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

	// The dialogs over any page of the organization, workspaces included, by query parameter (`?runners`,
	// `?connect`, `?runner=`, `?org-settings=`, `?account=`): `#lib/shell/dialog-route.svelte.ts`.
	const dialogs = new DialogRouteState({
		url: () => page.url,
		org,
		nav,
		slug: () => slug,
		admin: () => admin,
		workspaceSlug: () => (inWorkspace ? (page.params.workspace ?? null) : null),
	});
	dialogs.mount();
	const onRunners = $derived(dialogs.runnersOpen);
	const onSettings = $derived(!!dialogs.orgSection);

	// The new shell (plan F36–F38): its routes (`[scope]`, the org-wide apps in `(shell)`) are drawn in it; the old
	// pages keep the old chrome.
	const inShell = $derived(!!page.route.id && (page.route.id.startsWith("/(app)/[org]/[scope]") || page.route.id.startsWith("/(app)/[org]/(shell)")));
	const shell = setShellState(
		new ShellState({
			frame: new ShellFrame({ prefs: preferences, storage: typeof localStorage === "undefined" ? null : localStorage, width: () => viewport.width }),
			org: () => (org.org ? { id: org.org.id, slug: org.org.slug, name: org.org.name, role: org.org.role } : null),
			userId: () => auth.user?.id ?? null,
			pathname: () => page.url.pathname,
			search: () => page.url.search,
			goto: (href) => void goto(href),
		}),
	);
	$effect(() => {
		if (!inShell || !org.org?.id) return;
		untrack(() => {
			void shell.loadProjects();
			void shell.loadViews();
			void shell.pins.load();
		});
		return shell.watch();
	});
	// Another scope: its counts.
	$effect(() => {
		void shell.linkScope;
		if (inShell && org.org?.id) untrack(() => void shell.loadCounts());
	});
	// The shell's panes (kept in localStorage) and its bottom panel's tab.
	const paneState = new PaneState({ storage: typeof localStorage === "undefined" ? null : localStorage });
	const bottomView = new BottomView();
	const links = $derived([
		{ label: "All workspaces", href: base, current: path === base },
		{ label: "Computers", href: runnersPanelUrl(page.url.href, true), count: nav.runners.loaded ? nav.runners.runners.length : undefined, current: onRunners },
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
{:else if inShell}
	<Shell {shell} pathname={page.url.pathname} onclassic={() => void goto(`/${slug}?shell=old`)}>
		{#snippet panes(body)}<ShellPanes panes={paneState} registry={commands} org={slug} pathname={page.url.pathname} search={page.url.search} page={body} goto={(href) => void goto(href)} />{/snippet}
		{#snippet bottom()}<BottomHost frame={shell.frame} view={bottomView} {output} {problems} registry={commands} />{/snippet}
		{#if org.org}
			{@render children()}
		{:else if org.error}
			<div class="shell-note">
				<Banner tone="red">
					{org.error}
					{#snippet action()}<Button variant="secondary" size="sm" onclick={() => org.load(slug)}>Try again</Button>{/snippet}
				</Banner>
			</div>
		{:else}
			<div class="shell-note shell-wait"><Spinner size={20} /></div>
		{/if}
	</Shell>
	<PaletteHost {palette} placeholder="Search workspaces, settings and actions" register={(rows) => hotkeys.register(rows)} />
	<DialogRoute {dialogs} {nav} orgState={org} user={auth.user} {appearance} feedbackOpen={feedback.open} onfeedback={() => feedback.show({})} />
{:else}
	<div class="flex min-h-dvh flex-col bg-bg text-fg pad-safe">
		{#if !inWorkspace}
			<AppTopBar {nav} orgSlug={slug} org={org.org ? { id: org.org.id, name: org.org.name, role: org.org.role } : null} {admin} {links} home={path === base} onsearch={() => palette.show()} onfeedback={() => feedback.show({ orgId: org.org?.id })} />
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
	{#if !inWorkspace}<PaletteHost {palette} placeholder="Search workspaces, settings and actions" register={(rows) => hotkeys.register(rows)} />{/if}
	<DialogRoute {dialogs} {nav} orgState={org} user={auth.user} {appearance} feedbackOpen={feedback.open} onfeedback={() => feedback.show({})} />
	{#if nav.newOpen}
		<NewWorkspaceDialog runners={nav.runners.runners} loaded={nav.runners.loaded} connectHref={dialogs.connectHref()} buckets={nav.buckets.choices.map((b) => ({ ...b, provider: PROVIDER_LABEL[b.provider] }))} busy={nav.creating} error={nav.createError} oncreate={createWorkspace} onclose={() => (nav.newOpen = false)} />
	{/if}
{/if}

<style>
	.shell-note {
		padding: var(--s4);
	}
	.shell-wait {
		display: flex;
		justify-content: center;
		padding-top: var(--s6);
	}
</style>
