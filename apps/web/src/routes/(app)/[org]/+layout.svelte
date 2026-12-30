<script lang="ts">
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { isOrgAdmin } from "@yard/shared";
	import { Banner, Button, Logo, Sheet, Spinner } from "@yard/shared/ui";
	import { CommandPalette } from "#lib/palette/palette.svelte.ts";
	import { globalPalette } from "#lib/commands/palette.svelte.ts";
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
	import InspectLayer from "#lib/inspect/InspectLayer.svelte";
	import { inspect } from "#lib/inspect/inspect.svelte.ts";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import { setHoverViews } from "#lib/shell/chip/hover-views.ts";
	import { ModLoader } from "#lib/views/mods.svelte.ts";
	import ViewSlot from "#lib/views/ViewSlot.svelte";
	import { chromeEntries, viewOfTab } from "#lib/shell/mod-slots.svelte.ts";
	import { navRows } from "#lib/workspace/mod-nav.ts";
	import { AutomationButtons } from "#lib/commands/automation-buttons.svelte.ts";
	import { itemActionCommands } from "#lib/commands/item-actions.ts";
	import DragLayer from "#lib/shell/DragLayer.svelte";
	import { dragLink } from "#lib/links/drag-link-app.svelte.ts";
	import BottomHost from "#lib/shell/bottom/BottomHost.svelte";
	import { BottomView, output, problems } from "#lib/shell/bottom/bottom.svelte.ts";
	import { PaneState } from "#lib/shell/panes/panes.svelte.ts";
	import ShellPanes from "#lib/shell/panes/ShellPanes.svelte";
	import { CONVERSATION_ADDRESS, ConversationTitles, tabLookup } from "#lib/shell/panes/tab-titles.svelte.ts";
	import { objects } from "#lib/shell/chip/resolve.svelte.ts";
	import { RailHover } from "#lib/shell/rail-hover.svelte.ts";
	import ItemsNavCard from "#lib/items/cross/ItemsNavCard.svelte";
	import { ItemsNavCardState } from "#lib/items/cross/nav-card.svelte.ts";
	import { httpNavCard } from "#lib/items/cross/cross-api.ts";
	import { itemHref } from "#lib/items/format.ts";
	import { setShellState, ShellState } from "#lib/shell/shell.svelte.ts";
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
	import { AskSession } from "#lib/shell/panel/ask.svelte.ts";
	import { PanelComments } from "#lib/shell/panel/comments.svelte.ts";
	import { shellCrumbs } from "#lib/shell/panel/crumbs.ts";
	import { PanelState, setPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { ChromeSlots } from "#lib/shell/panel/slots.svelte.ts";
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
	// The status bar counts the computers online on every page, so their status is followed, not read once.
	$effect(() => {
		if (org.org?.id && (nav.newOpen || !inWorkspace)) return nav.runners.watch();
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
	// Mod+L "Link to…" (F49): the page's object, linked to what is picked.
	$effect(() => {
		if (inShell) return dragLink.provide(commands);
	});
	$effect(() => {
		if (!inShell || !org.org?.id) return;
		untrack(() => {
			void shell.loadProjects();
			void shell.loadViews();
			void shell.pins.load();
		});
		return shell.watch();
	});
	// The open project's mods (O32): their views go in the registry, their rows in the rail, the sidebar, the More
	// sheet and the phone's bar. Their pages are still drawn under the project's `/w/<slug>`.
	let projectMods = $state.raw<ModLoader | null>(null);
	$effect(() => {
		const id = inShell ? shell.project?.id : undefined;
		if (!id) return;
		const loader = untrack(() => new ModLoader(id));
		projectMods = loader;
		return () => {
			loader.destroy();
			if (projectMods === loader) projectMods = null;
		};
	});
	// The features the project's mods turn off (plan 05): the shell leaves out the sidebar, the composer, the preview.
	$effect(() => {
		const off = inShell ? projectMods?.featuresOff : undefined;
		untrack(() => shell.frame.setFeaturesOff(off ?? []));
	});
	$effect(() => {
		const project = shell.project;
		const mods = projectMods?.mods;
		if (!inShell || !project || !mods) return;
		const rows = navRows(mods, `/${slug}/w/${project.slug}`, null);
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
		if (inShell) untrack(() => void automationButtons.load());
	});
	$effect(() => {
		const list = automationButtons.commands;
		if (inShell && list.length) return untrack(() => commands.register(list));
	});
	// Another scope: its counts.
	$effect(() => {
		void shell.linkScope;
		if (inShell && org.org?.id) untrack(() => void shell.loadCounts());
	});
	// The shell's chrome (F39, F41, F44, F45): the top bar, the right panel (Ask, the page's object), the status bar,
	// the bell and the toasts, who else is here. Pages and mods add to it through `slots`.
	const slots = new ChromeSlots();
	const panel = setPanelState(new PanelState({ frame: shell.frame, app: () => shell.app, slots, draft: (text) => (ask.draft = text) }));
	const ask = new AskSession({ org: () => org.org?.slug ?? null, userId: () => auth.user?.id ?? null, projectId: () => shell.project?.id ?? null, goto: (href) => void goto(href) });
	const comments = new PanelComments();
	// The mods' views of the top bar, the status bar and the right panel (O34): into the shell's mod slots, and from
	// there into the chrome; a view's tab draws it (`modViewTab`).
	$effect(() => {
		const views = viewRegistry.views;
		const mods = projectMods?.mods ?? [];
		if (inShell) return untrack(() => shell.mods.setViews("project-views", views, mods));
	});
	$effect(() => {
		if (!inShell) return;
		const chrome = chromeEntries(shell.mods, { go: (href) => void goto(href), show: (key) => panel.show(`slot:${key}`) });
		const tabs = chrome.tabs.map((t) => ({ key: t.key, label: t.label, icon: t.icon, body: modViewTab }));
		return untrack(() => slots.set("mod-views", { actions: chrome.actions, items: chrome.items, tabs }));
	});
	const status = new StatusState({ frame: shell.frame, projectId: () => shell.project?.id ?? null, runners: () => nav.runners.runners, runnersLoaded: () => nav.runners.loaded, connection: hub });
	const presence = new PresenceState({ me: () => auth.user?.id ?? null });
	const desktop = $derived(commands.active("desktop"));
	const here = $derived(panel.object?.ref ?? shell.app ?? "home");
	const crumbs = $derived(
		shellCrumbs({
			org: org.org ? { slug: org.org.slug, name: org.org.name } : null,
			orgs: auth.orgs.map((o) => ({ slug: o.slug, name: o.name })),
			scopes: shell.scopes,
			scope: shell.scope,
			linkScope: shell.linkScope,
			app: shell.app ?? "home",
			hrefOf: (app, scope) => shell.hrefOf(app, scope),
			scopeHref: (scope) => shell.scopeHref(scope),
			object: panel.object,
		}),
	);
	const follow = (href: string) => {
		if (href.startsWith("/")) void goto(href);
	};
	// The top bar's Share (A31): the menu for what the page gave (`ShareHost.provide`), or the page's link.
	const shareHost = setShareHost(
		new ShareHost({
			copy: (text) => navigator.clipboard.writeText(text),
			notify: (text, tone) => toasts.show(text, tone),
			here: () => page.url.href,
			orgName: () => org.org?.name ?? "",
		}),
	);
	async function share() {
		await shareHost.toggle(document.querySelector<HTMLElement>('[data-shell="share"]'));
	}
	// What each of these reads while starting is not a reason to start again: only `inShell` is.
	$effect(() => {
		if (!inShell) return;
		const offs = untrack(() => [
			panel.install(commands),
			toasts.host(),
			status.watch(),
			commands.provide("share", () => void share()),
			commands.provide("notifications.open", () => void goto(shell.hrefOf("inbox"))),
			// The org home opens New project itself (and provides this there); from any other page, go there to open it.
			commands.provide("project.new", () => void goto(`/${slug}/all?new=project`)),
			commands.provide("help.feedback", () => feedback.show({ orgId: org.org?.id })),
			commands.provide("help.docs", () => void window.open("/docs", "_blank", "noopener")),
			commands.provide("help.whatsNew", () => void window.open("/", "_blank", "noopener")),
		]);
		notifications.opener = follow;
		return () => {
			notifications.opener = null;
			for (const off of offs) off();
		};
	});
	$effect(() => {
		const userId = auth.user?.id;
		if (inShell && userId) return untrack(() => notifications.start(userId));
	});
	// The bell reads the Inbox (W32).
	const inboxBell = new InboxBell({ org: () => shell.org ?? null, inboxHref: () => shell.hrefOf("inbox") });
	$effect(() => {
		const userId = auth.user?.id;
		if (inShell && userId && shell.org?.id) return untrack(() => inboxBell.start(userId));
	});
	$effect(() => {
		if (!inShell) return;
		const path = page.url.pathname;
		const look = () => notifications.viewing(document.visibilityState === "visible" ? path : null);
		untrack(look);
		document.addEventListener("visibilitychange", look);
		return () => document.removeEventListener("visibilitychange", look);
	});
	// Ask: the person's own thread, read once the shell is up and followed while it is.
	$effect(() => {
		if (!inShell || !org.org?.id || !auth.user?.id) return;
		return untrack(() => {
			void ask.load();
			return ask.watch();
		});
	});
	// `?ask=<question>` (from `/app`, the docs' "Ask the agent"): Ask opens with the question in its composer.
	$effect(() => {
		const question = inShell && org.org ? page.url.searchParams.get("ask")?.trim() : undefined;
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
	// The folded tickets mod's actions (W24): Add an item, Items from notes, Find an agent or rule, while a project is open.
	$effect(() => {
		if (!inShell || !shell.project) return;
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
		if (inShell && panel.open && panel.tab === "comments" && id) untrack(() => void comments.load(id));
	});
	// Who else is in this project, and where.
	$effect(() => {
		if (!inShell) return;
		const project = shell.project?.id ?? null;
		const view = here;
		untrack(() => presence.join(project, view));
	});
	$effect(() => {
		if (inShell) return () => untrack(() => presence.leave());
	});

	// The shell's panes (kept in localStorage) and its bottom panel's tab.
	const paneState = new PaneState({ storage: typeof localStorage === "undefined" ? null : localStorage });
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
	const railHover = new RailHover({ cards: ["items"], onopen: (id) => id === "items" && void navCard.load() });
	$effect(() => {
		void page.url.pathname;
		untrack(() => railHover.close());
	});
	/** A card section's list: the Items view that shows it. */
	const NAV_CARD_VIEW: Record<string, string> = { "status:needs_you": "needs-you", "status:agents_working,queued": "active", "status:planned": "backlog" };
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
	// Its rows (workspaces, settings pages) in the global palette; a workspace attaches its own.
	const global = globalPalette();
	$effect(() => {
		if (!inWorkspace) return untrack(() => palette.attach(global));
	});

	async function createWorkspace(name: string, runnerId: string, useGpu: boolean, storageBucketId: string | null) {
		const href = await nav.create(name, runnerId, useGpu, storageBucketId);
		if (href) await goto(href);
	}
</script>

{#snippet modViewTab()}
	{@const key = viewOfTab(panel.tab)}
	{@const project = shell.project}
	{#if key && project}
		<ViewSlot registry={viewRegistry} workspaceId={project.id} slot="panel.tab" entries={viewRegistry.views.filter((v) => v.key === key)} fill open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && follow(ref.href)} />
	{/if}
{/snippet}

{#snippet sidePanel()}<RightPanel {panel} {ask} {comments} {slots} userId={auth.user?.id ?? null} />{/snippet}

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
	<Shell
		{shell}
		pathname={page.url.pathname}
		onclassic={() => void goto(`/${slug}?shell=old`)}
		onsearch={() => commands.run("palette.search")}
		fab={{ label: "Ask", icon: "message-circle-question", run: () => commands.run("ask") }}
		rightPanel={panel.open && !panel.sheet ? sidePanel : undefined}
		rightWidth={panel.width}
		{railHover}
	>
		{#snippet railCard(id)}
			{#if id === "items"}
				<ItemsNavCard rows={navCard.rows} loading={navCard.loading} href={(key) => itemHref(slug, shell.linkScope, key)} listHref={(q) => `${shell.hrefOf("items")}${NAV_CARD_VIEW[q] ? `?view=${NAV_CARD_VIEW[q]}` : ""}`} />
			{/if}
		{/snippet}
		{#snippet panes(body)}<ShellPanes panes={paneState} registry={commands} org={slug} pathname={page.url.pathname} search={page.url.search} page={body} goto={(href) => void goto(href)} lookup={tabTitle} relook={tabRelook} />{/snippet}
		{#snippet bottom()}<BottomHost frame={shell.frame} view={bottomView} {output} {problems} registry={commands} />{/snippet}
		{#snippet top()}
			{#if panel.menuBar(desktop)}<MenuBar registry={commands} />{/if}
			<TopBar
				{crumbs}
				goto={follow}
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
				offline={status.sync === "offline"}
				onretry={() => hub.start()}
			/>
		{/snippet}

		{#snippet statusBar()}
			<StatusBar
				scope={shell.currentScope.name}
				sync={status.sync}
				onsync={() => hub.start()}
				runLocation={{ current: status.current, options: status.options, project: shell.project?.name ?? null, onpick: (value) => status.pick(value), onadd: () => void goto(runnersPanelUrl(page.url.href, true)) }}
				computers={{ online: status.onlineCount, total: status.computers.length, loaded: nav.runners.loaded }}
				oncomputers={() => void goto(runnersPanelUrl(page.url.href, true))}
				running={shell.count("runs")}
				slotItems={slots.items}
				helpKeys={commands.keysOf("shortcuts")}
				onhelp={() => commands.run("shortcuts")}
				sidebarDocked={shell.frame.sidebarDocked}
				ontogglesidebar={() => shell.frame.toggleSidebar()}
				sidebar={shell.frame.parts.sidebar}
			/>
		{/snippet}
		{#snippet overlays()}
			<ShellToasts toasts={toasts.shown} ondismiss={(id) => toasts.dismiss(id)} onaction={(id) => toasts.act(id)} onhold={(id, by, held) => toasts.hold(id, by, held)} />
			{#if shareHost.open}<ShareMenu share={shareHost} onmanage={follow} />{/if}
			{#if panel.sheet && panel.open}
				<Sheet title={panel.tabs.find((t) => t.id === panel.tab)?.label ?? "Ask"} bare onclose={() => panel.close()} data={{ shell: "panel-sheet" }}>
					<RightPanel {panel} {ask} {comments} {slots} userId={auth.user?.id ?? null} sheet />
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
	<InspectLayer {inspect} views={viewRegistry.views} register={(rows) => hotkeys.register(rows)} registry={commands} />
	<DragLayer drag={dragLink} />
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
