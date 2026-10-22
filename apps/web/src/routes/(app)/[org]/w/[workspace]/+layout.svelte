<script lang="ts">
	import { onDestroy, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { isOrgAdmin } from "@yard/shared";
	import type { ChatPlace } from "@yard/shared/contract";
	import { Button, Drawer, Sheet, Spinner, type PresencePerson } from "@yard/shared/ui";
	import { api } from "#lib/api.ts";
	import { hub } from "#lib/realtime/hub.ts";
	import ContainerDialogs from "#lib/container/ContainerDialogs.svelte";
	import DocDeleteDialog from "#lib/library/DocDeleteDialog.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import ThemeDecor from "#lib/themes/ThemeDecor.svelte";
	import type { ThemeActions } from "#lib/themes/registry.ts";
	import MonitorHost from "#lib/monitors/MonitorHost.svelte";
	import { closeConnectRepos, CONNECT_REPOS_PARAM, connectReposReturn, openConnectRepos } from "#lib/repos/connect.ts";
	import ConnectReposDialog from "#lib/repos/ConnectReposDialog.svelte";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { formatKeys, hotkeys, KEYS } from "#lib/hotkeys.svelte.ts";
	import { CommandPalette } from "#lib/palette/palette.svelte.ts";
	import PaletteHost from "#lib/palette/PaletteHost.svelte";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { chatCover, chatDocks, NAV_SIDEBAR, navSidebarWidth } from "#lib/state/layout.svelte.ts";
	import { fileDialog } from "#lib/files/file-dialog.svelte.ts";
	import FileDialogHost from "#lib/files/FileDialogHost.svelte";
	import { FilesPanelState } from "#lib/files/files-panel.svelte.ts";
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
	import { NavTree } from "#lib/workspace/nav-tree.svelte.ts";
	import WorkspaceNavHost from "#lib/workspace/WorkspaceNavHost.svelte";
	import { WorkspaceNav } from "#lib/workspace/nav.svelte.ts";
	import NewWorkspaceDialog from "#lib/workspace/NewWorkspaceDialog.svelte";
	import { PROVIDER_LABEL } from "#lib/state/buckets.svelte.ts";
	import { feedback } from "#lib/feedback/feedback.svelte.ts";
	import SettingsDialog from "#lib/workspace/SettingsDialog.svelte";
	import ShareDialog from "#lib/workspace/ShareDialog.svelte";
	import { provideShell } from "#lib/workspace/shell.ts";
	import { presenceWhere, runnerChip, runnerOther } from "#lib/workspace/top-bar.ts";
	import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import WorkspaceFooter from "#lib/workspace/WorkspaceFooter.svelte";
	import WorkDock from "#lib/workspace/WorkDock.svelte";
	import { WorkDraft } from "#lib/workspace/work-draft.svelte.ts";
	import type { WorkRef } from "@yard/shared/ui";
	import ArchivedWorkspace from "#lib/archived/ArchivedWorkspace.svelte";
	import RecoverDialog from "#lib/workspace/RecoverDialog.svelte";
	import { RecoverFlow } from "#lib/workspace/recover.svelte.ts";
	import { placeTabs, projectTabs, viewSwitch } from "#lib/workspace/views.svelte.ts";

	let { children } = $props();

	const org = getOrgState();
	const orgSlug = $derived(page.params.org ?? "");
	const slug = $derived(page.params.workspace ?? "");

	let session = $state.raw<WorkspaceSession | null>(null);

	/** What a theme's decoration may do (Windows 98: My Computer, the Recycle Bin). Both go through the app's own flows. */
	const themeActions: ThemeActions = {
		home: () => void goto(`/${orgSlug}/w/${slug}`),
		deleteDoc: (id) => {
			const library = session?.library?.library;
			const doc = library?.docs.find((d) => d.id === id);
			if (library && doc && !library.readOnly) library.deleting = doc;
		},
	};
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
	/** The doc or canvas that was open last, for everything that goes back to it. */
	const sheetHref = $derived(session?.workspaceHref?.startsWith(viewBase) ? session.workspaceHref : viewBase);
	// The keys 1 to 3: Home, Projects, Monitors; in a project, its own views.
	$effect(() => {
		viewSwitch.tabs = containerSlug ? projectTabs(viewBase, containerSlug) : placeTabs(viewBase);
	});
	// Untracked: registering reads the table of keys it changes.
	$effect(() => untrack(() => viewSwitch.bindKeys()));
	// A terminal is a shell in the workspace: viewers do not get one.
	const canTerminal = $derived(!!workspace && workspace.role !== "viewer" && workspace.status === "ready");
	const panel = $derived(!layout || !workspace || workspace.status !== "ready" ? null : layout.panel === "terminal" && !canTerminal ? null : layout.panel);

	// ── The frame: the sidebar beside the page, the bottom bar under it, the chat beside or over it ──
	// One setting for every page: collapsed beside a project, it is collapsed on a doc and the files too.
	const projectsOpen = $derived(!!layout && layout.sidebarOpen);
	/** What the sidebar's tree has folded, per workspace; the sidebar and the drawer share it. */
	const workspaceId = $derived(workspace?.id ?? null);
	const navTree = $derived(workspaceId ? new NavTree(workspaceId) : null);
	/** A narrow window and a phone have no room for the sidebar or its rail: it is a drawer from ☰ in the top bar. */
	const drawerMode = $derived(viewport.narrow);
	/** What the file dialog knows about a file (where it is, who made it, what refers to it): listed while a file is open in it. */
	const filesPanel = $derived(session && workspaceId ? new FilesPanelState(session) : null);
	$effect(() => {
		const panel = filesPanel;
		if (panel && fileDialog.subject && workspace?.status === "ready") return untrack(() => panel.start());
	});
	// A file open in the dialog belongs to the workspace it was opened in.
	$effect(() => {
		void workspaceId;
		return () => fileDialog.close();
	});
	// Going somewhere (a doc or a project picked in the drawer) closes the drawer.
	$effect(() => {
		void page.url.pathname;
		void page.url.search;
		untrack(() => {
			if (layout?.drawer) layout.drawer = false;
		});
	});
	/** The doc or canvas on screen, to come back to. */
	$effect(() => {
		if (place !== "sheet" || !session) return;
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
		const href = place === "monitors" ? `${viewBase}/monitors` : `${page.url.pathname.replace(/\/$/, "")}${place === "sheet" && page.url.searchParams.get("sheet") ? `?sheet=${encodeURIComponent(page.url.searchParams.get("sheet")!)}` : ""}`;
		untrack(() => rememberPlace(auth.user!.id, workspace.id, viewBase, href));
	});

	// Every pinned block of every document: they are followed as the list of sheets changes, and the chat's context line is fed from them.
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
		// The pins the agent reads from here: those of the documents of docs, and of the canvas on screen.
		const refs = current.pinnedIndex.refsFor(current.sheetId);
		untrack(() => {
			const now = current.pinned;
			if (now.length !== refs.length || now.some((entry, i) => entry.id !== refs[i]!.id || entry.label !== refs[i]!.label || entry.repoId !== refs[i]!.repoId || entry.ids.join() !== refs[i]!.ids.join())) current.pinned = refs;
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
	/** A doc's page has its chats as a column of its own (`DocChats`): no chat button or panel over it. */
	// The sidebar's Feedback row: how many inbox entries are new. Read again on every move between places.
	$effect(() => {
		void place;
		const id = workspaceId;
		const current = session;
		if (!id || !current) return;
		let stale = false;
		api.GET("/v1/workspaces/{ws}/feedback", { params: { path: { ws: id }, query: { archived: "false" } } })
			.then((res) => {
				if (stale || !res.data) return;
				current.feedbackNew = res.data.entries.filter((entry) => entry.status === "new").length;
			})
			.catch(() => {});
		return () => (stale = true);
	});

	const libraryOn = $derived((place === "sheet" || place === "uploads" || place === "prototype") && !!session?.library);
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
	// Where the person is, told to the agent with every message: the page, the item on it and, on a canvas, the tab.
	$effect(() => {
		const current = session;
		if (!current) return;
		const sheet = current.sheet;
		const docId = page.url.searchParams.get("doc");
		const project = place === "project" && containerSlug ? current.containerState?.bySlug(containerSlug) : null;
		const where: ChatPlace =
			place === "project" ? { page: "project", ...(containerSlug ? { id: containerSlug } : {}), ...(project?.title ? { title: project.title } : {}) }
			: place === "prototype" ? { page: "prototype", ...(page.params.block ? { id: page.params.block } : {}) }
			: place === "sheet" && docId ? { page: "doc", id: docId, sheetId: current.sheetId }
			: place === "sheet" && sheet?.kind === "investigation" ? { page: "investigation", id: current.sheetId ?? undefined, sheetId: current.sheetId, ...(sheet.name ? { title: sheet.name } : {}) }
			: place === "sheet" ? { page: "canvas", sheetId: current.sheetId, ...(sheet?.name ? { tab: sheet.name } : {}), ...(sheet?.kind === "canvas" && sheet.name ? { title: sheet.name } : {}) }
			: place === "docs" ? { page: "docs" }
			: place === "prototypes" ? { page: "prototypes" }
			: place === "projects" ? { page: "projects" }
			: place === "monitors" ? { page: "monitors" }
			: place === "files" ? { page: "files" }
			: place === "home" || place === "start" ? { page: "workspace" }
			: { page: "other" };
		current.chatLocation = where;
	});
	/** What the chat's context line says about where the person is. */
	const chatDefaults = $derived.by(() => {
		const chosen = contextDefaults(preferences.value);
		const scope = session?.chatScope;
		return { ...chosen, project: projectChatReads(chosen.project, scope ? session?.containerState?.byId(scope.containerId) : null) };
	});
	const chatPlace = $derived(chatPlaceLabel({ place, project: !!session?.chatProject, focus: session?.chatFocus, defaults: chatDefaults }));
	// Starting work: one draft for the workspace, so what is written stays while the person moves around it.
	const ready = $derived(workspace?.status === "ready");
	$effect(() => {
		const current = session;
		if (!current || !ready) return;
		const draft = untrack(() => new WorkDraft(current));
		current.work = draft;
		return () => {
			draft.dispose();
			if (current.work === draft) current.work = null;
		};
	});
	/** What ⌘J starts from: the canvas or the monitor on screen. A doc is not added by itself: the dock offers it. */
	function seed(): WorkRef[] {
		if (!session) return [];
		if (place === "sheet" && !session.library?.library.docId) {
			const sheet = session.sheet;
			if (sheet?.id && sheet.kind === "canvas") return [{ kind: "canvas", id: sheet.id, label: sheet.name }];
		}
		const monitor = page.url.pathname.slice(viewBase.length).match(/^\/monitors\/(flows|cron)\/([^/]+)/);
		if (monitor) return [{ kind: "monitor", id: decodeURIComponent(monitor[2]!), label: document.title.split(" · ")[0] || "Monitor" }];
		return [];
	}
	$effect(() =>
		hotkeys.register([
			{ keys: "Mod+B", label: "Show or collapse the sidebar", group: "Workspace", run: () => void (layout && viewport.narrow ? (layout.drawer = !layout.drawer) : layout?.toggleSidebar()) },
			{ keys: KEYS.compose, label: "Start work", group: "Workspace", whileTyping: true, when: () => !!session?.work, run: () => session!.work!.open(session!.work!.dock === "closed" ? seed() : []) },
		]),
	);
	const needsYou = $derived((session?.containers ?? []).filter((c) => c.agentState === "awaiting_input").length);
	/** Who is here, for the top bar's faces: the others first, then this person. */
	const here = $derived<PresencePerson[]>(
		session
			? [
					...[...new Map(session.people.map((person) => [person.userId, person])).values()].map((person) => ({ id: person.userId, name: person.name, ...presenceWhere(person.view, viewBase, sheetHref) })),
					{ id: session.user.id, name: session.user.name, you: true },
				]
			: [],
	);
	/** The runner pill in the top bar: always once the workspace is ready, red while it is offline, yellow while it lags (read-only) or is near a limit. */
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
			host: session.health.host,
			rttMs: session.health.runnerRttMs,
		});
		if (!chip) return null;
		// What the organisation's list says about it: hosting, how many workspaces it carries; and the others to move to.
		const row = nav.runners.runners.find((r) => r.id === workspace.runner?.id);
		const facts = [
			...(row ? [{ label: "Hosting", value: row.hosting.enabled ? `On · ${runningApps.count} app${runningApps.count === 1 ? "" : "s"} running` : "Off" }, { label: "Workspaces on it", value: String(row.workspaceCount) }] : []),
			...chip.facts,
		];
		const canMove = workspace.role === "owner" && (chip.kind !== "offline" || workspace.storageConnected);
		return {
			...chip,
			facts,
			tip: "The runner this workspace runs on",
			others: nav.runners.runners.filter((r) => r.id !== workspace.runner?.id).map((r) => runnerOther(r, runnerSettingsUrl(page.url.href, r.id))),
			allHref: `/${orgSlug}/runners`,
			retrying: checkingRunner,
			onretry: chip.kind === "ok" ? undefined : async () => {
				checkingRunner = true;
				try {
					await session?.refresh();
				} finally {
					checkingRunner = false;
				}
			},
			onmove: canMove ? () => void openSettings("runner") : undefined,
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
	// The organisation's runners, read once for the runner pill's card (hosting, the others); kept live while "New workspace" is open.
	$effect(() => {
		if (org.org?.id) untrack(() => void nav.runners.load());
	});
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
				workspaceActions={[
					{ id: "workspace-settings", label: "Workspace settings", short: "Settings", icon: "gear" },
					{ id: "repositories", label: "Repositories", icon: "repo" },
					...(!settingUp && workspace.status === "ready" && !session.quickStart ? [{ id: "quick-start", label: "Show the quick start", icon: "check-circle" as const }] : []),
				]}
				onworkspaceaction={(id) => (id === "quick-start" ? void showQuickStart() : id === "workspace-settings" ? void openSettings("general") : id === "repositories" ? void openSettings("repositories") : undefined)}
				admin={orgAdmin}
				onsearch={() => palette.show()}
				sidebar={drawerMode && !settingUp ? { needsYou, open: layout.drawer, onopen: () => (layout.drawer = true) } : undefined}
				people={here}
				runner={runnerState}
			/>


			<!-- A phone's footer sits over its bottom bars, so the places are the last thing on the screen. -->
			{#snippet footer()}<WorkspaceFooter session={session!} terminal={canTerminal} runners={nav.runners} {orgAdmin} />{/snippet}

			<div class="relative flex min-h-0 flex-1" bind:clientWidth={rowWidth} bind:clientHeight={rowHeight} data-workspace-row>
				<!-- Beside the page on every page, so going from a doc to a project and back changes only what is right of it. -->
				{#if !settingUp && !drawerMode}
					<WorkspaceNavHost {session} open={projectsOpen} variant="beside" base={viewBase} {place} tree={navTree!} monitors={session.monitorsNav} apps={runningApps.count} people={people.count} onpeople={() => (shareOpen = true)} ontoggle={(open) => layout.setSidebar(open)} width={navSidebarWidth(rowWidth, layout.sidebarWidth)} resize={sidebarResize} />
				{/if}

				<div class="relative flex min-w-0 flex-1 flex-col">
					<ThemeDecor skin={appearance.skin} actions={themeActions} />
					<!-- The page and the bottom bar under it; a floating chat panel stands on the bar's bottom edge. -->
					<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" bind:this={frameEl} bind:clientWidth={frameWidth} bind:clientHeight={frameHeight} data-content-frame>
						<div class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" style="--chat-cover:{cover}px" data-content>
							{#if workspace.status === "provisioning"}
								<div class="grid h-full place-items-center p-6">
									<div class="flex max-w-[400px] flex-col items-center gap-3 text-center" data-workspace-state="provisioning">
										<Spinner size={20} />
										<p class="m-0 text-body text-fg">Setting up the workspace on <span class="font-mono text-small">{workspace.runner?.name ?? "its runner"}</span></p>
										<p class="m-0 text-body text-fg-muted">The workspace opens as soon as it is ready.</p>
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
							{#if viewport.phone && !libraryOn}{@render footer()}{/if}
							<!-- A page with its chat as a fixed column has no chat button: the chat is always there. -->
							{#if !(chatDocked && session.chatPin) && !libraryOn}<CanvasDock session={session!} {layout} prompt={place === "pinned" ? "Ask about what is pinned" : place === "project" ? "Ask the project agent" : undefined} />{/if}
							{#if !chatDocked && !libraryOn}
								<ChatWindow {session} {layout} bounds={{ width: frameWidth, height: frameHeight }} frame={frameEl} place={chatPlace} pin={session.chatPin} />
							{/if}
						{/if}
					</div>

					{#if panel}
						<BottomArea {session} {panel} />
					{/if}
				</div>

				{#if chatDocked && !settingUp && !libraryOn}
					<ChatWindow {session} {layout} docked bounds={{ width: rowWidth, height: rowHeight }} place={chatPlace} pin={session.chatPin} />
				{/if}
			</div>
			{#if !viewport.phone}{@render footer()}{/if}

			{#if drawerMode && layout.drawer && !settingUp && navTree}
				<Drawer label="Workspace" data={{ "data-projects-drawer": "" }} onclose={() => (layout.drawer = false)}>
					<WorkspaceNavHost {session} open variant="drawer" base={viewBase} {place} tree={navTree} monitors={session.monitorsNav} apps={runningApps.count} people={people.count} onpeople={() => (shareOpen = true)} ontoggle={(open) => (layout.drawer = open)}>
						{#snippet header()}
							<div class="flex min-w-0 flex-col px-1" data-drawer-context>
								<span class="truncate text-small text-fg-muted">{org.org?.name ?? orgSlug}</span>
								<span class="truncate text-body font-semibold">{workspace.name}</span>
							</div>
						{/snippet}
					</WorkspaceNavHost>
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
			<DocDeleteDialog {session} />
			<MonitorHost {session} />
			{#if connectReposOpen && org.org && session.workspace}
				<ConnectReposDialog
					orgId={org.org.id}
					orgName={org.org.name}
					workspaceId={session.workspace.id}
					canEdit={session.canEdit}
					isAdmin={org.isAdmin}
					next={connectReposReturn()}
					onclose={async () => {
						await closeConnectRepos();
						session?.connectReposClosed();
					}}
				/>
			{/if}
			{#if session.work}<WorkDock draft={session.work} />{/if}
			{#if fileDialog.subject && filesPanel}
				{#key fileDialog.subject}
					<FileDialogHost {session} subject={fileDialog.subject} panel={filesPanel} onclose={() => fileDialog.close()} />
				{/key}
			{/if}
			<PaletteHost {palette} />
			{#if nav.newOpen}
				<NewWorkspaceDialog runners={nav.runners.runners} loaded={nav.runners.loaded} runnersHref="/{orgSlug}/runners" buckets={nav.buckets.choices.map((b) => ({ ...b, provider: PROVIDER_LABEL[b.provider] }))} busy={nav.creating} error={nav.createError} oncreate={createWorkspace} onclose={() => (nav.newOpen = false)} />
			{/if}
		{/if}
	{/key}
</div>
