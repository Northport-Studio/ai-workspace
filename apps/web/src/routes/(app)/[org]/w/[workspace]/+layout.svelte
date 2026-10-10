<script lang="ts">
	import { onDestroy, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { isOrgAdmin } from "@yard/shared";
	import { AvatarStack, Button, Drawer, Icon, IconButton, NavMenu, OfflineBanner, Spinner } from "@yard/shared/ui";
	import { hub } from "#lib/realtime/hub.ts";
	import ContainerDialogs from "#lib/container/ContainerDialogs.svelte";
	import { closeConnectRepos, CONNECT_REPOS_PARAM, connectReposReturn, openConnectRepos } from "#lib/repos/connect.ts";
	import ConnectReposDialog from "#lib/repos/ConnectReposDialog.svelte";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { formatKeys, hotkeys } from "#lib/hotkeys.svelte.ts";
	import { CommandPalette } from "#lib/palette/palette.svelte.ts";
	import PaletteHost from "#lib/palette/PaletteHost.svelte";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { chatCover } from "#lib/state/layout.svelte.ts";
	import AppTopBar from "#lib/workspace/AppTopBar.svelte";
	import BoardTabs from "#lib/canvas/BoardTabs.svelte";
	import SheetTabs from "#lib/canvas/SheetTabs.svelte";
	import CanvasDock from "#lib/workspace/CanvasDock.svelte";
	import ChatWindow from "#lib/workspace/ChatWindow.svelte";
	import { githubResultText } from "#lib/state/github.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { closeSettings, openSettings, parseSettingsTab, PROJECT_PARAM, SETTINGS_PARAM } from "#lib/settings/tabs.ts";
	import { provideSession, WorkspaceSession, type WorkspaceDto } from "#lib/state/workspace.svelte.ts";
	import BottomArea from "#lib/workspace/BottomArea.svelte";
	import ContainersSidebar from "#lib/workspace/ContainersSidebar.svelte";
	import { WorkspaceNav } from "#lib/workspace/nav.svelte.ts";
	import NewWorkspaceDialog from "#lib/workspace/NewWorkspaceDialog.svelte";
	import { PROVIDER_LABEL } from "#lib/state/buckets.svelte.ts";
	import { feedback } from "#lib/feedback/feedback.svelte.ts";
	import SettingsDialog from "#lib/workspace/SettingsDialog.svelte";
	import ShareDialog from "#lib/workspace/ShareDialog.svelte";
	import { provideShell } from "#lib/workspace/shell.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import WorkspaceFooter from "#lib/workspace/WorkspaceFooter.svelte";
	import ArchivedWorkspace from "#lib/archived/ArchivedWorkspace.svelte";
	import RecoverDialog from "#lib/workspace/RecoverDialog.svelte";
	import { RecoverFlow } from "#lib/workspace/recover.svelte.ts";
	import { projectTabs, viewSwitch, workspaceTabs } from "#lib/workspace/views.svelte.ts";

	let { children } = $props();

	const org = getOrgState();
	const orgSlug = $derived(page.params.org ?? "");
	const slug = $derived(page.params.workspace ?? "");

	let session = $state.raw<WorkspaceSession | null>(null);
	let shareOpen = $state(false);
	// The settings dialog is open when the address says so (`?settings=resources`), on the tab it names.
	const settingsTab = $derived(parseSettingsTab(page.url.searchParams.get(SETTINGS_PARAM)));
	// So is "Connect a repository" (`?connect-repos=1`): GitHub sends the browser back into it after installing or connecting.
	const connectReposOpen = $derived(page.url.searchParams.has(CONNECT_REPOS_PARAM));

	// GitHub came back with `?github=…`: say what happened once, then drop it from the address.
	$effect(() => {
		const result = connectReposOpen ? page.url.searchParams.get("github") : null;
		if (!result) return;
		untrack(() => {
			const message = githubResultText(result);
			if (message) toasts.show(message.text, message.tone);
			void openConnectRepos();
		});
	});

	// One session per workspace in the URL. A rename changes the slug of the workspace that is already open: nothing to restart then.
	$effect(() => {
		const wantedOrg = orgSlug;
		const wanted = slug;
		untrack(() => {
			if (session && session.orgSlug === wantedOrg && (session.workspace ? session.workspace.slug === wanted : session.slug === wanted)) return;
			session?.dispose();
			shareOpen = false;
			const user = auth.user!;
			const next = new WorkspaceSession(wantedOrg, wanted, { id: user.id, name: user.name, email: user.email });
			session = next;
			void next.init();
		});
	});
	onDestroy(() => session?.dispose());

	provideSession(() => session);
	provideShell({
		get org() {
			const current = org.org!;
			return { id: current.id, slug: current.slug, name: current.name };
		},
		get workspace() {
			return session!.workspace!;
		},
		get user() {
			return session!.user;
		},
		get canEdit() {
			return session?.canEdit ?? false;
		},
		get runnerOnline() {
			return session?.runnerOnline ?? false;
		},
		socket: hub,
		fileUrl: (path, container) => session!.fileUrl(path, container),
		toast: (text, tone) => void toasts.show(text, tone),
		openTerminal: () => session?.openTerminal(),
		openGit: () => session?.openGit(),
		openConflict: (id) => session?.openConflict(id),
		setView: (view) => session?.setView(view),
		setSelection: (blocks) => session?.setSelection(blocks),
		setChatScope: (scope) => session?.setChatScope(scope),
	});

	const workspace = $derived(session?.workspace ?? null);
	const layout = $derived(session?.layout ?? null);
	// While the workspace is being set up there is nothing to list or chat with: the setup message stands alone.
	const settingUp = $derived(workspace?.status === "provisioning");
	// The view tabs of the page on screen (Board · Files, or Spec · Context · Progress · Files · Git), for the keys 1–4.
	const viewBase = $derived(`/${orgSlug}/w/${slug}`);
	const containerSlug = $derived(page.params.container);
	$effect(() => {
		viewSwitch.tabs = containerSlug ? projectTabs(viewBase, containerSlug) : place === "board" || place === "files" || place === "monitors" ? workspaceTabs(viewBase, session?.sheetId ?? null) : [];
	});
	// Untracked: registering reads the table of keys it changes.
	$effect(() => untrack(() => viewSwitch.bindKeys()));
	// A terminal is a shell in the workspace: viewers do not get one.
	const canTerminal = $derived(!!workspace && workspace.role !== "viewer" && workspace.status === "ready");
	const panel = $derived(!layout || !workspace || workspace.status !== "ready" ? null : layout.panel === "terminal" && !canTerminal ? null : layout.panel);

	// ── The frame: the projects sidebar beside the page, the bottom bar under it, the chat docked on that bar ──
	const path = $derived(page.url.pathname.replace(/\/$/, ""));
	// The Monitors view and everything under it (a flow's editor, a run, a cron monitor, an insight board) is one place.
	const place = $derived<"board" | "files" | "monitors" | "project" | "other">(
		containerSlug ? "project" : path === viewBase ? "board" : path === `${viewBase}/files` ? "files" : path === `${viewBase}/monitors` || path.startsWith(`${viewBase}/monitors/`) ? "monitors" : "other",
	);
	// One setting for every page: collapsed beside a project, it is collapsed on the board and the files too.
	const projectsOpen = $derived(!!layout && layout.sidebarOpen);
	/** A narrow window has no room for the panel or its rail: the projects are a drawer from the top bar. */
	const drawerMode = $derived(viewport.narrow);
	// Going somewhere (a project picked in the drawer, Back) closes the drawer.
	$effect(() => {
		void page.url.pathname;
		untrack(() => {
			if (layout?.drawer) layout.drawer = false;
		});
	});
	/** The workspace's view and board on screen, for the sidebar's Workspace row to come back to. */
	$effect(() => {
		const href = place === "board" ? (session?.sheetId ? `${viewBase}?sheet=${encodeURIComponent(session.sheetId)}` : viewBase) : place === "files" ? `${viewBase}/files` : place === "monitors" ? `${viewBase}/monitors` : null;
		if (href && session) untrack(() => (session!.workspaceHref = href));
	});
	const workspaceHref = $derived(session?.workspaceHref?.startsWith(viewBase) ? session.workspaceHref : viewBase);
	let frameEl = $state<HTMLElement>();
	let frameWidth = $state(0);
	let frameHeight = $state(0);
	/**
	 * How much of the right edge the open chat panel takes, from its mode and the width alone: what is centred along
	 * the bottom (the selection bar, a project's unsynced edits) centres left of it, so the chat never moves anything
	 * else. A phone's chat is a sheet over everything.
	 */
	const cover = $derived(!layout || viewport.phone ? 0 : chatCover(layout.chat, frameWidth, layout.chatSize));
	/** The project whose board the bottom bar's tab opens. */
	const projectBoardHref = $derived(containerSlug ? `${viewBase}/c/${containerSlug}?tab=context&board` : null);
	const onProjectBoard = $derived(place === "project" && page.url.searchParams.get("tab") === "context" && page.url.searchParams.has("board"));
	$effect(() =>
		hotkeys.register([{ keys: "Mod+B", label: "Show or collapse the projects", group: "Workspace", run: () => (layout && viewport.narrow ? (layout.drawer = !layout.drawer) : layout?.toggleSidebar()) }]),
	);

	// The header's switchers: the person's organizations, and this organization's workspaces (kept live while a workspace is open).
	const nav = new WorkspaceNav(
		() => org.org?.id,
		() => orgSlug,
	);
	const palette = new CommandPalette({
		session: () => session,
		orgSlug: () => orgSlug,
		orgAdmin: () => isOrgAdmin(org.org?.role),
		canTerminal: () => canTerminal,
		newWorkspace: () => nav.openNew(),
		share: () => (shareOpen = true),
		signOut: async () => {
			if (await auth.signOut()) await goto("/signin");
		},
	});
	const base = $derived(`/${orgSlug}/w/${slug}`);
	const needsYou = $derived((session?.containers ?? []).filter((c) => c.agentState === "awaiting_input").length);
	$effect(() => {
		if (org.org?.id) return nav.workspaces.watch();
	});
	// Runner state only matters while the "New workspace" dialog is open.
	$effect(() => {
		if (nav.newOpen && org.org?.id) return nav.runners.watch();
	});
	const orgAdmin = $derived(isOrgAdmin(org.org?.role));

	async function createWorkspace(name: string, runnerId: string, useGpu: boolean, storageBucketId: string | null) {
		const href = await nav.create(name, runnerId, useGpu, storageBucketId);
		if (href) await goto(href);
	}

	function saved(ws: WorkspaceDto) {
		// The new address has no `?settings=`: going there closes the dialog too.
		if (ws.slug !== slug) void goto(`/${orgSlug}/w/${ws.slug}`, { replaceState: true });
		else void closeSettings();
	}

	// An archived workspace opens read-only; "Recover" sets it up again and the page follows it to ready.
	const recover = new RecoverFlow(
		() => org.org?.id,
		(recovered) => {
			toasts.show(`Recovering ${recovered.name}${recovered.runner ? ` on ${recovered.runner.name}` : ""}…`);
			void session?.refresh();
		},
	);
	onDestroy(() => recover.dispose());

	function archived() {
		toasts.show("Archived · runtime stopped, files kept in storage");
		void goto(`/${orgSlug}`);
	}
</script>

<svelte:head><title>{workspace?.name ?? "Workspace"} · Yard</title></svelte:head>

<!-- Covers the org layout: the workspace is a full-window surface. -->
<div class="fixed inset-0 z-30 flex flex-col overflow-hidden bg-bg pl-[var(--safe-left)] pr-[var(--safe-right)] pt-[var(--safe-top)] text-fg" data-page="workspace">
	{#key session}
		{#if !session || session.loading}
			<div class="grid h-full place-items-center"><Spinner size={18} /></div>
		{:else if !workspace || !layout}
			<div class="grid h-full place-items-center p-[24px]">
				<div class="flex max-w-[380px] flex-col items-center gap-[12px] text-center" data-workspace-state="missing">
					<h1 class="m-0 text-h3 font-semibold">Workspace not available</h1>
					<p class="m-0 text-small text-fg-muted">{session.notFound ? "This workspace does not exist, or you do not have access to it." : (session.error ?? "Something went wrong.")}</p>
					<Button variant="secondary" size="sm" href="/{orgSlug}">Back to workspaces</Button>
				</div>
			</div>
		{:else if workspace.status === "archived"}
			<ArchivedWorkspace {session} backHref="/{orgSlug}" canRecover={workspace.role === "owner"} recovering={recover.busyId === workspace.id} onrecover={() => recover.start(workspace)} />
			{#if recover.target}
				<RecoverDialog
					workspaceName={recover.target.name}
					previousRunnerId={recover.target.runner?.id ?? null}
					runners={recover.runners.runners}
					loaded={recover.runners.loaded}
					runnersHref="/{orgSlug}/runners"
					busy={recover.busyId !== null}
					error={recover.error}
					onrecover={(runnerId) => recover.target && recover.recover(recover.target, runnerId)}
					onclose={() => recover.close()}
				/>
			{/if}
		{:else}
			<AppTopBar
				{nav}
				onshare={() => (shareOpen = true)}
				onfeedback={() => feedback.show({ orgId: session?.workspace?.orgId, workspaceId: session?.workspace?.id })}
				{orgSlug}
				org={org.org ? { id: org.org.id, name: org.org.name, role: org.org.role } : null}
				{workspace}
				admin={orgAdmin}
				links={[{ label: "Projects", href: session.containers[0] ? `${base}/c/${session.containers[0].slug}` : base, count: session.containers.length, current: place === "project" }]}
				onsearch={() => palette.show()}
				projects={drawerMode && !settingUp ? { count: session.containers.length, needsYou, open: layout.drawer, onopen: () => (layout.drawer = true) } : undefined}
			>
				{#snippet menus()}
					<NavMenu
						id="projects"
						label="Projects"
						count={needsYou || undefined}
						countLabel="need you"
						current={place === "project"}
						open={nav.menu === "projects"}
						ontoggle={(open) => nav.toggle("projects", open)}
						groups={nav.projectMenuGroups(session!, base, containerSlug ?? null)}
						actions={[
							...(session!.canEdit ? [{ id: "new", label: "New project", icon: "plus" as const }, { id: "from-selection", label: "Start from selected blocks", icon: "board" as const }] : []),
							{ id: "closed", label: "Closed projects", icon: "archive" as const },
						]}
						description="A project is one change: a spec, an agent working in its own container, and a branch you review and push."
						searchLabel="Find a project"
						query={nav.queries.projects}
						onquery={(q) => nav.setQuery("projects", q)}
						empty="No open projects. Select blocks on the board and choose Write spec."
						onaction={(action) => {
							if (action.id === "new") session?.createSpec([], null);
							if (action.id === "from-selection") session?.createSpec(session.contextBlocks, null);
							if (action.id === "closed") void openSettings("projects");
						}}
					/>
					{/snippet}
				{#snippet extra()}
					<span class="hidden md:flex" data-presence><AvatarStack people={session!.everyone} /></span>
					<!-- A phone has this as a row of the Menu panel instead (`menuRows`). -->
					<span class="contents max-sm:hidden">
						<IconButton label="Workspace settings" onclick={() => openSettings("general")}><Icon name="gear" size={20} /></IconButton>
					</span>
					<Button variant="secondary" size="md" class="max-sm:hidden" onclick={() => (shareOpen = true)}>Share</Button>
				{/snippet}
				{#snippet menuRows(close)}
					<button type="button" class="flex min-h-11 items-center gap-2 rounded-control border-none bg-transparent px-3 text-left text-body text-fg hover:bg-surface-hover" data-menu-settings onclick={() => (close(), openSettings("general"))}>
						<Icon name="gear" size={16} class="text-fg-muted" />Workspace settings
					</button>
				{/snippet}
			</AppTopBar>

			{#if workspace.status === "ready" && !session.runnerOnline}
				<OfflineBanner runnerName={workspace.runner?.name ?? "none"} lastSynced={relativeTime(workspace.lastSyncedAt) || undefined} storage={workspace.storageConnected && !!workspace.lastSyncedAt} />
			{/if}

			<div class="relative flex min-h-0 flex-1">
				<!-- Beside the page on every page, so going from the board to a project and back changes only what is right of it. -->
				{#if !settingUp && !drawerMode}
					<ContainersSidebar {session} open={projectsOpen} place="beside" {workspaceHref} onWorkspace={place === "board" || place === "files" || place === "monitors"} ontoggle={(open) => layout.setSidebar(open)} />
				{/if}

				<div class="relative flex min-w-0 flex-1 flex-col">
					<!-- The page and the bottom bar under it; the chat panel stands on the bar's bottom edge. -->
					<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" bind:this={frameEl} bind:clientWidth={frameWidth} bind:clientHeight={frameHeight} data-content-frame>
						<div class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" style="--chat-cover:{cover}px" data-content>
							{#if workspace.status === "provisioning"}
								<div class="grid h-full place-items-center p-6">
									<div class="flex max-w-[400px] flex-col items-center gap-3 text-center" data-workspace-state="provisioning">
										<Spinner size={20} />
										<p class="m-0 text-body text-fg">Setting up the workspace on <span class="font-mono text-small">{workspace.runner?.name ?? "its runner"}</span></p>
										<p class="m-0 text-body text-fg-muted">The board opens as soon as it is ready.</p>
									</div>
								</div>
							{:else if workspace.status === "error"}
								<div class="grid h-full place-items-center p-6">
									<div class="flex max-w-[440px] flex-col items-center gap-3 text-center" data-workspace-state="error">
										<h1 class="m-0 text-h3 font-bold">This workspace could not be set up</h1>
										<p class="m-0 break-words text-body text-fg-muted">{workspace.error ?? "The runner reported a failure while creating it."}</p>
										{#if session.isOwner}<Button variant="primary" loading={session.retrying} onclick={() => session!.retry()}>Retry setup</Button>{/if}
									</div>
								</div>
							{:else}
								{@render children()}
							{/if}
						</div>
						{#if !settingUp}
							<CanvasDock session={session!} {layout} {cover}>
								{#snippet boards()}
									{#if place === "project" && projectBoardHref}
										<!-- A project has one board. -->
										<SheetTabs tabs={[{ id: null, name: "Board", restricted: false, canEdit: false, canManage: false }]} active={onProjectBoard ? null : undefined} canCreate={false} onselect={() => void goto(projectBoardHref)} oncreate={() => {}} onrenamestart={() => {}} onrename={() => {}} onmove={() => {}} onaccess={() => {}} ondelete={() => {}} />
									{:else}
										<BoardTabs session={session!} onBoard={place === "board"} base={viewBase} />
									{/if}
								{/snippet}
							</CanvasDock>
							<ChatWindow {session} {layout} bounds={{ width: frameWidth, height: frameHeight }} frame={frameEl} />
						{/if}
					</div>

					{#if panel}
						<BottomArea {session} {panel} />
					{/if}
					<WorkspaceFooter {session} terminal={canTerminal} />
				</div>
			</div>

			{#if drawerMode && layout.drawer && !settingUp}
				<Drawer label="Projects" data={{ "data-projects-drawer": "" }} onclose={() => (layout.drawer = false)}>
					<ContainersSidebar {session} open place="drawer" {workspaceHref} onWorkspace={place === "board" || place === "files" || place === "monitors"} ontoggle={(open) => (layout.drawer = open)}>
						{#snippet header()}
							<!-- A phone's top bar has room for the workspace switcher only: the organization is here. -->
							<a href="/{orgSlug}" class="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-body text-fg no-underline hover:bg-surface-hover" data-drawer-org>
								<Icon name="users" size={16} class="flex-none text-fg-muted" />
								<span class="min-w-0 flex-1 truncate"><span class="text-fg-muted">Organisation</span> {org.org?.name ?? orgSlug}</span>
								<Icon name="chevron-right" size={16} class="flex-none text-fg-muted" />
							</a>
						{/snippet}
					</ContainersSidebar>
				</Drawer>
			{/if}
			{#if shareOpen}
				<ShareDialog {session} orgName={org.org?.name ?? orgSlug} onclose={() => (shareOpen = false)} />
			{/if}
			{#if settingsTab}
				<!-- If the dialog itself fails, say so and close it: the workspace stays on screen, not the error page. -->
				<svelte:boundary
					onerror={(error) => {
						console.error("workspace settings:", error);
						toasts.show(`Workspace settings could not be opened: ${(error as Error)?.message || "something went wrong"}`, "error");
						void closeSettings();
					}}
				>
					<SettingsDialog
						{session}
						tab={settingsTab}
						project={page.url.searchParams.get(PROJECT_PARAM)}
						ontab={(tab) => openSettings(tab)}
						onsaved={saved}
						onarchived={archived}
						onshare={async () => {
							await closeSettings();
							shareOpen = true;
						}}
						onclose={() => closeSettings()}
					/>
					{#snippet failed()}{/snippet}
				</svelte:boundary>
			{/if}
			<ContainerDialogs {session} />
			{#if connectReposOpen && org.org}
				<ConnectReposDialog
					orgId={org.org.id}
					orgName={org.org.name}
					isAdmin={org.isAdmin}
					next={connectReposReturn()}
					onclose={async () => {
						await closeConnectRepos();
						session?.connectReposClosed();
					}}
				/>
			{/if}
			<PaletteHost {palette} />
			{#if nav.newOpen}
				<NewWorkspaceDialog runners={nav.runners.runners} loaded={nav.runners.loaded} runnersHref="/{orgSlug}/runners" buckets={nav.buckets.choices.map((b) => ({ ...b, provider: PROVIDER_LABEL[b.provider] }))} busy={nav.creating} error={nav.createError} oncreate={createWorkspace} onclose={() => (nav.newOpen = false)} />
			{/if}
		{/if}
	{/key}
</div>
