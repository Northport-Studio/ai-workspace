<script lang="ts">
	import { onDestroy, untrack } from "svelte";
	import { MediaQuery } from "svelte/reactivity";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { isOrgAdmin } from "@yard/shared";
	import { AccountMenu, AppHeader, AvatarStack, Button, CommandPalette, NavSwitcher, OfflineBanner, ResizeHandle, SidebarToggle, Spinner } from "@yard/shared/ui";
	import { formatKeys, hotkeys, KEYS, matches } from "#lib/hotkeys.svelte.ts";
	import { CommandPalette as Palette } from "#lib/palette/palette.svelte.ts";
	import { hub } from "#lib/realtime/hub.ts";
	import ContainerDialogs from "#lib/container/ContainerDialogs.svelte";
	import { closeConnectRepos, CONNECT_REPOS_PARAM, connectReposReturn, openConnectRepos } from "#lib/repos/connect.ts";
	import ConnectReposDialog from "#lib/repos/ConnectReposDialog.svelte";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { OVERLAY_BELOW } from "#lib/state/layout.svelte.ts";
	import { githubResultText } from "#lib/state/github.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { closeSettings, openSettings, parseSettingsTab, SETTINGS_PARAM } from "#lib/settings/tabs.ts";
	import { provideSession, WorkspaceSession, type WorkspaceDto } from "#lib/state/workspace.svelte.ts";
	import BottomArea from "#lib/workspace/BottomArea.svelte";
	import ChatSidebar from "#lib/workspace/ChatSidebar.svelte";
	import ContainersSidebar from "#lib/workspace/ContainersSidebar.svelte";
	import { accountMenuItems } from "#lib/workspace/account-menu.ts";
	import { WorkspaceNav } from "#lib/workspace/nav.svelte.ts";
	import NewWorkspaceDialog from "#lib/workspace/NewWorkspaceDialog.svelte";
	import { PROVIDER_LABEL } from "#lib/state/buckets.svelte.ts";
	import NotificationsMenu from "#lib/workspace/NotificationsMenu.svelte";
	import FeedbackButton from "#lib/feedback/FeedbackButton.svelte";
	import SettingsDialog from "#lib/workspace/SettingsDialog.svelte";
	import ShareDialog from "#lib/workspace/ShareDialog.svelte";
	import { provideShell } from "#lib/workspace/shell.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import WorkspaceFooter from "#lib/workspace/WorkspaceFooter.svelte";
	import ArchivedWorkspace from "#lib/archived/ArchivedWorkspace.svelte";
	import RecoverDialog from "#lib/workspace/RecoverDialog.svelte";
	import { RecoverFlow } from "#lib/workspace/recover.svelte.ts";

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

	// Small windows: the sidebars lie over the canvas instead of squeezing it.
	const overlay = new MediaQuery(`max-width: ${OVERLAY_BELOW - 1}px`);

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
	const leftOpen = $derived(!settingUp && !!layout?.leftOpen);
	const rightOpen = $derived(!settingUp && !!layout?.rightOpen);
	// A terminal is a shell in the workspace: viewers do not get one.
	const canTerminal = $derived(!!workspace && workspace.role !== "viewer" && workspace.status === "ready");
	const panel = $derived(!layout || !workspace || workspace.status !== "ready" ? null : layout.panel === "terminal" && !canTerminal ? null : layout.panel);
	const sideWidth = (px: number) => (overlay.current ? `min(${px}px, calc(100vw - 56px))` : `${px}px`);

	// A hidden sidebar leaves a button at the top of the content's edge on its side. The views keep that
	// corner of their top row free (`--edge-left` / `--edge-right`), so the button never lies over a control.
	const EDGE = 36;
	/** The canvas has its controls 14px down; the other views start with a toolbar row. */
	const edgeTop = $derived(session?.view === "canvas" ? 17 : 11);
	/** What the agent of the chat that would open is doing, shown on "Show chat". */
	const chatActivity = $derived.by(() => {
		if (!session) return null;
		const open = session.openContainerDto;
		const state = open ? open.agentState : null;
		if (state === "awaiting_input") return "waiting" as const;
		return state === "running" || session.chat?.running ? ("running" as const) : null;
	});

	// The header's switchers: the person's organizations, and this organization's workspaces (kept live while a workspace is open).
	const nav = new WorkspaceNav(
		() => org.org?.id,
		() => orgSlug,
	);
	$effect(() => {
		if (org.org?.id) return nav.workspaces.watch();
	});
	// Runner state only matters while the "New workspace" dialog is open.
	$effect(() => {
		if (nav.newOpen && org.org?.id) return nav.runners.watch();
	});
	const orgAdmin = $derived(isOrgAdmin(org.org?.role));
	/** What the hidden left sidebar holds: how many open projects, and whether an agent among them is at work or waiting for an answer. */
	const projectCount = $derived(session?.containers.length ?? 0);
	const projectActivity = $derived.by(() => {
		const list = session?.containers ?? [];
		if (list.some((container) => container.agentState === "awaiting_input")) return "waiting" as const;
		return list.some((container) => container.agentState === "running") ? ("running" as const) : null;
	});

	// ── Account menu ────────────────────────────────────────────────────
	const accountItems = $derived(accountMenuItems({ orgSlug, orgAdmin }));

	async function signOut() {
		if (await auth.signOut()) await goto("/signin");
	}

	function accountSelect(id: string) {
		nav.toggle("account", false);
		if (id === "settings") return void openSettings("general");
		if (id === "signout") return void signOut();
		const href = accountItems.find((item) => item.id === id)?.href;
		if (href) void goto(href);
	}

	// ── Command palette (⌘K / Ctrl+K) ───────────────────────────────────
	const palette = new Palette({
		session: () => session,
		orgSlug: () => orgSlug,
		orgAdmin: () => orgAdmin,
		canTerminal: () => canTerminal,
		newWorkspace: () => nav.openNew(),
		share: () => (shareOpen = true),
		signOut: () => void signOut(),
	});
	const paletteSections = $derived(palette.sections.map((section) => ({ section: section.section, items: section.items.map((item) => ({ id: item.id, title: item.title, hint: item.hint, shortcut: item.keys ? formatKeys(item.keys) : undefined })) })));
	/** The frame is drawn (not loading, missing or archived): the palette has something to act on. */
	const framed = $derived(!!session && !session.loading && !!workspace && !!layout && workspace.status !== "archived");
	/** A terminal and the code editor keep their own Ctrl+K. */
	const OWN_KEYS = "[data-panel='terminal'], .xterm, .monaco-editor";
	$effect(() => {
		return hotkeys.register([
			{
				keys: KEYS.palette,
				label: "Command palette",
				group: "Workspace",
				whileTyping: true,
				when: (event) => framed && !(event.target instanceof Element && event.target.closest(OWN_KEYS)) && !document.activeElement?.closest(OWN_KEYS),
				run: () => {
					nav.menu = null;
					palette.toggle();
				},
			},
		]);
	});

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
<div class="fixed inset-0 z-30 flex flex-col overflow-hidden bg-bg text-fg" data-page="workspace">
	{#key session}
		{#if !session || session.loading}
			<div class="grid h-full place-items-center"><Spinner size={18} /></div>
		{:else if !workspace || !layout}
			<div class="grid h-full place-items-center p-[24px]">
				<div class="flex max-w-[380px] flex-col items-center gap-[12px] text-center" data-workspace-state="missing">
					<h1 class="m-0 text-[20px] font-semibold">Workspace not available</h1>
					<p class="m-0 text-[13.5px] leading-[1.5] text-fg-3">{session.notFound ? "This workspace does not exist, or you do not have access to it." : (session.error ?? "Something went wrong.")}</p>
					<Button variant="outline" size="sm" href="/{orgSlug}">Back to workspaces</Button>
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
			<AppHeader
				homeHref="/{orgSlug}"
				orgName={org.org?.name ?? orgSlug}
				orgHref="/{orgSlug}"
				workspaceName={workspace.name}
				runnerName={workspace.runner?.name ?? "none"}
				runnerOnline={session.runnerOnline}
				containerTitle={session.openContainerDto?.title}
				onshare={() => (shareOpen = true)}
			>
				{#snippet presence()}<span data-presence><AvatarStack people={session!.everyone} /></span>{/snippet}
				{#snippet actions()}<FeedbackButton where={{ orgId: session?.workspace?.orgId, workspaceId: session?.workspace?.id }} /><NotificationsMenu />{/snippet}
				{#snippet account()}
					<AccountMenu
						name={session!.user.name}
						email={session!.user.email}
						seed={session!.user.id}
						open={nav.menu === "account"}
						ontoggle={(open) => nav.toggle("account", open)}
						items={accountItems}
						onselect={accountSelect}
					/>
				{/snippet}
				{#snippet orgSwitcher()}
					<span class="flex min-w-0 flex-[0_1_auto]" data-nav-switcher="org">
						<NavSwitcher
							label={org.org?.name ?? orgSlug}
							title="Switch organization"
							tone="muted"
							tiles
							class="max-w-[160px] max-[699px]:max-w-[74px]"
							items={nav.orgItems(auth.orgs, org.org)}
							currentId={org.org?.id ?? ""}
							actions={orgAdmin ? [{ id: "settings", label: "Organization settings", href: `/${orgSlug}/settings` }] : []}
							open={nav.menu === "org"}
							ontoggle={(open) => nav.toggle("org", open)}
							onselect={() => {}}
						/>
					</span>
				{/snippet}
				{#snippet workspaceSwitcher()}
					<span class="flex min-w-[48px] flex-[1_1_auto]" data-nav-switcher="workspace">
						<NavSwitcher
							label={workspace.name}
							logo={workspace.logo}
							title="Switch workspace"
							class="max-w-[260px]"
							items={nav.workspaceItems(workspace, projectActivity === "running")}
							currentId={workspace.id}
							actions={nav.workspaceActions(true)}
							loading={!nav.workspaces.loaded}
							empty="No workspaces yet."
							open={nav.menu === "workspace"}
							ontoggle={(open) => nav.toggle("workspace", open)}
							onselect={() => {}}
							onaction={(id) => id === "new" && nav.openNew()}
						/>
					</span>
				{/snippet}
			</AppHeader>

			{#if workspace.status === "ready" && !session.runnerOnline}
				<OfflineBanner runnerName={workspace.runner?.name ?? "none"} lastSynced={relativeTime(workspace.lastSyncedAt) || undefined} storage={workspace.storageConnected && !!workspace.lastSyncedAt} />
			{/if}

			<div class="relative flex min-h-0 flex-1">
				{#if leftOpen}
					<div class={["flex min-h-0 flex-none", overlay.current && "absolute inset-y-0 left-0 z-30 shadow-popover"]}>
						<ContainersSidebar {session} width={sideWidth(layout.leftWidth)} onworkspace={() => goto(`/${orgSlug}/w/${workspace.slug}`)} onhide={() => layout.toggleLeft()} onsettings={() => openSettings("general")} settingsOpen={settingsTab !== null} />
						<ResizeHandle direction="horizontal" side="right" label="Resize sidebar" ondragstart={() => layout.startResize("left")} ondrag={(delta) => layout.resize("left", delta)} ondragend={() => layout.endResize()} />
					</div>
				{/if}

				<div class="relative flex min-w-0 flex-1 flex-col">
					<div class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" style="--edge-left:{leftOpen || settingUp ? 0 : EDGE}px;--edge-right:{rightOpen || settingUp ? 0 : EDGE}px" data-content>
						<!-- Before the view in the document, so the keyboard reaches them first; drawn above its top row. -->
						{#if !settingUp && !leftOpen}
							<div class="absolute left-[10px] z-20" style="top:{edgeTop}px"><SidebarToggle side="left" label="Show sidebar" open={false} floating count={projectCount} countLabel={`${projectCount} open ${projectCount === 1 ? "project" : "projects"}`} activity={projectActivity} onclick={() => layout.toggleLeft()} /></div>
						{/if}
						{#if !settingUp && !rightOpen}
							<div class="absolute right-[10px] z-20" style="top:{edgeTop}px"><SidebarToggle side="right" label="Show chat" open={false} floating activity={chatActivity} onclick={() => layout.setRightOpen(true)} /></div>
						{/if}
						{#if workspace.status === "provisioning"}
							<div class="grid h-full place-items-center p-[24px]">
								<div class="flex max-w-[380px] flex-col items-center gap-[12px] text-center" data-workspace-state="provisioning">
									<Spinner size={18} />
									<p class="m-0 text-[14px] text-fg-2">Setting up the workspace on <span class="font-mono text-[13px]">{workspace.runner?.name ?? "its runner"}</span>…</p>
									<p class="m-0 text-[12.5px] leading-[1.5] text-fg-4">The canvas opens as soon as it is ready.</p>
								</div>
							</div>
						{:else if workspace.status === "error"}
							<div class="grid h-full place-items-center p-[24px]">
								<div class="flex max-w-[420px] flex-col items-center gap-[12px] text-center" data-workspace-state="error">
									<h1 class="m-0 text-[20px] font-semibold">This workspace could not be set up</h1>
									<p class="m-0 break-words text-[13.5px] leading-[1.5] text-fg-3">{workspace.error ?? "The runner reported a failure while creating it."}</p>
									{#if session.isOwner}<Button size="sm" loading={session.retrying} onclick={() => session!.retry()}>Retry</Button>{/if}
								</div>
							</div>
						{:else}
							{@render children()}
						{/if}
					</div>

					{#if panel}
						<BottomArea {session} {panel} />
					{/if}
					<WorkspaceFooter {session} terminal={canTerminal} />
				</div>

				{#if rightOpen}
					<div class={["flex min-h-0 flex-none", overlay.current && "absolute inset-y-0 right-0 z-30 shadow-popover"]}>
						<ResizeHandle direction="horizontal" side="left" label="Resize chat" ondragstart={() => layout.startResize("right")} ondrag={(delta) => layout.resize("right", delta)} ondragend={() => layout.endResize()} />
						<ChatSidebar {session} width={sideWidth(layout.rightWidth)} onhide={() => layout.setRightOpen(false)} />
					</div>
				{/if}
			</div>

			{#if shareOpen}
				<ShareDialog {session} orgName={org.org?.name ?? orgSlug} onclose={() => (shareOpen = false)} />
			{/if}
			{#if settingsTab}
				<SettingsDialog
					{session}
					tab={settingsTab}
					ontab={(tab) => openSettings(tab)}
					onsaved={saved}
					onarchived={archived}
					onshare={async () => {
						await closeSettings();
						shareOpen = true;
					}}
					onclose={() => closeSettings()}
				/>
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
			{#if palette.open}
				<CommandPalette
					query={palette.query}
					sections={paletteSections}
					selected={palette.selected}
					shortcut={formatKeys(KEYS.palette)}
					oninput={(query) => palette.search(query)}
					onmove={(delta) => palette.move(delta)}
					onpick={(index) => palette.pick(index)}
					onclose={() => palette.close()}
					onshortcut={(event) => {
						// The registry leaves key presses alone while a modal is open: the palette's own shortcut closes it here.
						if (!matches(KEYS.palette, event)) return false;
						palette.close();
						return true;
					}}
				/>
			{/if}
			{#if nav.newOpen}
				<NewWorkspaceDialog runners={nav.runners.runners} loaded={nav.runners.loaded} runnersHref="/{orgSlug}/runners" buckets={nav.buckets.choices.map((b) => ({ ...b, provider: PROVIDER_LABEL[b.provider] }))} busy={nav.creating} error={nav.createError} oncreate={createWorkspace} onclose={() => (nav.newOpen = false)} />
			{/if}
		{/if}
	{/key}
</div>
