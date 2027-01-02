<script lang="ts">
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { isOrgAdmin } from "@yard/shared";
	import { Banner, Button, Logo, Sheet, Spinner } from "@yard/shared/ui";
	import { writeText } from "@yard/shared/ui/dnd/clipboard.ts";
	import { globalPalette } from "#lib/commands/palette.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { LAST_ORG_KEY } from "#lib/format/nav.ts";
	import { OrgState, setOrgState } from "#lib/state/orgs.svelte.ts";
	import { feedback } from "#lib/feedback/feedback.svelte.ts";
	import { WorkspacesState } from "#lib/state/workspaces.svelte.ts";
	import { RunnersState } from "#lib/state/runners.svelte.ts";
	import { settingsSource } from "#lib/commands/settings-source.svelte.ts";
	import { ShellFrame } from "#lib/shell/frame.svelte.ts";
	import { setProjectMods } from "#lib/shell/project-mods.ts";
	import Shell from "#lib/shell/Shell.svelte";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import InspectLayer from "#lib/inspect/InspectLayer.svelte";
	import { inspect } from "#lib/inspect/inspect.svelte.ts";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import { setHoverViews } from "#lib/shell/chip/hover-views.ts";
	import { ModLoader } from "#lib/views/mods.svelte.ts";
	import { OFF_BY_DEFAULT } from "@yard/shared/mod";
	import { featureSwitches, loadFeatures, offOf } from "#lib/features/switches.svelte.ts";
	import ViewSlot from "#lib/views/ViewSlot.svelte";
	import { chromeEntries, viewOfTab } from "#lib/shell/mod-slots.svelte.ts";
	import { countBadges, navRows } from "#lib/workspace/mod-nav.ts";
	import { AutomationButtons } from "#lib/commands/automation-buttons.svelte.ts";
	import { itemActionCommands } from "#lib/commands/item-actions.ts";
	import { provideShellCommands } from "#lib/commands/shell-commands.ts";
	import DragLayer from "#lib/shell/DragLayer.svelte";
	import LinkMenu from "#lib/shell/LinkMenu.svelte";
	import { dragLink } from "#lib/links/drag-link-app.svelte.ts";
	import BottomHost from "#lib/shell/bottom/BottomHost.svelte";
	import { BottomView, output, problems } from "#lib/shell/bottom/bottom.svelte.ts";
	import { PaneState } from "#lib/shell/panes/panes.svelte.ts";
	import { setNameTab, setOpenPage } from "#lib/shell/panes/open-page.ts";
	import ShellPanes from "#lib/shell/panes/ShellPanes.svelte";
	import { CONVERSATION_ADDRESS, ConversationTitles, tabLookup } from "#lib/shell/panes/tab-titles.svelte.ts";
	import { objects } from "#lib/shell/chip/resolve.svelte.ts";
	import { RailHover } from "#lib/shell/rail-hover.svelte.ts";
	import ItemsNavCard from "#lib/items/cross/ItemsNavCard.svelte";
	import { ItemsNavCardState } from "#lib/items/cross/nav-card.svelte.ts";
	import { httpNavCard } from "#lib/items/cross/cross-api.ts";
	import FeedbackNavCard from "#lib/feedback/FeedbackNavCard.svelte";
	import { FeedbackNavCardState } from "#lib/feedback/nav-card.svelte.ts";
	import { itemHref } from "#lib/items/format.ts";
	import { hueOf, setShellState, ShellState } from "#lib/shell/shell.svelte.ts";
	import { ALL } from "#lib/shell/places.ts";
	import { preferences } from "#lib/state/preferences.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { hub } from "#lib/realtime/hub.ts";
	import { PresenceState } from "#lib/realtime/presence.svelte.ts";
	import { notifications } from "#lib/state/notifications.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import TopBar from "#lib/shell/TopBar.svelte";
	import StatusBar from "#lib/shell/StatusBar.svelte";
	import MenuBar from "#lib/shell/panel/MenuBar.svelte";
	import RightPanel from "#lib/shell/panel/RightPanel.svelte";
	import { AskSession } from "#lib/ask/ask-panel.svelte.ts";
	import { AgentDmSystem } from "#lib/chat-web/agent-dm.svelte.ts";
	import { composerModel } from "#lib/composer/sources.svelte.ts";
	import { PanelComments } from "#lib/shell/panel/comments.svelte.ts";

	import { PanelState, setPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { ChromeSlots, setChromeSlots } from "#lib/shell/panel/slots.svelte.ts";
	import { askAgent } from "#lib/state/agent-defaults.ts";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { StatusState } from "#lib/shell/panel/status.svelte.ts";
	import ShellToasts from "#lib/shell/notify/ShellToasts.svelte";
	import { InboxBell } from "#lib/shell/notify/inbox-bell.svelte.ts";
	import ShareMenu from "#lib/share/ShareMenu.svelte";
	import { ShareHost, setShareHost } from "#lib/share/share.svelte.ts";

	let { children } = $props();

	const org = setOrgState(new OrgState());
	// A chip's hover preview draws the mods' `entity.hover` views from the same registry.
	setHoverViews(viewRegistry);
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

	// An old address (O15): the API answers a renamed org's previous slug with the org; move to its current one.
	$effect(() => {
		const current = org.org?.slug;
		if (!current || org.loading || current === slug) return;
		untrack(() => void goto(`/${current}${page.url.pathname.slice(slug.length + 1)}${page.url.search}${page.url.hash}`, { replaceState: true }));
	});

	const admin = $derived(isOrgAdmin(org.org?.role));
	/** Where a computer is added or looked at: Settings → Machines. */
	const machinesHref = $derived(`/${slug}/settings/machines`);

	// The org's workspaces (⌘K opens one) and computers (the status bar's count and run location).
	const nav = { workspaces: new WorkspacesState(() => org.org?.id), runners: new RunnersState(() => org.org?.id) };
	$effect(() => {
		if (!org.org?.id) return;
		return nav.workspaces.watch();
	});
	$effect(() => {
		if (!org.org?.id) return;
		untrack(() => void nav.runners.load());
	});
	// The status bar counts the computers online on every page, so their status is followed, not read once.
	$effect(() => {
		if (org.org?.id) return nav.runners.watch();
	});

	// The shell (plan F36–F38): every page of the org is drawn in it. The old dialogs' addresses (`?runners`,
	// `?org-settings=`, `?account=`, …) go to the settings pages (the redirect table, `+layout.ts`).
	const shell = setShellState(
		new ShellState({
			frame: new ShellFrame({ prefs: preferences, storage: typeof localStorage === "undefined" ? null : localStorage, width: () => viewport.width }),
			org: () => (org.org ? { id: org.org.id, slug: org.org.slug, name: org.org.name, role: org.org.role } : null),
			userId: () => auth.user?.id ?? null,
			me: () => (auth.user ? { name: auth.user.name || auth.user.email, seed: auth.user.id } : null),
			orgs: () => auth.orgs.map((o) => ({ slug: o.slug, name: o.name })),
			pathname: () => page.url.pathname,
			search: () => page.url.search,
			goto: (href) => void goto(href),
		}),
	);
	// Mod+L "Link to…" (F49): the page's object, linked to what is picked.
	$effect(() => {
		return dragLink.provide(commands);
	});
	// ⌘\ the sidebar, C and ⌘N new in this app, ⌘1–⌘9 the rail's apps.
	$effect(() => {
		const at = slug;
		return untrack(() =>
			provideShellCommands(commands, {
				org: at,
				app: () => shell.app,
				scope: () => shell.linkScope,
				rail: () => shell.rail,
				hrefOf: (app) => shell.hrefOf(app),
				toggleSidebar: () => shell.frame.toggleSidebar(),
				goto: (href) => void goto(href),
			}),
		);
	});
	$effect(() => {
		if (!org.org?.id) return;
		untrack(() => {
			void shell.loadProjects();
			void shell.loadViews();
			void shell.pins.load();
		});
		return shell.watch();
	});
	// The open project's mods (O32): their views go in the registry, their rows in the rail, the sidebar, the More
	// sheet and the phone's bar; their pages are drawn under the project (`[scope]/[app]/[...rest]`).
	let projectMods = $state.raw<ModLoader | null>(null);
	setProjectMods({
		get loader() {
			return projectMods;
		},
	});
	$effect(() => {
		const id = shell.project?.id;
		if (!id) return;
		const loader = untrack(() => new ModLoader(id));
		projectMods = loader;
		return () => {
			loader.destroy();
			if (projectMods === loader) projectMods = null;
		};
	});
	// The features switched off in Settings › Features (D5), for the project in view or else the org: the shell leaves
	// out their places, commands and panels. A switch made in this tab loads them again.
	$effect(() => {
		const at = org.org?.slug;
		const project = shell.project?.id ?? null;
		void featureSwitches.changed;
		if (!at) return;
		let live = true;
		untrack(() => {
			loadFeatures(at, project)
				.then((features) => {
					if (live) shell.frame.setFeaturesOff(offOf(features));
				})
				.catch(() => {
					if (live) shell.frame.setFeaturesOff(OFF_BY_DEFAULT);
				});
		});
		return () => {
			live = false;
		};
	});
	$effect(() => {
		const project = shell.project;
		const mods = projectMods?.mods;
		if (!project || !mods) return;
		// A row whose mod.json asks for a badge reads the sidebar's count of its mod.
		const rows = project.key ? navRows(mods, `/${slug}/${project.key}`, null, countBadges(mods, (app) => shell.count(app))) : [];
		return untrack(() => shell.mods.setRows("project-mods", rows, mods));
	});
	// The project's automation buttons as "Run <label>" in ⌘K on every page (A61).
	const automationButtons = new AutomationButtons({
		project: () => shell.project?.id ?? null,
		automationsHref: () => (shell.project ? shell.hrefOf("automations") : null),
		goto: (href) => void goto(href),
		notify: (text, tone) => toasts.show(text, tone),
	});
	$effect(() => {
		void shell.project?.id;
		untrack(() => void automationButtons.load());
	});
	$effect(() => {
		const list = automationButtons.commands;
		if (list.length) return untrack(() => commands.register(list));
	});
	// Another scope: its counts.
	$effect(() => {
		void shell.linkScope;
		if (org.org?.id) untrack(() => void shell.loadCounts());
	});
	// The shell's chrome (F39, F41, F44, F45): the top bar, the right panel (Ask, the page's object), the status bar,
	// the bell and the toasts, who else is here. Pages and mods add to it through `slots`.
	const slots = setChromeSlots(new ChromeSlots());
	const panel = setPanelState(new PanelState({ frame: shell.frame, app: () => shell.app, slots, draft: (text) => (ask.draft = text) }));
	// Ask asks the project's default agent, else the org's ("Ask Codex"); the panel's picker overrides it.
	const model = composerModel(() => askAgent(nav.workspaces.workspaces.find((w) => w.id === shell.project?.id), org.org) ?? null);
	const ask = new AskSession({
		org: () => (org.org ? { id: org.org.id, slug: org.org.slug } : null),
		me: () => (auth.user ? { id: auth.user.id, name: auth.user.name || auth.user.email } : null),
		projects: () => shell.projects.map((p) => ({ id: p.id, key: p.key ?? null, name: p.name, hue: hueOf(p.colour) })),
		projectId: () => shell.project?.id ?? null,
		context: () => (panel.object ? { ref: panel.object.ref, title: panel.object.title } : null),
		choice: (agent) => model.choiceFor(agent),
		chat: (deps) => new AgentDmSystem(deps),
		goto: (href) => void goto(href),
		notify: (text, tone) => void toasts.show(text, tone),
		storage: typeof localStorage === "undefined" ? null : localStorage,
	});
	$effect(() => () => ask.dm.dispose());
	const comments = new PanelComments();
	// The mods' views of the top bar, the status bar and the right panel (O34): into the shell's mod slots, and from
	// there into the chrome; a view's tab draws it (`modViewTab`).
	$effect(() => {
		const views = viewRegistry.views;
		const mods = projectMods?.mods ?? [];
		return untrack(() => shell.mods.setViews("project-views", views, mods));
	});
	$effect(() => {
		const chrome = chromeEntries(shell.mods, { go: (href) => void goto(href), show: (key) => panel.show(`slot:${key}`) });
		const tabs = chrome.tabs.map((t) => ({ key: t.key, label: t.label, icon: t.icon, body: modViewTab }));
		return untrack(() => slots.set("mod-views", { actions: chrome.actions, items: chrome.items, tabs }));
	});
	const status = new StatusState({ frame: shell.frame, projectId: () => shell.project?.id ?? null, runners: () => nav.runners.runners, runnersLoaded: () => nav.runners.loaded, connection: hub });
	const presence = new PresenceState({ me: () => auth.user?.id ?? null });
	const desktop = $derived(commands.active("desktop"));
	const here = $derived(panel.object?.ref ?? shell.app ?? "home");

	const follow = (href: string) => {
		if (href.startsWith("/")) void goto(href);
	};
	// The top bar's Share (A31): the menu for what the page gave (`ShareHost.provide`), or the page's link.
	const shareHost = setShareHost(
		new ShareHost({
			copy: writeText,
			notify: (text, tone) => toasts.show(text, tone),
			here: () => page.url.href,
			orgName: () => org.org?.name ?? "",
		}),
	);
	async function share() {
		await shareHost.toggle(document.querySelector<HTMLElement>('[data-shell="share"]'));
	}
	// What each of these reads while starting is not a reason to start again: they start once.
	$effect(() => {
		const offs = untrack(() => [
			panel.install(commands),
			toasts.host(),
			status.watch(),
			commands.provide("share", () => void share()),
			commands.provide("notifications.open", () => void goto(shell.hrefOf("inbox"))),
			// The org home opens New project itself (and provides this there); from any other page, go there to open it.
			commands.provide("project.new", () => void goto(`/${slug}/all?new=project`)),
			// ⌘0: the current app over all projects (Items stays Items).
			commands.provide("scope.all", () => void goto(shell.scopeHref(ALL))),
			// The Yard and Agent menus (shell spec §2), the org menu and ⇧⌘L.
			commands.provide("yard.machines", () => void goto(`/${slug}/settings/machines`)),
			commands.provide("org.invite", () => void goto(`/${slug}/settings/members`)),
			commands.provide("auth.signOut", () => void (async () => (await auth.signOut()) && (await goto("/signin")))()),
			commands.provide("theme.toggle", () => appearance.setTheme(appearance.resolved === "dark" ? "light" : "dark")),
			commands.provide("agent.new", () => void goto(`${shell.hrefOf("agents")}?new=1`)),
			commands.provide("agent.draftFix", () => (panel.object ? panel.askAbout("Draft a fix for this. ") : false)),
			commands.provide("agent.failingTest", () => (panel.object ? panel.askAbout("Write a failing test that shows this. ") : false)),
			commands.provide("help.feedback", () => feedback.show({ orgId: org.org?.id })),
			commands.provide("help.docs", () => void window.open("/docs", "_blank", "noopener")),
			commands.provide("help.whatsNew", () => void window.open("/", "_blank", "noopener")),
			// ⌘P (Switch project) opens the sidebar's scope picker, the project switcher, while the sidebar shows;
			// folded away or on a phone it passes to the palette's Projects mode (CommandsRoot).
			commands.provide("palette.projects", () => {
				if (!document.querySelector(".p-sidebar .p-scope")?.checkVisibility()) return false;
				shell.pickerOpen = !shell.pickerOpen;
			}),
		]);
		notifications.opener = follow;
		return () => {
			notifications.opener = null;
			for (const off of offs) off();
		};
	});
	$effect(() => {
		const userId = auth.user?.id;
		if (userId) return untrack(() => notifications.start(userId));
	});
	// The bell reads the Inbox (W32).
	const inboxBell = new InboxBell({ org: () => shell.org ?? null, inboxHref: () => shell.hrefOf("inbox") });
	$effect(() => {
		const userId = auth.user?.id;
		if (userId && shell.org?.id) return untrack(() => inboxBell.start(userId));
	});
	$effect(() => {
		const path = page.url.pathname;
		const look = () => notifications.viewing(document.visibilityState === "visible" ? path : null);
		untrack(look);
		document.addEventListener("visibilitychange", look);
		return () => document.removeEventListener("visibilitychange", look);
	});

	// `?ask=<question>` (from `/app`, the docs' "Ask the agent"): Ask opens with the question in its composer.
	$effect(() => {
		const question = org.org ? page.url.searchParams.get("ask")?.trim() : undefined;
		if (!question) return;
		untrack(() => {
			ask.draft = question;
			panel.show("ask");
			panel.focusAsk += 1;
			const url = new URL(page.url.href);
			url.searchParams.delete("ask");
			void goto(`${url.pathname}${url.search}${url.hash}`, { replaceState: true });
		});
	});
	// The Items actions (W24): Add an item, Items from notes, Find an agent or rule, while a project is open.
	$effect(() => {
		if (!shell.project) return;
		const list = untrack(() =>
			itemActionCommands({
				itemsHref: () => (shell.project ? shell.hrefOf("items") : null),
				settingsHref: (section) => (shell.project ? `${shell.hrefOf("settings")}/${section}` : null),
				goto: (href) => void goto(href),
				ask: (draft) => {
					ask.draft = draft;
					panel.show("ask");
					panel.focusAsk += 1;
				},
			}),
		);
		return untrack(() => commands.register(list));
	});
	// The object's comments, while its tab is open.
	$effect(() => {
		const id = panel.object?.id;
		if (panel.open && panel.tab === "comments" && id) untrack(() => void comments.load(id));
	});
	// Who else is in this project, and where.
	$effect(() => {
		const project = shell.project?.id ?? null;
		const view = here;
		untrack(() => presence.join(project, view));
	});
	$effect(() => () => untrack(() => presence.leave()));

	// The shell's panes (kept in localStorage) and its bottom panel's tab.
	const paneState = new PaneState({ storage: typeof localStorage === "undefined" ? null : localStorage });
	const openPage = setOpenPage((href, where) => {
		if (where !== "here") paneState.openNext(where);
		void goto(href).then(() => paneState.openedNext());
	});
	setNameTab((title) => paneState.describe(page.url.pathname.replace(/\/$/, "") || "/", { title }));
	// Chat tabs are named by their conversation; the rest by the object registry.
	const tabTitles = new ConversationTitles();
	const tabTitle = tabLookup(tabTitles, (address) => objects.get(slug, address));
	const tabRelook = (address: string) => (address.startsWith(CONVERSATION_ADDRESS) ? tabTitles.invalidate(address.slice(CONVERSATION_ADDRESS.length)) : objects.invalidate(slug, address));
	const bottomView = new BottomView();
	// The rail's hover cards (F38, W24): Items shows Needs you, In progress and Backlog of the scope, read on hover.
	const navCard = $derived.by(() => {
		void shell.linkScope;
		return untrack(() => new ItemsNavCardState(httpNavCard(() => ({ org: org.org?.id ?? slug, project: shell.project?.id ?? null }))));
	});
	// Feedback shows New and Open of the project in view (the old mod's hover view).
	const feedbackCard = new FeedbackNavCardState({ project: () => shell.project?.id ?? null });
	const railHover = new RailHover({ cards: ["items", "feedback"], onopen: (id) => (id === "items" ? void navCard.load() : id === "feedback" ? void feedbackCard.load() : undefined) });
	$effect(() => {
		void page.url.pathname;
		untrack(() => railHover.close());
	});
	/** A card section's list: the Items view that shows it. */
	const NAV_CARD_VIEW: Record<string, string> = { "status:needs_you": "needs-you", "status:agents_working,queued": "active", "status:planned": "backlog" };

	// The settings sections in the global palette ("billing", "theme"); projects are its Projects mode.
	const global = globalPalette();
	$effect(() => untrack(() => global.addSource(settingsSource({ org: () => slug, project: () => shell.project?.key ?? null, admin: () => admin, goto: (href) => void goto(href) }))));
</script>

{#snippet modViewTab()}
	{@const key = viewOfTab(panel.tab)}
	{@const project = shell.project}
	{#if key && project}
		<ViewSlot registry={viewRegistry} workspaceId={project.id} slot="panel.tab" entries={viewRegistry.views.filter((v) => v.key === key)} fill open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && follow(ref.href)} />
	{/if}
{/snippet}

{#snippet sidePanel()}<RightPanel {panel} {ask} {comments} {slots} place={`${org.org?.id ?? ""}/${shell.project?.id ?? "all"}`} userId={auth.user?.id ?? null} />{/snippet}

{#if org.notFound}
	<div class="grid min-h-dvh place-items-center bg-bg p-6 text-fg pad-safe" data-page="org-not-found">
		<div class="flex max-w-[400px] flex-col items-center gap-4 text-center">
			<Logo href="/" />
			<h1 class="m-0 mt-2 text-h2 font-bold">Organisation not found</h1>
			<p class="m-0 text-md text-(--text-2)">
				There is no organisation at <span class="break-all font-mono text-sm text-fg">useyard.app/{slug}</span>, or you are not a member of it.
			</p>
			<Button variant="secondary" href="/app">Go to your organisations</Button>
		</div>
	</div>
{:else}
	{#snippet actions()}
		<TopBar
			people={presence.people.map((p) => ({ id: p.id, name: p.name, here: p.view === here }))}
			bell={{
				items: inboxBell.items,
				unread: inboxBell.unread,
				loaded: inboxBell.loaded,
				inboxHref: shell.hrefOf("inbox"),
				onopen: follow,
				onread: (ids) => ids.forEach((id) => void inboxBell.markRead(id)),
				onreadall: () => void inboxBell.markAllRead(),
			}}
			agent={ask.agent}
			askOpen={panel.open && panel.tab === "ask"}
			askKeys={commands.keysOf("ask")}
			onask={() => commands.run("ask")}
			panelOpen={panel.open}
			panelKeys={commands.keysOf("panel.toggle")}
			onpanel={() => commands.run("panel.toggle")}
			onshare={() => void share()}
			slotActions={slots.actions}
			comments={panel.object && panel.object.comments !== false
				? { count: comments.objectId === panel.object.id ? comments.threads.length : 0, open: panel.open && panel.tab === "comments", onpress: () => panel.show("comments") }
				: null}
		/>
	{/snippet}
	<Shell
		{shell}
		pathname={page.url.pathname}
		onsearch={() => commands.run("palette.search")}
		onrun={(id) => commands.run(id)}
		keysOf={(id) => commands.keysOf(id)}

		fab={{ label: "Ask", icon: "message-circle-question", run: () => commands.run("ask") }}
		rightPanel={panel.open && !panel.sheet ? sidePanel : undefined}
		rightWidth={panel.width}
		{railHover}
		pageTitle={slots.title ?? panel.object?.title}
		pageActions={[
			...slots.actions,
			...(panel.object ? [{ key: "details", label: "Details", icon: "info" as const, onpress: () => panel.show("inspector") }] : []),
			...(panel.object && panel.object.comments !== false ? [{ key: "comments", label: "Comments", icon: "message-square" as const, onpress: () => panel.show("comments") }] : []),
			{ key: "share", label: "Share", icon: "share-2" as const, onpress: () => void share() },
		]}
	>
		{#snippet railCard(id)}
			{#if id === "items"}
				<ItemsNavCard rows={navCard.rows} loading={navCard.loading} href={(key) => itemHref(slug, shell.linkScope, key)} listHref={(q) => `${shell.hrefOf("items")}${NAV_CARD_VIEW[q] ? `?view=${NAV_CARD_VIEW[q]}` : ""}`} />
			{:else if id === "feedback"}
				<FeedbackNavCard rows={feedbackCard.rows} loading={feedbackCard.loading} noProject={feedbackCard.noProject} href={(entry) => `${shell.hrefOf("feedback")}?entry=${encodeURIComponent(entry)}`} listHref={(state) => `${shell.hrefOf("feedback")}?source=feedback&state=${state}`} />
			{/if}
		{/snippet}
		{#snippet panes(body)}<ShellPanes panes={paneState} registry={commands} org={slug} pathname={page.url.pathname} search={page.url.search} page={body} goto={(href) => goto(href)} home={shell.hrefOf("home")} lookup={tabTitle} relook={tabRelook} corner={actions} />{/snippet}
		{#snippet bottom()}<BottomHost frame={shell.frame} view={bottomView} {output} {problems} registry={commands} />{/snippet}
		{#snippet top()}
			{#if panel.menuBar(desktop)}<MenuBar registry={commands} />{/if}
			{#if status.sync === "offline"}
				<Banner tone="amber" strip>
					You are offline. Changes wait here and are sent when the connection is back.
					{#snippet action()}<Button variant="secondary" size="sm" icon="refresh-cw" onclick={() => hub.start()}>Retry</Button>{/snippet}
				</Banner>
			{/if}
		{/snippet}
		{#snippet statusBar()}
			<StatusBar
				scope={shell.currentScope.name}
				sync={status.sync}
				onsync={() => hub.start()}
				runLocation={{ current: status.current, options: status.options, project: shell.project?.name ?? null, health: status.locationState, onpick: (value) => status.pick(value), onadd: () => void goto(machinesHref) }}
				computers={{ online: status.onlineCount, total: status.computers.length, loaded: nav.runners.loaded }}
				oncomputers={() => void goto(machinesHref)}
				running={shell.count("runs")}
				onrunning={() => void goto(`${shell.hrefOf("runs")}?view=running`)}
				branch={slots.branch}
				slotItems={slots.items}
				helpKeys={commands.keysOf("shortcuts")}
				onhelp={() => commands.run("shortcuts")}
				onfeedback={() => commands.run("help.feedback")}
				sidebarDocked={shell.frame.sidebarDocked}
				ontogglesidebar={() => shell.frame.toggleSidebar()}
				sidebar={true}
			/>
		{/snippet}
		{#snippet overlays()}
			<ShellToasts toasts={toasts.shown} ondismiss={(id) => toasts.dismiss(id)} onaction={(id) => toasts.act(id)} onhold={(id, by, held) => toasts.hold(id, by, held)} />
			{#if shareHost.open}<ShareMenu share={shareHost} onmanage={follow} />{/if}
			{#if panel.sheet && panel.open}
				<Sheet title={panel.tabs.find((t) => t.id === panel.tab)?.label ?? "Ask"} bare onclose={() => panel.close()} data={{ shell: "panel-sheet" }}>
					<RightPanel {panel} {ask} {comments} {slots} place={`${org.org?.id ?? ""}/${shell.project?.id ?? "all"}`} userId={auth.user?.id ?? null} sheet />
				</Sheet>
			{/if}
		{/snippet}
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
	<InspectLayer {inspect} views={viewRegistry.views} registry={commands} />
	<DragLayer drag={dragLink} />
	<LinkMenu
		org={slug}
		onopen={openPage}
		oncopy={(href) => void writeText(new URL(href, page.url.href).href).then(() => toasts.show("Link copied"))}
	/>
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
