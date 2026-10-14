<script lang="ts">
	import { onDestroy, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { isOrgAdmin } from "@yard/shared";
	import { Button, Drawer, Icon, OfflineBanner, PlaceBar, Sheet, Spinner, type PlaceBarItem, type PresencePerson } from "@yard/shared/ui";
	import { hub } from "#lib/realtime/hub.ts";
	import ContainerDialogs from "#lib/container/ContainerDialogs.svelte";
	import DocDeleteDialog from "#lib/board/DocDeleteDialog.svelte";
	import MonitorHost from "#lib/monitors/MonitorHost.svelte";
	import { closeConnectRepos, CONNECT_REPOS_PARAM, connectReposReturn, openConnectRepos } from "#lib/repos/connect.ts";
	import ConnectReposDialog from "#lib/repos/ConnectReposDialog.svelte";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { formatKeys, hotkeys } from "#lib/hotkeys.svelte.ts";
	import { CommandPalette } from "#lib/palette/palette.svelte.ts";
	import PaletteHost from "#lib/palette/PaletteHost.svelte";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { chatCover, chatDocks, NAV_SIDEBAR, navSidebarWidth } from "#lib/state/layout.svelte.ts";
	import AppTopBar from "#lib/workspace/AppTopBar.svelte";
	import CanvasDock from "#lib/workspace/CanvasDock.svelte";
	import ChatWindow from "#lib/workspace/ChatWindow.svelte";
	import { githubResultText } from "#lib/state/github.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { closeSettings, openSettings, parseSettingsTab, PROJECT_PARAM, SETTINGS_PARAM } from "#lib/settings/tabs.ts";
	import { contextDefaults, projectChatReads } from "#lib/state/default-context.ts";
	import { preferences } from "#lib/state/preferences.svelte.ts";
	import { provideSession, WorkspaceSession, type WorkspaceDto } from "#lib/state/workspace.svelte.ts";
	import BottomArea from "#lib/workspace/BottomArea.svelte";
	import { chatPlaceLabel } from "#lib/workspace/chat-place.ts";
	import { firstPlace, lastPlace, placeOf, rememberPlace, tabHref } from "#lib/workspace/places.ts";
	import { shareRequest } from "#lib/workspace/home.svelte.ts";
	import { PeopleCount } from "#lib/workspace/people.svelte.ts";
	import { RunningApps } from "#lib/apps/running.svelte.ts";
	import { NavLevel } from "#lib/workspace/nav-level.svelte.ts";
	import WorkspaceNavHost from "#lib/workspace/WorkspaceNavHost.svelte";
	import { WorkspaceNav } from "#lib/workspace/nav.svelte.ts";
	import NewWorkspaceDialog from "#lib/workspace/NewWorkspaceDialog.svelte";
	import { PROVIDER_LABEL } from "#lib/state/buckets.svelte.ts";
	import { feedback } from "#lib/feedback/feedback.svelte.ts";
	import SettingsDialog from "#lib/workspace/SettingsDialog.svelte";
	import ShareDialog from "#lib/workspace/ShareDialog.svelte";
	import { provideShell } from "#lib/workspace/shell.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { presenceWhere, runnerChip } from "#lib/workspace/top-bar.ts";
	import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import WorkspaceFooter from "#lib/workspace/WorkspaceFooter.svelte";
	import ArchivedWorkspace from "#lib/archived/ArchivedWorkspace.svelte";
	import RecoverDialog from "#lib/workspace/RecoverDialog.svelte";
	import { RecoverFlow } from "#lib/workspace/recover.svelte.ts";
	import { placeTabs, projectTabs, viewSwitch } from "#lib/workspace/views.svelte.ts";

	let { children } = $props();

	const org = getOrgState();
	const orgSlug = $derived(page.params.org ?? "");
	const slug = $derived(page.params.workspace ?? "");

	let session = $state.raw<WorkspaceSession | null>(null);
	/** How the workspace was arrived at: by its bare address (no place asked for yet), or already on a place. */
	let arrival = $state<"bare" | "placed">("placed");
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
			// The bare workspace address asks for no place in particular: it opens where this person was last.
			arrival = page.url.pathname.replace(/\/$/, "") === `/${wantedOrg}/w/${wanted}` && page.url.search === "" ? "bare" : "placed";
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
	const viewBase = $derived(`/${orgSlug}/w/${slug}`);
	const containerSlug = $derived(page.params.container);
	// The place on screen. The Monitors view and everything under it (a flow's editor, a run, an insight board) is one place.
	const place = $derived(placeOf(page.url.pathname, viewBase));
	/** The board tab that was open last, for everything that goes "to the board". */
	const boardHref = $derived(session?.workspaceHref?.startsWith(viewBase) ? session.workspaceHref : viewBase);
	// The keys 1 to 4: Home, the board, Projects, Monitors; in a project, its own views.
	$effect(() => {
		viewSwitch.tabs = containerSlug ? projectTabs(viewBase, containerSlug) : placeTabs(viewBase, boardHref);
	});
	// Untracked: registering reads the table of keys it changes.
	$effect(() => untrack(() => viewSwitch.bindKeys()));
	// A terminal is a shell in the workspace: viewers do not get one.
	const canTerminal = $derived(!!workspace && workspace.role !== "viewer" && workspace.status === "ready");
	const panel = $derived(!layout || !workspace || workspace.status !== "ready" ? null : layout.panel === "terminal" && !canTerminal ? null : layout.panel);

	// ── The frame: the sidebar beside the page, the bottom bar under it, the chat beside or over it ──
	// One setting for every page: collapsed beside a project, it is collapsed on a board and the files too.
	const projectsOpen = $derived(!!layout && layout.sidebarOpen);
	/** The sidebar's level: the places, or the projects. A project on screen shows the projects. */
	const navLevel = new NavLevel();
	$effect(() => {
		const project = place === "project" ? (containerSlug ?? null) : null;
		untrack(() => navLevel.follow(project));
	});
	/** A narrow window has no room for the sidebar or its rail: it is a drawer from the top bar. A phone has the places along the bottom instead. */
	const drawerMode = $derived(viewport.narrow);
	/** A phone's list of boards, opened from the bottom bar. */
	let phoneList = $state<"boards" | null>(null);
	// Going somewhere (a project picked in the drawer, a board in the list, Back) closes what was opened to get there.
	$effect(() => {
		void page.url.pathname;
		void page.url.search;
		untrack(() => {
			if (layout?.drawer) layout.drawer = false;
			phoneList = null;
		});
	});
	$effect(() => {
		if (!viewport.phone) phoneList = null;
	});
	/** The board tab on screen, for "the board" to come back to. */
	$effect(() => {
		if (place !== "board" || !session) return;
		const href = tabHref(viewBase, session.sheetId);
		untrack(() => (session!.workspaceHref = href));
	});

	// The workspace opens on the place this person visited last (kept per person per workspace in this browser).
	$effect(() => {
		if (arrival !== "bare" || !workspace || workspace.status !== "ready") return;
		untrack(() => {
			arrival = "placed";
			// Still on the bare address: somewhere else was not asked for meanwhile.
			if (page.url.pathname.replace(/\/$/, "") !== viewBase || page.url.search !== "") return;
			const href = lastPlace(auth.user!.id, workspace.id, viewBase) ?? firstPlace(viewBase);
			if (href !== viewBase) void goto(href, { replaceState: true });
		});
	});
	$effect(() => {
		if (arrival !== "placed" || !workspace || workspace.status !== "ready" || place === "project" || place === "start" || place === "other") return;
		// A page under Monitors (a flow, an insight board) may be gone next time: the list it belongs to is what is kept.
		const href = place === "monitors" ? `${viewBase}/monitors` : `${page.url.pathname.replace(/\/$/, "")}${place === "board" && page.url.searchParams.get("sheet") ? `?sheet=${encodeURIComponent(page.url.searchParams.get("sheet")!)}` : ""}`;
		untrack(() => rememberPlace(auth.user!.id, workspace.id, viewBase, href));
	});

	// Every pinned block of every tab: the tabs are followed as the list of boards changes, and the chat's context line is fed from them.
	$effect(() => {
		const current = session;
		if (!current || workspace?.status !== "ready") return;
		void current.sheets?.items;
		void current.runnerOnline;
		untrack(() => current.pinnedIndex.sync());
	});
	$effect(() => {
		const current = session;
		if (!current) return;
		// Only the open board's pins: the agent reads no other board's.
		const refs = current.pinnedIndex.refsOn(current.sheets?.boardOf(current.sheetId)?.id);
		untrack(() => {
			const now = current.pinned;
			if (now.length !== refs.length || now.some((entry, i) => entry.id !== refs[i]!.id || entry.label !== refs[i]!.label || entry.repoId !== refs[i]!.repoId)) current.pinned = refs;
		});
	});
	let frameEl = $state<HTMLElement>();
	let frameWidth = $state(0);
	let frameHeight = $state(0);
	/**
	 * How much of the right edge the open chat panel takes, from its mode and the width alone: what is centred along
	 * the bottom (the selection bar, a project's unsynced edits) centres left of it, so the chat never moves anything
	 * else. A phone's chat is a sheet over everything.
	 */
	/** A wide window has the chat as a column at the right of the page, so it covers nothing. */
	const chatDocked = $derived(chatDocks(viewport.width));
	/** A board's page has its chats as a column of its own (`DocChats`): no chat button or panel over it. */
	const boardOn = $derived((place === "board" || place === "uploads" || place === "prototype") && !!session?.board);
	/** A phone on a board: the board's own header stands in for the top bar, and its drawer for the places. */
	const boardPhone = $derived(viewport.phone && boardOn);
	const cover = $derived(!layout || viewport.phone || chatDocked ? 0 : chatCover(layout.chat, frameWidth, layout.chatSize));
	/** The row the page shares with the sidebar and the docked chat. */
	let rowWidth = $state(0);
	/** The sidebar's right edge is dragged to resize it; the layout keeps the width asked for and fits it to the window. */
	const sidebarResize = $derived(layout ? { min: NAV_SIDEBAR.min, max: navSidebarWidth(rowWidth, NAV_SIDEBAR.max), onresize: (width: number) => layout.resizeSidebar(width), onend: () => layout.endSidebarResize(), onreset: () => layout.resetSidebarWidth() } : undefined);
	let rowHeight = $state(0);
	/** "Show the quick start" in the workspace menu: a hidden guide is shown again, and its page opens. */
	async function showQuickStart() {
		if (!session) return;
		if (session.workspace?.quickStart.hiddenAt && session.workspace.role !== "viewer" && !(await session.setQuickStartHidden(false))) return;
		void goto(`${viewBase}/home`);
	}
	/** What the chat's context line says about where the person is. */
	const chatDefaults = $derived.by(() => {
		const chosen = contextDefaults(preferences.value);
		const scope = session?.chatScope;
		return { ...chosen, project: projectChatReads(chosen.project, scope ? session?.containerState?.byId(scope.containerId) : null) };
	});
	const chatPlace = $derived(chatPlaceLabel({ place, project: !!session?.chatScope, focus: session?.chatFocus, defaults: chatDefaults }));
	$effect(() =>
		hotkeys.register([
			{ keys: "Mod+B", label: "Show or collapse the sidebar", group: "Workspace", run: () => void (viewport.phone ? (phoneList = phoneList ? null : "boards") : layout && viewport.narrow ? (layout.drawer = !layout.drawer) : layout?.toggleSidebar()) },
		]),
	);
	const needsYou = $derived((session?.containers ?? []).filter((c) => c.agentState === "awaiting_input").length);
	/** A phone's four places along the bottom. Boards opens a list; the others are pages. The rest is in "Menu". */
	const phonePlaces = $derived<PlaceBarItem[]>([
		{ id: "home", label: "Home", icon: "home", href: `${viewBase}/home`, current: place === "home" || place === "start" },
		{ id: "boards", label: "Boards", icon: "board", current: place === "board" },
		{ id: "projects", label: "Projects", icon: "layers", href: `${viewBase}/projects`, current: place === "projects" || place === "project", dot: needsYou ? `${needsYou} need you` : undefined },
		{ id: "monitors", label: "Monitors", icon: "activity", href: `${viewBase}/monitors`, current: place === "monitors" },
	]);
	/** The places a phone's bottom bar has no room for: rows of its "Menu" panel. */
	const morePlaces = $derived([
		{ id: "insights", label: "Insights", icon: "table" as const, href: `${viewBase}/insights` },
		{ id: "apps", label: "Apps", icon: "globe" as const, href: `${viewBase}/apps` },
		{ id: "feedback", label: "Feedback", icon: "feedback" as const, href: `${viewBase}/feedback` },
		{ id: "pinned", label: "Pinned", icon: "pin" as const, href: `${viewBase}/pinned` },
		{ id: "files", label: "Files", icon: "folder" as const, href: `${viewBase}/files` },
	]);
	/** Who is here, for the top bar's faces: the others first, then this person. */
	const here = $derived<PresencePerson[]>(
		session
			? [
					...[...new Map(session.people.map((person) => [person.userId, person])).values()].map((person) => ({ id: person.userId, name: person.name, ...presenceWhere(person.view, viewBase, boardHref) })),
					{ id: session.user.id, name: session.user.name, you: true },
				]
			: [],
	);
	/** The runner in the top bar, only while it is offline, lagging (read-only) or near a limit. */
	let checkingRunner = $state(false);
	const runnerState = $derived.by(() => {
		if (!session || !workspace) return null;
		const chip = runnerChip({
			runner: workspace.runner,
			ready: workspace.status === "ready",
			online: session.runnerOnline,
			load: session.health.load,
			lastSyncedAt: session.lastSyncedAt ?? workspace.lastSyncedAt,
			storage: workspace.storageConnected,
			lag: session.health.lagReason ? { reason: session.health.lagReason, sinceReplyMs: session.health.sinceReplyMs } : null,
		});
		if (!chip) return null;
		return {
			...chip,
			retrying: checkingRunner,
			onretry: async () => {
				checkingRunner = true;
				try {
					await session?.refresh();
				} finally {
					checkingRunner = false;
				}
			},
			onmove: chip.kind === "offline" && workspace.storageConnected && workspace.role === "owner" ? () => void openSettings("runner") : undefined,
			settingsHref: workspace.runner ? runnerSettingsUrl(page.url.href, workspace.runner.id) : undefined,
		};
	});
	// A page asked for the share dialog (the guide's "Invite").
	$effect(() => {
		if (!shareRequest.open) return;
		untrack(() => {
			shareRequest.open = false;
			shareOpen = true;
		});
	});
	// "Apps" in the sidebar says how many of the workspace's own apps run.
	const runningApps = new RunningApps();
	$effect(() => {
		const id = workspace?.status === "ready" ? workspace.id : null;
		if (id) return untrack(() => runningApps.follow(id));
	});
	// "People" in the sidebar says how many can open the workspace.
	const people = new PeopleCount();
	$effect(() => {
		const id = workspace?.status === "ready" ? workspace.id : null;
		void shareOpen;
		if (id) untrack(() => void people.load(id));
	});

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
			{#if !boardPhone}
			<AppTopBar
				{nav}
				onshare={() => (shareOpen = true)}
				onfeedback={() => feedback.show({ orgId: session?.workspace?.orgId, workspaceId: session?.workspace?.id })}
				{orgSlug}
				org={org.org ? { id: org.org.id, name: org.org.name, role: org.org.role } : null}
				{workspace}
				workspaceActions={[
					{ id: "workspace-settings", label: "Workspace settings", short: "Settings", icon: "gear" },
					{ id: "repositories", label: "Repositories", icon: "repo" },
					...(!settingUp && workspace.status === "ready" && !session.quickStart ? [{ id: "quick-start", label: "Show the quick start", icon: "check-circle" as const }] : []),
				]}
				onworkspaceaction={(id) => (id === "quick-start" ? void showQuickStart() : id === "workspace-settings" ? void openSettings("general") : id === "repositories" ? void openSettings("repositories") : undefined)}
				admin={orgAdmin}
				onsearch={() => palette.show()}
				projects={drawerMode && !viewport.phone && !settingUp ? { count: session.containers.length, needsYou, open: layout.drawer, onopen: () => (layout.drawer = true) } : undefined}
				people={here}
				runner={runnerState}
			>
				{#snippet places(close)}
					<!-- The places a phone's bottom bar has no room for. -->
					<div class="mt-2 flex flex-col border-t border-line p-1 pt-2" data-switcher-places>
						<h3 class="m-0 px-3 pb-1 text-small font-medium text-fg-muted">In {workspace.name}</h3>
						{#each morePlaces as item (item.id)}
							<a href={item.href} class="flex min-h-11 items-center gap-2 rounded-control px-3 text-body text-fg no-underline hover:bg-surface-hover" data-menu-place={item.id} onclick={() => close()}>
								<Icon name={item.icon} size={16} class="text-fg-muted" />{item.label}
							</a>
						{/each}
					</div>
				{/snippet}
			</AppTopBar>
			{/if}

			{#if boardPhone && workspace.status === "ready" && !session.runnerOnline}
				<!-- A board on a phone has no top bar for the runner's strip: the banner says it instead. -->
				<OfflineBanner runnerName={workspace.runner?.name ?? "none"} lastSynced={relativeTime(workspace.lastSyncedAt) || undefined} storage={workspace.storageConnected && !!workspace.lastSyncedAt} />
			{/if}

			<!-- A phone's footer sits over its bottom bars, so the places are the last thing on the screen. -->
			{#snippet footer()}<WorkspaceFooter session={session!} terminal={canTerminal} runners={nav.runners} {orgAdmin} />{/snippet}

			<div class="relative flex min-h-0 flex-1" bind:clientWidth={rowWidth} bind:clientHeight={rowHeight} data-workspace-row>
				<!-- Beside the page on every page, so going from a board to a project and back changes only what is right of it. -->
				{#if !settingUp && !drawerMode}
					<WorkspaceNavHost {session} open={projectsOpen} variant="beside" base={viewBase} {place} level={navLevel} monitors={session.monitorsNav} apps={runningApps.count} people={people.count} onpeople={() => (shareOpen = true)} ontoggle={(open) => layout.setSidebar(open)} width={navSidebarWidth(rowWidth, layout.sidebarWidth)} resize={sidebarResize} />
				{/if}

				<div class="relative flex min-w-0 flex-1 flex-col">
					<!-- The page and the bottom bar under it; a floating chat panel stands on the bar's bottom edge. -->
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
							{#if viewport.phone && !boardPhone}{@render footer()}{/if}
							<!-- A page with its chat as a fixed column has no chat button: the chat is always there. -->
							{#if !(chatDocked && session.chatPin) && !boardOn}<CanvasDock session={session!} {layout} prompt={place === "pinned" ? "Ask about what is pinned" : place === "project" ? "Ask the project agent" : undefined} />{/if}
							{#if !chatDocked && !boardOn}
								<ChatWindow {session} {layout} bounds={{ width: frameWidth, height: frameHeight }} frame={frameEl} place={chatPlace} pin={session.chatPin} />
							{/if}
						{/if}
					</div>

					{#if panel}
						<BottomArea {session} {panel} />
					{/if}
				</div>

				{#if chatDocked && !settingUp && !boardOn}
					<ChatWindow {session} {layout} docked bounds={{ width: rowWidth, height: rowHeight }} place={chatPlace} pin={session.chatPin} />
				{/if}
			</div>
			{#if boardPhone}
				<!-- A board on a phone: its header and its drawer take the places' room. -->
			{:else if viewport.phone && !settingUp}
				<PlaceBar items={phonePlaces} onpick={(id, href) => (href ? void goto(href) : (phoneList = id === "boards" ? id : null))} />
			{:else}
				{@render footer()}
			{/if}

			{#if drawerMode && !viewport.phone && layout.drawer && !settingUp}
				<Drawer label="Workspace" data={{ "data-projects-drawer": "" }} onclose={() => (layout.drawer = false)}>
					<WorkspaceNavHost {session} open variant="drawer" base={viewBase} {place} level={navLevel} monitors={session.monitorsNav} apps={runningApps.count} people={people.count} onpeople={() => (shareOpen = true)} ontoggle={(open) => (layout.drawer = open)} />
				</Drawer>
			{/if}
			{#if viewport.phone && phoneList && !settingUp}
				<Sheet title="Boards" data={{ "data-place-list": phoneList }} onclose={() => (phoneList = null)}>
					<WorkspaceNavHost {session} open variant="sheet" only="boards" base={viewBase} {place} onpeople={() => (shareOpen = true)} ontoggle={(open) => !open && (phoneList = null)} />
				</Sheet>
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
			<DocDeleteDialog {session} />
			<MonitorHost {session} />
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
