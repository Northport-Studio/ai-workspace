<script lang="ts">
	import { onDestroy, tick, untrack } from "svelte";
	import { afterNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import { isOrgAdmin } from "@yard/shared";
	import { docFileSlug } from "@yard/shared/canvas";
	import type { ChatPlace } from "@yard/shared/contract";
	import { Button, ConfirmDialog, Dot, Drawer, Icon, Menu, MenuItem, OfflineBanner, PaneGrid, PaneTabs, PresenceStack, RunnersPill, Spinner, Tabs, TabCard, contextMenuAt, type MenuPoint, type PresencePerson, type TabsItem, type WorkRef } from "@yard/shared/ui";
	import { isSplitFrame, PaneLayout, postSplitAt, SPLIT_FRAME, splitMessage } from "#lib/workspace/layout.svelte.ts";
	import { MAX_PANES, paneOfTab, panesOf, type PaneNode } from "#lib/workspace/layout.ts";
	import ChatDock from "#lib/messages/ChatDock.svelte";
	import { chatBoxes } from "#lib/messages/chat-boxes.svelte.ts";
	import { viewBlockHost } from "#lib/editor/view-block-host.svelte.ts";
	import { chatList, type ChatListProject } from "#lib/messages/chat-list.ts";
	import { RUNNERS_PARAM, runnersPanelUrl } from "#lib/runners/settings-param.ts";
	import { runnersPillOf } from "#lib/workspace/top-bar.ts";
	import { api } from "#lib/api.ts";
	import { hub } from "#lib/realtime/hub.ts";
	import ContainerDialogs from "#lib/container/ContainerDialogs.svelte";
	import { DeleteConfirms } from "#lib/library/delete-confirm.svelte.ts";
	import MonitorHost from "#lib/monitors/MonitorHost.svelte";
	import { monitorUi } from "#lib/monitors/ui.svelte.ts";
	import { closeConnectRepos, CONNECT_REPOS_PARAM, connectReposReturn, openConnectRepos } from "#lib/repos/connect.ts";
	import ConnectReposDialog from "#lib/repos/ConnectReposDialog.svelte";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { hotkeys, KEYS } from "#lib/hotkeys.svelte.ts";
	import { CommandPalette } from "#lib/palette/palette.svelte.ts";
	import PaletteHost from "#lib/palette/PaletteHost.svelte";
	import TrayDock from "#lib/everything/TrayDock.svelte";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { BOTTOM_PANEL, CHAT_FLOAT, chatDocks, chatFloatWidth, NAV_SIDEBAR, navSidebarWidth } from "#lib/state/layout.svelte.ts";
	import { fileDialog } from "#lib/files/file-dialog.svelte.ts";
	import FileDialogHost from "#lib/files/FileDialogHost.svelte";
	import { FilesPanelState } from "#lib/files/files-panel.svelte.ts";

	import { githubResultText } from "#lib/state/github.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { closeSettings, openSettings, parseSettingsTab, PROJECT_PARAM, SETTINGS_PARAM } from "#lib/settings/tabs.ts";
	import { setupView } from "#lib/workspace/setup-state.ts";
	import WorkspaceSetupState from "#lib/workspace/WorkspaceSetupState.svelte";
	import { contextDefaults, projectChatReads } from "#lib/format/default-context.ts";
	import { preferences } from "#lib/state/preferences.svelte.ts";
	import { provideSession, WorkspaceSession, type WorkspaceDto } from "#lib/state/workspace.svelte.ts";
	import { WorkDraft } from "#lib/workspace/work-draft.svelte.ts";
	import { chatPlaceLabel } from "#lib/workspace/chat-place.ts";
	import { featureOfPath, homeHref, placeOf } from "#lib/workspace/places.ts";
	import type { FeatureKey } from "@yard/shared/mod";
	import PageSlot from "#lib/views/PageSlot.svelte";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import { shareRequest } from "#lib/workspace/home.svelte.ts";
	import { PeopleCount } from "#lib/workspace/people.svelte.ts";
	import { RunningApps } from "#lib/apps/running.svelte.ts";
	import { getOrgNav, WorkspaceNav } from "#lib/workspace/nav.svelte.ts";
	import { feedback } from "#lib/feedback/feedback.svelte.ts";
	import PageChat from "#lib/workspace/PageChat.svelte";
	import SettingsDialog from "#lib/workspace/SettingsDialog.svelte";
	import { CrewState } from "#lib/crew/crew.svelte.ts";
	import { FieldAccessState } from "#lib/insights/field-access.svelte.ts";
	import { TakeFilesState } from "#lib/container/take-files.svelte.ts";
	import ShareDialog from "#lib/workspace/ShareDialog.svelte";
	import { provideShell } from "#lib/workspace/shell.ts";
	import SidebarHost from "#lib/workspace/SidebarHost.svelte";
	import WorkspaceFooter from "#lib/workspace/WorkspaceFooter.svelte";
	import PhoneTabBar from "#lib/workspace/PhoneTabBar.svelte";
	import TerminalPanel from "#lib/terminal/TerminalPanel.svelte";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { repoChoice } from "#lib/code/repo-choice.ts";
	import { WorkbenchState } from "#lib/code/workbench.svelte.ts";
	import { tray } from "#lib/everything/tray.svelte.ts";
	import DragLayer from "#lib/workspace/DragLayer.svelte";
	import { provideDrag } from "#lib/workspace/drag-context.ts";
	import { DragSystem } from "#lib/workspace/drag.svelte.ts";
	import { SidebarState, provideSidebar } from "#lib/workspace/sidebar.svelte.ts";
	import { tabCard } from "#lib/workspace/tab-card.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { OpenTabs } from "#lib/workspace/tabs.svelte.ts";
	import { followPaneFrame, isPaneFrame } from "#lib/workspace/pane.svelte.ts";
	import { projectStatus } from "#lib/workspace/project-groups.ts";
	import { presenceWhere } from "#lib/workspace/top-bar.ts";
	import ArchivedWorkspace from "#lib/archived/ArchivedWorkspace.svelte";
	import RecoverDialog from "#lib/workspace/RecoverDialog.svelte";
	import { RecoverFlow } from "#lib/workspace/recover.svelte.ts";
	import { placeTabs, projectTabs, viewSwitch } from "#lib/workspace/views.svelte.ts";
	import { conversationLabel, messagesFor } from "#lib/messages/messages.svelte.ts";
	import { conversationDock } from "#lib/messages/dock.svelte.ts";
	import DockedConversation from "#lib/messages/DockedConversation.svelte";
	import { followable, unreadFor } from "#lib/workspace/unread.svelte.ts";
	import { ModLoader } from "#lib/views/mods.svelte.ts";

	let { children } = $props();

	const org = getOrgState();
	const orgSlug = $derived(page.params.org ?? "");
	const slug = $derived(page.params.workspace ?? "");

	let session = $state.raw<WorkspaceSession | null>(null);
	const confirmDelete = $derived(session ? new DeleteConfirms(session) : null);

	let shareOpen = $state(false);
	// The settings dialog is open when the address says so (`?settings=resources`), on the tab it names.
	const settingsTab = $derived(parseSettingsTab(page.url.searchParams.get(SETTINGS_PARAM)));
	/** The Agents and Field access tabs' models: one each time the tab is opened, as the tab is drawn again. */
	const settingsWorkspaceId = $derived(session?.workspace?.id ?? null);
	const settingsCrew = $derived.by(() => {
		const current = session;
		const id = settingsWorkspaceId;
		if (settingsTab !== "agents" || !current || !id) return null;
		return untrack(() => new CrewState({ workspaceId: id, toast: (text, tone) => current.toast(text, tone) }));
	});
	/** "Take files into the workspace…": one model per request, as the dialog is drawn again for each. */
	const takeFilesId = $derived(session?.takeFilesRequest?.id ?? null);
	const takeFiles = $derived.by(() => {
		const current = session;
		if (!current || !takeFilesId) return null;
		return untrack(() => new TakeFilesState(current.workspace!.id, current.takeFilesRequest!.slug));
	});
	const settingsFieldAccess = $derived.by(() => {
		const current = session;
		const id = settingsWorkspaceId;
		if (settingsTab !== "field-access" || !current || !id) return null;
		return untrack(() => new FieldAccessState(id, (text, tone) => current.toast(text, tone)));
	});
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
	// The clock the setup screen reads to say it takes longer than usual: ticks only while there is one.
	let setupNow = $state(Date.now());
	$effect(() => {
		if (!settingUp) return;
		setupNow = Date.now();
		const timer = setInterval(() => (setupNow = Date.now()), 15_000);
		return () => clearInterval(timer);
	});
	const setup = $derived(
		workspace && session
			? setupView({ status: workspace.status, error: workspace.error, updatedAt: workspace.updatedAt, runnerName: workspace.runner?.name ?? null, runnerOnline: session.runnerOnline, isOwner: session.isOwner }, setupNow)
			: null,
	);
	let confirmReset = $state(false);
	// Repositories whose clone runs: a strip says so (with how far it is) until they are ready.
	const repoSources = $derived(workspace && !settingUp ? sourcesOf(workspace.id) : null);
	$effect(() => repoSources?.use());
	const cloning = $derived((repoSources?.repos ?? []).filter((mounted) => repoChoice(mounted).tone === "info" && mounted.state !== "offline"));
	const viewBase = $derived(`/${orgSlug}/w/${slug}`);
	const containerSlug = $derived(page.params.container);
	// The place on screen. The Monitors view and everything under it (a flow's editor, a run, an insight board) is one place.
	const place = $derived(placeOf(page.url.pathname, viewBase));
	// The keys 1 to 3: Home, Projects, Monitors; in a project, its own views.
	$effect(() => {
		viewSwitch.tabs = containerSlug ? projectTabs(viewBase, containerSlug) : placeTabs(viewBase);
	});
	// Untracked: registering reads the table of keys it changes.
	$effect(() => untrack(() => viewSwitch.bindKeys()));
	// A terminal is a shell in the workspace: viewers do not get one.
	const canTerminal = $derived(!!workspace && workspace.role !== "viewer" && workspace.status === "ready");
	const workspaceId = $derived(workspace?.id ?? null);
	/** A narrow window and a phone have no room for the sidebar: it is a drawer from ☰ at the start of the tabs. */
	const drawerMode = $derived(viewport.narrow);
	/** What the file dialog knows about a file (where it is, who made it, what refers to it): listed while a file is open in it. */
	const filesPanel = $derived(session && workspaceId ? new FilesPanelState(session) : null);
	$effect(() => {
		const panel = filesPanel;
		if (panel && fileDialog.subject && workspace?.status === "ready") return untrack(() => panel.start());
	});
	/** The editor of the file open in the file dialog: one per file opened, as the dialog is drawn again for each. */
	const fileBench = $derived.by(() => {
		const subject = fileDialog.subject;
		const current = session;
		if (!subject || !current) return null;
		return untrack(() => new WorkbenchState({ workspaceId: current.workspace!.id, root: subject.root, toast: (text, tone) => current.toast(text, tone), onconflict: (id) => current.openConflict(id) }));
	});
	// The account's settings (pins, what was opened lately) follow the person to this browser.
	$effect(() => {
		void preferences.load();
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
	// Going from a page with its chat to one without takes back a chat that was asked for there.
	$effect(() => {
		void place;
		untrack(() => {
			if (layout?.chatAsked && !session?.chatPin && !pageHasChat) layout.chatAsked = false;
		});
	});

	// Every block of every document: followed as the list of sheets changes, for the context picker and the project page.
	$effect(() => {
		const current = session;
		if (!current || workspace?.status !== "ready") return;
		void current.sheets?.items;
		void current.runnerOnline;
		untrack(() => current.blockIndex.sync());
	});
	// The mods on here fill the view slots (sidebar, project tab, doc block): one loader per workspace, read again for the open project.
	let mods = $state.raw<ModLoader | null>(null);
	$effect(() => {
		const id = workspace?.id;
		if (!id) return;
		const current = session;
		const loader = untrack(() => new ModLoader(id, () => current?.openContainerDto?.id ?? null));
		mods = loader;
		return () => {
			loader.destroy();
			if (mods === loader) mods = null;
		};
	});
	$effect(() => {
		void session?.openContainerDto?.id;
		untrack(() => void mods?.load());
	});
	// A page of one of Yard's features is its mod's page view; with the mod off here it says so instead (plan 17).
	const featuresOff = $derived(mods?.featuresOff ?? new Set<FeatureKey>());
	const pageFeature = $derived(featureOfPath(page.url.pathname, viewBase));
	let frameEl = $state<HTMLElement>();
	/** A wide window has the chat as a column at the right of the page, so it covers nothing. */
	const chatDocked = $derived(chatDocks(viewport.width));
	/** A doc's page has its chats as a column of its own (`ChatPanel`): no chat button or panel over it. */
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

	/** A doc's page and its kin have their chats as a column of their own: no other chat beside them. */
	const libraryOn = $derived((place === "sheet" || place === "prototype") && !!session?.library);
	/**
	 * A sheet keeps its chat beside it; a page that pins one (a project, an investigation, Insights) has that. The
	 * workspace's own canvas has none: the workspace has no chat of its own any more.
	 */
	const pageHasChat = $derived(place === "sheet" && !libraryOn && !!session?.chatCanvasId);
	/** The row the page shares with the sidebar and the docked chat. */
	let rowWidth = $state(0);
	/**
	 * A canvas tab (an investigation's too) has its chat as a box floating at the bottom right, over the canvas, so the
	 * canvas keeps the whole row: the one page whose chat is not a column. A phone keeps its bar and sheet.
	 */
	const chatFloats = $derived(!!session && place === "sheet" && !libraryOn && !viewport.phone && (pageHasChat || !!session.chatPin) && !session.chatPin?.project);
	/** The frame the floating box stands in. */
	let frameWidth = $state(0);
	let frameHeight = $state(0);
	/** What the open box covers at the right of the canvas, which the canvas keeps its own controls clear of. */
	const chatCover = $derived(chatFloats && layout && layout.chat !== "minimised" ? chatFloatWidth(rowWidth, frameWidth, layout.chatSize) + CHAT_FLOAT.gap : 0);
	/** The sidebar's right edge is dragged to resize it; the layout keeps the width asked for and fits it to the window. */
	const sidebarResize = $derived(layout ? { min: NAV_SIDEBAR.min, max: navSidebarWidth(rowWidth, NAV_SIDEBAR.max), onresize: (width: number) => layout.resizeSidebar(width), onend: () => layout.endSidebarResize(), onreset: () => layout.resetSidebarWidth() } : undefined);
	/** "Show the quick start" in the workspace menu: a hidden guide is shown again, and its page opens. */
	async function showQuickStart() {
		if (!session) return;
		if (session.workspace?.quickStart.hiddenAt && session.workspace.role !== "viewer" && !(await session.setQuickStartHidden(false))) return;
		void goto(viewBase);
	}
	// Where the person is, told to the agent with every message: the page, the item on it and, on a canvas, the tab.
	$effect(() => {
		const current = session;
		if (!current) return;
		const sheet = current.sheet;
		const docId = page.params.doc ?? null;
		const project = place === "project" && containerSlug ? current.containerState?.bySlug(containerSlug) : null;
		const where: ChatPlace =
			place === "project" ? { page: "project", ...(containerSlug ? { id: containerSlug } : {}), ...(project?.title ? { title: project.title } : {}) }
			: place === "prototype" ? { page: "prototype", ...(page.params.block ? { id: page.params.block } : {}) }
			: place === "sheet" && docId ? { page: "doc", id: docId, sheetId: current.sheetId }
			: place === "sheet" && sheet?.kind === "investigation" ? { page: "investigation", id: current.sheetId ?? undefined, sheetId: current.sheetId, ...(sheet.name ? { title: sheet.name } : {}) }
			: place === "sheet" ? { page: "canvas", sheetId: current.sheetId, ...(sheet?.name ? { tab: sheet.name } : {}), ...(sheet?.kind === "canvas" && sheet.name ? { title: sheet.name } : {}) }
			: place === "prototypes" ? { page: "prototypes" }
			: place === "projects" ? { page: "projects" }
			: place === "monitors" ? { page: "monitors" }
			: place === "files" ? { page: "files" }
			: place === "home" ? { page: "workspace" }
			: { page: "other" };
		current.chatLocation = where;
		// A canvas's tabs exist before anything derives from them (`setChatScope`): state made inside a derived is not followed by it.
		untrack(() => void current.chatTabs);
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
	/** What ⌘J starts from: the doc, the canvas or the monitor on screen. */
	function seed(): WorkRef[] {
		if (!session) return [];
		const openDoc = session.library?.library.docId;
		if (place === "sheet" && openDoc) {
			const doc = session.library?.library.docs.find((d) => d.id === openDoc);
			return [{ kind: "doc", id: openDoc, label: doc?.title || "Doc" }];
		}
		if (place === "sheet") {
			const sheet = session.sheet;
			if (sheet?.id && sheet.kind === "canvas") return [{ kind: "canvas", id: sheet.id, label: sheet.name }];
		}
		const monitor = page.url.pathname.slice(viewBase.length).match(/^\/monitors\/(flows|cron)\/([^/]+)/);
		if (monitor) return [{ kind: "monitor", id: decodeURIComponent(monitor[2]!), label: document.title.split(" · ")[0] || "Monitor" }];
		return [];
	}
	/** New project: Home's start box, with what is on screen as its context. */
	function newProject(refs: WorkRef[] = []) {
		session?.work?.open(refs);
		layout && (layout.drawer = false);
	}
	$effect(() =>
		hotkeys.register([
			{ keys: ["Mod+\\", "Mod+B"], label: "Show or hide the sidebar", group: "Workspace", run: () => void (layout && viewport.narrow ? (layout.drawer = !layout.drawer) : layout?.toggleSidebar()) },
			{ keys: KEYS.compose, label: "New project", group: "Workspace", whileTyping: true, when: () => !!session?.work, run: () => newProject(session!.work!.dock === "closed" ? seed() : []) },
			{ keys: KEYS.pinTab, label: "Pin or unpin the tab", group: "Workspace", when: () => !!tabs?.active, run: () => tabs?.pin(tabs.active, !tabs.tabs.find((tab) => tab.key === tabs?.active)?.pinned) },
			// A pane's own zoom: the focused pane, not the browser's page.
			{ keys: ["Mod+=", "Mod++"], label: "Zoom the pane in", group: "Panes", when: () => !!panes && !viewport.phone, run: () => panes?.zoom(panes.focused, 1) },
			{ keys: "Mod+-", label: "Zoom the pane out", group: "Panes", when: () => !!panes && !viewport.phone, run: () => panes?.zoom(panes.focused, -1) },
			{ keys: "Mod+0", label: "Pane back to 100 %", group: "Panes", when: () => !!panes && !viewport.phone, run: () => panes?.zoom(panes.focused, 0) },
		]),
	);
	// Anything that starts work anywhere (a row's menu, the palette, a page's button) lands in Home's start box: the draft comes along.
	$effect(() => {
		const draft = session?.work;
		if (!draft || draft.dock !== "open") return;
		// Home takes it from here, once its start box is there.
		if (place !== "home") untrack(() => void goto(homeHref(viewBase)));
	});
	/** Who is here, for the faces beside the tabs: the others first, then this person. */
	const here = $derived<PresencePerson[]>(
		session
			? [
					...[...new Map(session.people.map((person) => [person.userId, person])).values()].map((person) => ({ id: person.userId, name: person.name, ...presenceWhere(person.view, viewBase, session?.workspaceHref ?? viewBase) })),
					{ id: session.user.id, name: session.user.name, you: true },
				]
			: [],
	);
	let presenceOpen = $state(false);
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
	// The organisation layout's own: its New workspace dialog is the one this page opens too.
	const nav =
		getOrgNav() ??
		new WorkspaceNav(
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
		mods: () => mods?.mods ?? [],
		featuresOff: () => featuresOff,
		signOut: async () => {
			if (await auth.signOut()) await goto("/signin");
		},
	});
	$effect(() => {
		if (org.org?.id) return nav.workspaces.watch();
	});
	const orgAdmin = $derived(isOrgAdmin(org.org?.role));

	// ── The sidebar and the tabs ────────────────────────────────────────
	const sidebar = $derived.by(() => {
		const current = session;
		return current && workspaceId ? untrack(() => new SidebarState(current, () => viewBase, () => place, async (href) => go(href))) : null;
	});
	provideSidebar(() => sidebar);
	/** A page opened in a pane: only the page, and what is clicked in it opens in that pane. */
	/** A page in a split pane that is not the focused one (`layout.svelte.ts`): only the page and its chat. */
	const splitFrame = isSplitFrame();
	const embedded = isPaneFrame() || splitFrame;
	$effect(() => (embedded && !splitFrame ? followPaneFrame(() => viewBase) : undefined));
	const tabs = $derived(workspaceId && !embedded ? untrack(() => new OpenTabs(auth.user!.id, workspaceId!)) : null);
	// The person's conversations: a conversation's tab takes its name, and a dot while it has unread messages.
	const conversationList = $derived(workspaceId && auth.user ? messagesFor(workspaceId, auth.user.id) : null);
	$effect(() => conversationList?.start());
	// A conversation docked in the side panel, beside any page but the Inbox (`dock.svelte.ts`).
	$effect(() => {
		if (conversationList && !embedded) conversationDock.bind(conversationList);
	});
	const docked = $derived(conversationDock.id && conversationList ? conversationList.byId(conversationDock.id) : undefined);
	const dockShown = $derived(!!conversationDock.view && !embedded && place !== "inbox");
	$effect(() => {
		const leaving = conversationDock.leaving;
		if (!leaving) return;
		untrack(() => {
			conversationDock.leaving = null;
			closeTab(`conversation:${leaving}`);
		});
	});
	// The floating chat button and the people's and groups' boxes docked beside it (plan 8).
	$effect(() => {
		if (conversationList && !embedded) chatBoxes.bind(conversationList);
	});
	// Views and entities drawn inside docs (plan 9): which workspace they read, and where a click in them goes.
	$effect(() => {
		viewBlockHost.workspaceId = workspaceId;
		viewBlockHost.open = (ref) => {
			const href = typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" ? ref.href : null;
			if (href) void go(href.startsWith("/") && !href.startsWith(viewBase) ? `${viewBase}${href}` : href);
		};
	});
	function undock(): void {
		const id = conversationDock.id;
		if (!id) return;
		conversationDock.close();
		void goto(`${viewBase}/inbox?c=${id}`);
	}
	// What the person follows (docs, tasks, cycles, projects): a tab of one with something new has the same dot, and the
	// tab on screen is read while it is (`unread.svelte.ts`).
	const followed = $derived(workspaceId && auth.user ? unreadFor(workspaceId, auth.user.id) : null);
	$effect(() => followed?.start());
	/** A tab's key as an entity key: project tabs are keyed by slug. */
	const followedKey = (key: string): string | null => {
		if (!key.startsWith("project:")) return followable(key) ? key : null;
		const slug = key.slice("project:".length);
		const found = session?.containers.find((c) => c.slug === slug);
		return found ? `project:${found.id}` : null;
	};
	const tabUnread = (key: string) => {
		if (!key.startsWith("conversation:")) {
			const entity = followedKey(key);
			return entity && followed?.state(entity)?.unread ? true : undefined;
		}
		const found = conversationList?.byId(key.slice("conversation:".length));
		return found && !found.muted && found.unread > 0 ? true : undefined;
	};
	$effect(() => {
		const key = tabs?.active ? followedKey(tabs.active) : null;
		const state = followed;
		if (key && state) return untrack(() => state.open(key));
	});
	$effect(() => {
		if (session) session.openTabs = tabs;
	});
	$effect(() => {
		const side = sidebar;
		if (session) session.resources = side ? () => ({ kinds: side.kinds, folders: side.folders }) : null;
	});
	function go(href: string) {
		if (layout) layout.drawer = false;
		return goto(href).catch(() => {});
	}
	const relative = (url: { pathname: string; search: string }) => `${url.pathname.slice(viewBase.length) || "/"}${url.search}`;
	// The address on screen is its tab's; arriving on a tab puts back where it was left.
	let workEl = $state<HTMLElement>();
	let restoring: (() => void) | null = null;
	let lastTab: string | null | undefined;
	$effect(() => {
		const list = tabs;
		const href = page.url.pathname.startsWith(viewBase) && page.url.pathname.length >= viewBase.length ? relative(page.url) : null;
		if (!list || href === null || workspace?.status !== "ready") return;
		untrack(() => {
			list.visit(href);
			if (list.active === lastTab) return;
			lastTab = list.active;
			restoring?.();
			restoring = null;
			if (workEl && list.active) restoring = list.restore(workEl, list.active);
		});
	});
	$effect(() => {
		if (workEl && tabs) return tabs.follow(workEl, () => viewBase);
	});
	// Split panes: each pane its own tabs; the focused one shows the page on screen, the others theirs in a frame.
	const panes = $derived(
		tabs && workspaceId
			? untrack(() => new PaneLayout(auth.user!.id, workspaceId!, { tabs, base: () => viewBase, go, phone: () => viewport.phone, projectSlug: (id) => session?.containers.find((c) => c.id === id || c.slug === id)?.slug ?? null }))
			: null,
	);
	// What the chat button lists: the projects open (with their pane), people and groups.
	const chats = $derived(
		chatList({
			tabs: tabs?.tabs ?? [],
			panes: panes ? panesOf(panes.tree) : [],
			focused: panes?.focused ?? null,
			conversations: conversationList?.conversations ?? [],
		}),
	);
	function openProjectChat(project: ChatListProject): void {
		if (project.pane && panes) panes.focus(project.pane.id, project.key);
		else void go(`${viewBase}${project.href}`);
	}
	$effect(() => {
		const system = panes;
		const list = tabs;
		if (!system || !list) return;
		void list.tabs;
		void list.active;
		untrack(() => system.follow());
	});
	$effect(() => {
		const system = panes;
		if (!system) return;
		const message = (event: MessageEvent) => {
			const said = splitMessage(event);
			if (!said) return;
			const frame = [...document.querySelectorAll<HTMLIFrameElement>(`iframe[name="${SPLIT_FRAME}"]`)].find((at) => at.contentWindow === event.source);
			const paneId = frame?.closest("[data-pane]")?.getAttribute("data-pane");
			if (paneId) system.frameAt(paneId, said.href);
		};
		window.addEventListener("message", message);
		const leave = () => system.flush();
		window.addEventListener("pagehide", leave);
		return () => {
			window.removeEventListener("message", message);
			window.removeEventListener("pagehide", leave);
			system.flush();
		};
	});
	// In a split pane's frame: where its page went, so its tab follows.
	$effect(() => {
		if (!splitFrame || !page.url.pathname.startsWith(viewBase)) return;
		const href = relative(page.url);
		if (href !== "/") postSplitAt(href);
	});
	/** The pane whose strip has the Menu, Home and +: the first; the one at the top right has who is here and Runners. */
	const firstPane = $derived(panes?.panes[0]?.id ?? null);
	const topRightPane = $derived.by(() => {
		let node: PaneNode | null = panes?.tree ?? null;
		while (node?.kind === "split") node = node.axis === "x" ? node.children[node.children.length - 1]! : node.children[0]!;
		return node?.id ?? null;
	});
	/** A pane's strip: Home in the first; links only in the focused pane, where the router shows them. */
	function paneItems(paneId: string): TabsItem[] {
		const leaf = panes?.panes.find((pane) => pane.id === paneId);
		if (!leaf) return [];
		const focused = paneId === panes?.focused;
		const byKey = new Map((tabs?.tabs ?? []).map((tab) => [tab.key, tab]));
		return [
			...(paneId === firstPane ? [{ value: "home", label: "Home", icon: "home" as const, href: focused ? viewBase : undefined }] : []),
			...leaf.tabs.flatMap((key) => {
				const tab = byKey.get(key);
				return tab ? [{ value: tab.key, label: tab.label, icon: tab.icon, ref: tab.ref, closable: !tab.pinned, pinned: tab.pinned, preview: tab.preview, unread: tabUnread(tab.key), href: focused ? `${viewBase}${tab.href}` : undefined }] : [];
			}),
		];
	}
	/** A press on a pane's strip that is not the focused one's: a press on its tab on screen (or on no tab) focuses it. */
	function pressPane(paneId: string, event: PointerEvent) {
		if (!panes || paneId === panes.focused) return;
		const leaf = panes.panes.find((pane) => pane.id === paneId);
		const tab = (event.target as Element | null)?.closest("[data-tab]")?.getAttribute("data-tab") ?? null;
		if (!tab || tab === (leaf?.active ?? "home")) panes.focus(paneId);
	}
	// A tab says what its thing is called now.
	$effect(() => {
		const list = tabs;
		const current = session;
		if (!list || !current) return;
		const docs = current.sheets?.library.docs;
		const live = current.library?.library.docs;
		const sheets = current.sheets;
		const projects = current.containers;
		const closed = current.containerState?.closed ?? [];

		const prototypes = current.sheets?.library.prototypes;
		const conversations = conversationList?.conversations;
		const sources = workspaceId ? sourcesOf(workspaceId) : null;
		void sources?.repos.length;
		const seen = list.tabs.map((tab) => tab.key).join();
		void seen;
		untrack(() => {
			for (const tab of list.tabs) {
				const [kind, ...rest] = tab.key.split(":");
				const id = rest.join(":");
				if (kind === "project") {
					const found = projects.find((c) => c.slug === id) ?? closed.find((c) => c.slug === id);
					if (found) list.rename(tab.key, found.title || found.slug, { kind: "project", id: found.id, label: found.title || found.slug });
				} else if (kind === "doc") {
					const title = live?.find((d) => d.id === id)?.title ?? docs?.find((d) => d.id === id)?.title;
					if (title) list.rename(tab.key, title, { kind: "doc", id, label: title });
				} else if (kind === "canvas") {
					const found = id === "main" ? null : sheets?.byId(id);
					const title = id === "main" ? "Canvas" : found?.name;
					if (title) list.rename(tab.key, title, { kind: "canvas", id, label: title });
				} else if (kind === "prototype") {
					const title = prototypes?.find((p) => p.id === id)?.title;
					if (title) list.rename(tab.key, title, { kind: "prototype", id, label: title });
				} else if (kind === "conversation") {
					const found = conversations?.find((c) => c.id === id);
					if (found) list.rename(tab.key, conversationLabel(found), { kind: "conversation", id, label: conversationLabel(found) });
				} else if (kind === "repo-file") {
					const [slug, ...parts] = id.split(":");
					const path = parts.join(":");
					const repo = sources?.repos.find((entry) => entry.repo.slug === slug)?.repo;
					if (repo) list.rename(tab.key, path.split("/").pop() ?? path, { kind: "file", id: `${repo.id}:${path}`, label: path.split("/").pop() ?? path, repo: { repoId: repo.id, path } });
				}
			}
		});
	});
	const drag = $derived.by(() => {
		const current = session;
		return current && workspaceId ? untrack(() => new DragSystem(current, () => sidebar, () => viewBase, async (href) => go(href))) : null;
	});
	$effect(() => drag?.use());
	$effect(() => {
		const system = panes;
		if (drag) drag.panes = system ? (ask) => system.drop(ask) : null;
	});
	// The pages under this layout are made once per layout: what they read of the drag follows it.
	provideDrag({ offer: (offer) => drag?.offer(offer), closeSelection: () => drag?.closeSelection() });
	const tabItems = $derived<TabsItem[]>([
		// Home is always the first tab: its icon, never closed.
		{ value: "home", label: "Home", icon: "home" as const, href: viewBase },
		...(tabs?.tabs ?? []).map((tab) => ({ value: tab.key, label: tab.label, icon: tab.icon, ref: tab.ref, closable: !tab.pinned, pinned: tab.pinned, preview: tab.preview, unread: tabUnread(tab.key), href: `${viewBase}${tab.href}` })),
	]);
	/** A tab's menu (a right-click): Pin or Unpin, Close, Close others. */
	let tabMenu = $state.raw<{ key: string; anchor: HTMLElement; point?: MenuPoint } | null>(null);
	function openTabMenu(key: string, event: MouseEvent) {
		if (key === "home") return;
		const at = contextMenuAt(event);
		if (!at) return;
		tabMenu = { key, anchor: event.currentTarget as HTMLElement, point: at.point };
	}
	function closeOtherTabs(key: string) {
		const home = panes?.shown ? paneOfTab(panes.tree, key) : null;
		if (home) return panes!.closeOthers(home.id, key);
		const next = tabs?.closeOthers(key);
		if (next?.go) void goto(next.href ? `${viewBase}${next.href}` : viewBase);
	}
	/** The card of the tab the pointer rests on: the whole name, and what is useful for its kind. */
	function cardOf(key: string) {
		const tab = tabs?.tabs.find((other) => other.key === key);
		if (!tab) return null;
		const current = session;
		return tabCard(tab, {
			project: (slug) => {
				const found = current?.containerState?.bySlug(slug);
				if (!found) return null;
				const { label, tone } = projectStatus(found);
				return { status: { label, tone }, repos: found.repos.filter((repo) => !repo.worktreeRemoved).map((repo) => ({ name: repo.fullName, branch: repo.branch })) };
			},
			doc: (id) => {
				const found = current?.sheets?.library.docs.find((doc) => doc.id === id);
				return found ? { path: `${found.sheetId ? `sheets/${found.sheetId}/` : ""}docs/${docFileSlug(found.title)}.md`, created: found.createdAt ? relativeTime(found.createdAt) : undefined } : null;
			},
			feedbackNew: () => current?.feedbackNew,
		});
	}
	const tabValue = $derived(place === "home" ? "home" : (tabs?.active ?? ""));
	function closeTab(key: string) {
		if (panes?.shown) {
			panes.closeTab(key);
			return;
		}
		const next = tabs?.close(key);
		if (next?.go) void goto(next.href ? `${viewBase}${next.href}` : viewBase);
	}

	const offline = $derived(!!workspace && workspace.status === "ready" && !session?.runnerOnline);

	function saved(ws: WorkspaceDto) {
		// The same page under the new address; it has no `?settings=`, so going there closes the dialog too.
		if (ws.slug !== slug) void goto(`/${orgSlug}/w/${ws.slug}${page.url.pathname.slice(viewBase.length)}`, { replaceState: true });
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
			<ArchivedWorkspace {session} phone={viewport.phone} narrow={viewport.narrow} backHref="/{orgSlug}" canRecover={workspace.role === "owner"} recovering={recover.busyId === workspace.id} onrecover={() => recover.start(workspace)} />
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
			{#snippet tabCardOf(item: TabsItem)}
				{@const view = cardOf(item.value)}
				{#if view}<TabCard {...view} />{/if}
			{/snippet}
			{#snippet sidebarHost(variant: "beside" | "drawer")}
				<SidebarHost
					session={session!}
					sidebar={sidebar!}
					{nav}
					{orgSlug}
					org={org.org ? { id: org.org.id, name: org.org.name, role: org.org.role } : null}
					admin={orgAdmin}
					base={viewBase}
					{place}
					{featuresOff}
					registry={viewRegistry}
					{variant}
					width={variant === "beside" ? navSidebarWidth(rowWidth, layout!.sidebarWidth) : undefined}
					resize={variant === "beside" ? sidebarResize : undefined}
					appsRunning={runningApps.count}
					peopleCount={people.count ?? 0}
					onnew={() => newProject()}
					onsearch={() => palette.show()}
					onpeople={() => (shareOpen = true)}
					onfeedback={() => feedback.show({ orgId: session?.workspace?.orgId, workspaceId: session?.workspace?.id })}
					onquickstart={showQuickStart}
					onclose={variant === "drawer" ? () => (layout!.drawer = false) : undefined}
					onnavigate={(href) => void go(href)}
					dragging={!!drag?.dragging && session?.canEdit}
				/>
			{/snippet}

			<div class="relative flex min-h-0 flex-1" bind:clientWidth={rowWidth} data-workspace-row>
				{#if !embedded && !settingUp && !drawerMode && layout.sidebarOpen && sidebar}{@render sidebarHost("beside")}{/if}

				<div class="relative flex min-w-0 flex-1 flex-col" data-work-area>
					{#snippet sidebarButton()}
							{#if drawerMode || !layout!.sidebarOpen}
								<button type="button" class={["relative flex flex-none items-center justify-center gap-2 border-none border-r border-line bg-transparent text-small font-medium text-fg hover:bg-surface-hover", viewport.phone ? "w-11" : "px-3"]} aria-label="{viewport.phone ? 'Open the sidebar' : 'Menu'}{sidebar?.needsYou ? `, ${sidebar.needsYou} need you` : ''}" data-tip="Open the sidebar" aria-haspopup={drawerMode ? "dialog" : undefined} aria-expanded={drawerMode ? layout!.drawer : false} data-sidebar-open onclick={() => (drawerMode ? (layout!.drawer = true) : layout!.setSidebar(true))}>
									<Icon name="menu" size={viewport.phone ? 20 : 16} />{#if !viewport.phone}Menu{/if}
									{#if sidebar?.needsYou}<Dot tone="warn" class="absolute right-1.5 top-1.5" />{/if}
								</button>
							{/if}
					{/snippet}
					{#snippet tabMenuHost()}
							{#if tabMenu}
								{@const open = tabs?.tabs.find((tab) => tab.key === tabMenu?.key)}
								{@const inPane = open && panes ? paneOfTab(panes.tree, open.key) : null}
								{@const canSplit = !!inPane && inPane.tabs.length > 1 && !viewport.phone && (panes?.panes.length ?? 0) < MAX_PANES}
								{#if open}
									<Menu anchor={tabMenu.anchor} point={tabMenu.point} placement="bottom-start" width={220} label={`Tab ${open.label}`} data={{ "data-tab-menu": open.key }} onclose={() => (tabMenu = null)}>
										<MenuItem onselect={() => tabs?.pin(open.key, !open.pinned)}>{#snippet leading()}<Icon name="pin" size={16} class="flex-none text-fg-muted" />{/snippet}{open.pinned ? "Unpin tab" : "Pin tab"}</MenuItem>
										{#if !open.pinned}<MenuItem onselect={() => closeTab(open.key)}>{#snippet leading()}<Icon name="close" size={16} class="flex-none text-fg-muted" />{/snippet}Close</MenuItem>{/if}
										<MenuItem onselect={() => closeOtherTabs(open.key)}>Close others</MenuItem>
										{#if canSplit && inPane}
											<MenuItem icon="columns" onselect={() => panes?.splitWith(inPane.id, "right", { key: open.key })}>Split right</MenuItem>
											<MenuItem icon="rows" onselect={() => panes?.splitWith(inPane.id, "bottom", { key: open.key })}>Split down</MenuItem>
										{/if}
									</Menu>
								{/if}
							{/if}
					{/snippet}
					{#snippet stripEnd()}
							{#if here.length > 1 && !viewport.phone}
								<span class="flex flex-none items-center px-2" data-presence><PresenceStack people={here} oninvite={() => (shareOpen = true)} open={presenceOpen} ontoggle={(open) => (presenceOpen = open)} /></span>
							{/if}
							<!-- The Runners pill: in the same place as on the organisation's pages, the top right. -->
							<span class="flex flex-none items-center px-2" data-tabs-runners><RunnersPill {...runnersPillOf(nav.runners.runners, runnersPanelUrl(page.url.href, true), page.url.searchParams.has(RUNNERS_PARAM))} compact /></span>
					{/snippet}
					{#snippet banners()}
					{#if cloning.length && !offline}
						<button type="button" class="flex min-h-9 w-full cursor-pointer items-center gap-2 border-0 border-b border-line bg-surface px-4 py-1 text-left text-small text-fg-muted hover:bg-surface-hover" data-cloning-strip onclick={() => void openSettings("repositories")}>
							<Spinner size={12} />
							<span class="min-w-0 truncate">
								{#each cloning as mounted, i (mounted.repo.id)}{i ? " · " : ""}<span class="font-mono text-fg">{mounted.repo.fullName}</span> {repoChoice(mounted).note}{/each}
							</span>
							<span class="ml-auto flex-none">Projects can use {cloning.length === 1 ? "it" : "them"} once cloned</span>
						</button>
					{/if}
					{#if offline}
						<div data-offline-banner><OfflineBanner runnerName={workspace!.runner?.name ?? "of this workspace"} storage={workspace!.storageConnected} /></div>
					{/if}
					{/snippet}
					{#snippet work(paneId: string)}
					{@const zoom = panes && !embedded ? panes.zoomOf(paneId) : 100}
					<div class="flex min-h-0 min-w-0 flex-1 flex-row" data-work-row>
					<div class={["relative flex min-h-0 min-w-0 flex-1", chatDocked && !chatFloats ? "flex-row" : "flex-col"]} style={chatCover ? `--chat-cover:${chatCover}px` : undefined} bind:this={workEl} bind:clientWidth={frameWidth} bind:clientHeight={frameHeight} data-content-frame data-pane-body data-pane={paneId}>
						<div class={["relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden [container:pane/size]", session!.chatPin?.fill && !embedded ? "hidden" : "flex"]} style={zoom !== 100 ? `zoom:${zoom / 100}` : undefined} data-content data-pane-zoomed={zoom !== 100 ? zoom : undefined}>
							{#if setup}
								<WorkspaceSetupState view={setup} retrying={session!.retrying} resetting={session!.resetting} onretry={() => session!.retry()} onreset={() => (confirmReset = true)} onsettings={() => void openSettings("general")} />
							{:else}
								<PageSlot feature={pageFeature} off={!!pageFeature && featuresOff.has(pageFeature)} loaded={!!mods?.loaded} base={viewBase} views={viewRegistry.forSlot("pane.tab")}>
									{#key panes?.reloads[paneId] ?? 0}{@render children()}{/key}
								</PageSlot>
							{/if}
						</div>
						<!-- A split pane's frame keeps its page's chat: a project opened in a pane has its chat there. -->
						{#if (!embedded || splitFrame) && !settingUp && !libraryOn && (pageHasChat || session!.chatPin || layout!.chatAsked)}
							<PageChat session={session!} layout={layout!} {rowWidth} {frameWidth} {frameHeight} floating={chatFloats} docked={chatDocked} has={pageHasChat || !!session!.chatPin} place={chatPlace} pin={session!.chatPin} prompt={place === "project" ? "Ask the project agent" : "Ask, or tell the agent what to do"} />
						{/if}
					</div>
					{#if dockShown}
						<DockedConversation dock={conversationDock} label={docked ? conversationLabel(docked) : "Conversation"} phone={viewport.phone} onopentab={undock} />
					{/if}
					</div>
					{/snippet}

					{#if !settingUp && !embedded && panes?.shown}
						{@const system = panes}
						{@render banners()}
						<PaneGrid tree={system.tree} dragging={!!drag?.dragging} onresize={(split, index, share) => system.resize(split, index, share)} onresizeend={() => system.flush()}>
							{#snippet pane(id)}
								{@const leaf = system.panes.find((at) => at.id === id)}
								{@const focused = id === system.focused}
								<PaneTabs pane={id} {focused} canSplit={system.canSplit(id)} canClose zoom={system.zoomOf(id)} onsplit={(side) => system.splitActive(id, side)} onmove={() => system.splitActive(id, "right")} onzoom={(direction) => system.zoom(id, direction)} onreload={() => system.reload(id)} onwindow={() => system.openWindow(id)} oncloseothers={leaf?.active ? () => system.closeOthers(id, leaf.active!) : undefined} onclosepane={() => system.close(id)} onreset={() => system.reset()} onfocus={(event) => pressPane(id, event)}>
									{#if id === firstPane}{@render sidebarButton()}{/if}
									<Tabs items={paneItems(id)} value={focused ? tabValue : (leaf?.active ?? "home")} variant="strip" label="Tabs of this pane" class="min-w-0 flex-1 border-b-0" onchange={focused ? undefined : (key) => (key === "home" ? system.focus(id, null) : system.show(id, key))} onclose={closeTab} onmove={(from, to) => system.moveTo(from, id, to)} onpin={(key, on) => tabs?.pin(key, on)} onmenu={openTabMenu} card={tabCardOf} onadd={id === firstPane && session?.canEdit ? () => newProject() : undefined} data-pane-tabs={id} />
									{#snippet end()}{#if id === topRightPane}{@render stripEnd()}{/if}{/snippet}
								</PaneTabs>
								{#if focused}
									{@render work(id)}
								{:else}
									{@const label = tabs?.tabs.find((tab) => tab.key === leaf?.active)?.label ?? "Home"}
									{@const zoom = system.zoomOf(id)}
									<div class="relative flex min-h-0 min-w-0 flex-1 bg-bg" data-pane-body>
										{#key system.reloads[id] ?? 0}
											<iframe name={SPLIT_FRAME} title={label} src={leaf ? system.srcOf(leaf) : viewBase} class={["size-full border-0", (drag?.dragging || system.resizing) && "pointer-events-none"]} style={zoom !== 100 ? `zoom:${zoom / 100}` : undefined} data-split-frame={id}></iframe>
										{/key}
									</div>
								{/if}
							{/snippet}
						</PaneGrid>
					{:else}
						{#if !settingUp && !embedded}
							<!-- The tabs: Menu (the sidebar as a drawer, on a narrow window or a phone, or hidden by ⌘B), Home, the open pages, +. -->
							{@const one = panes?.focused ?? "p1"}
							{#if panes && !viewport.phone}
								{@const system = panes}
								<!-- One pane: its strip has the pane's zoom and ⋯ too (Split right / down make the second pane). -->
								<PaneTabs pane={one} canSplit={(tabs?.tabs.length ?? 0) > 1 && !!tabs?.active} zoom={system.zoomOf(one)} onsplit={(side) => tabs?.active && system.splitWith(one, side, { key: tabs.active })} onmove={() => tabs?.active && system.splitWith(one, "right", { key: tabs.active })} onzoom={(direction) => system.zoom(one, direction)} onreload={() => system.reload(one)} onwindow={() => window.open(page.url.href, "_blank", "noopener,popup,width=1100,height=800")} oncloseothers={tabs?.active ? () => closeOtherTabs(tabs!.active!) : undefined}>
									{@render sidebarButton()}
									<Tabs items={tabItems} value={tabValue} variant="strip" label="Open tabs" class="min-w-0 flex-1 border-b-0" onclose={closeTab} onmove={(from, to) => tabs?.move(from, to)} onpin={(key, on) => tabs?.pin(key, on)} onmenu={openTabMenu} card={tabCardOf} onadd={session.canEdit ? () => newProject() : undefined} />
									{#snippet end()}{@render stripEnd()}{/snippet}
								</PaneTabs>
							{:else}
								<div class="flex flex-none items-stretch border-b border-line bg-bg-subtle" data-tab-strip>
									{@render sidebarButton()}
									<Tabs items={tabItems} value={tabValue} variant="strip" label="Open tabs" class="min-w-0 flex-1 border-b-0" onclose={closeTab} onmove={(from, to) => tabs?.move(from, to)} onpin={(key, on) => tabs?.pin(key, on)} onmenu={openTabMenu} card={tabCardOf} onadd={session.canEdit ? () => newProject() : undefined} />
									{@render stripEnd()}
								</div>
							{/if}
						{/if}
						{@render banners()}
						{@render work(panes?.focused ?? "p1")}
					{/if}
					{@render tabMenuHost()}
					{#if !settingUp && !embedded}
						{#if layout.panel && (layout.panel === "git" || canTerminal)}
							<TerminalPanel {session} panel={layout.panel} project={session.openContainerDto?.slug ?? null} phone={viewport.phone} asked={layout.panelAsked} height={layout.panelHeight} minHeight={BOTTOM_PANEL.min} onclose={() => layout.closePanel()} onresize={(height) => layout.resizePanel(height)} onresizeend={() => layout.endPanelResize()} onresizereset={() => layout.resetPanelHeight()} />
						{/if}
						<WorkspaceFooter {session} {nav} {orgSlug} admin={orgAdmin} base={viewBase} {place} {canTerminal} appsRunning={runningApps.count} chats={{ unread: chats.unread, open: chatBoxes.listOpen, toggle: () => (chatBoxes.listOpen = !chatBoxes.listOpen) }} onfeedback={() => feedback.show({ orgId: session?.workspace?.orgId, workspaceId: session?.workspace?.id })} />
						{#if viewport.phone}
							<PhoneTabBar base={viewBase} {place} chats={page.url.searchParams.get("filter") === "messages" || page.url.searchParams.has("c")} unread={conversationList?.unread ?? 0} onsearch={() => palette.show()} />
						{/if}
					{/if}
				</div>
			</div>

			{#if drawerMode && layout.drawer && !settingUp && sidebar}
				<Drawer label="Workspace" data={{ "data-projects-drawer": "" }} onclose={() => (layout.drawer = false)}>
					{@render sidebarHost("drawer")}
				</Drawer>
			{/if}
			{#if drag}<DragLayer {drag} />{/if}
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
						crew={settingsCrew}
						fieldAccess={settingsFieldAccess}
					/>
					{#snippet failed()}{/snippet}
				</svelte:boundary>
			{/if}
			<ContainerDialogs {session} {takeFiles} />
			{#if confirmReset}
				<ConfirmDialog
					title="Reset workspace files?"
					body={`${workspace?.runner?.name ?? "The computer"} moves what is left of this workspace's files to its trash (kept for a day) and starts them again empty. Its repositories, projects, canvas and settings are kept: repositories are cloned again and projects set up again.`}
					confirmLabel="Reset files"
					tone="danger"
					busy={session?.resetting ?? false}
					onconfirm={async () => {
						if (await session!.resetFiles()) confirmReset = false;
					}}
					oncancel={() => (confirmReset = false)}
				/>
			{/if}
			{#if confirmDelete?.current}
				{@const ask = confirmDelete.current}
				<ConfirmDialog title={ask.title} body={ask.body} confirmLabel={ask.confirmLabel} tone="danger" busy={ask.busy} onconfirm={ask.confirm} oncancel={ask.cancel} />
			{/if}
			<MonitorHost {session} {monitorUi} />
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
			{#if fileDialog.subject && filesPanel && fileBench}
				{#key fileDialog.subject}
					<FileDialogHost {session} subject={fileDialog.subject} bench={fileBench} panel={filesPanel} onclose={() => fileDialog.close()} />
				{/key}
			{/if}
			<PaletteHost {palette} register={(rows) => hotkeys.register(rows)} />
			<TrayDock {session} {tray} />
			<!-- A phone has Chats in its bottom bar instead: a conversation opens full screen in Inbox. -->
			{#if !embedded && !settingUp && conversationList && !viewport.phone}
				<ChatDock boxes={chatBoxes} list={chats} phone={viewport.phone} onproject={openProjectChat} onopentab={(id) => (chatBoxes.close(id), void go(`${viewBase}/inbox?c=${id}`))} />
			{/if}
		{/if}
	{/key}
</div>
