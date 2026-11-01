<script lang="ts">
	/*
	 * The sidebar of a workspace on screen: what it lists comes from `sidebar.svelte.ts`; this draws the switcher with the
	 * runner in it, More, the account and its bell, and the bars and dialogs of what is selected.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { AccountPanel, ConfirmDialog, ContextSwitcher, HealthCard, Icon, IconButton, Menu, MenuDivider, MenuItem, NavItemMenu, Popover, RunnerChip, SavePanel, SelectionBar, Sidebar, SidebarCustomizeDialog, type AccountPanelLink, type ContextOrg, type HealthTab, type IconName, type NavItemMenuArgs, type NavMenuAction, type SidebarCustomizeItem } from "@yard/shared/ui";
	import { belowMinimum } from "@yard/shared";
	import { accountUrl, openAccount } from "#lib/account/tabs.ts";
	import { formatKeys, KEYS } from "#lib/hotkeys.svelte.ts";
	import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
	import { HOTKEYS_DOCS } from "#lib/palette/palette.svelte.ts";
	import { agoText, LAG_AFTER_MS } from "#lib/realtime/health.svelte.ts";
	import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { readOnlyText } from "#lib/state/billing.svelte.ts";
	import { errorText, ROLE_LABEL } from "#lib/state/nav.ts";
	import { findOrgState } from "#lib/state/orgs.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import NotificationsMenu from "./NotificationsMenu.svelte";
	import ProjectBulkDialogs from "./ProjectBulkDialogs.svelte";
	import { bulkActions } from "./project-bulk.svelte.ts";
	import type { WorkspaceNav } from "./nav.svelte.ts";
	import { HIDEABLE, type NavItemId } from "./nav-tree.svelte.ts";
	import type { WorkspacePlace } from "./places.ts";
	import type { SidebarState } from "./sidebar.svelte.ts";
	import { runnerChip, runnerOther } from "./top-bar.ts";

	interface Props {
		session: WorkspaceSession;
		sidebar: SidebarState;
		nav: WorkspaceNav;
		orgSlug: string;
		org: { id: string; name: string; role: string } | null;
		admin: boolean;
		base: string;
		place: WorkspacePlace;
		variant: "beside" | "drawer";
		width?: number;
		resize?: { min: number; max: number; onresize: (width: number) => void; onend: () => void; onreset: () => void };
		canTerminal: boolean;
		appsRunning: number;
		peopleCount: number;
		onnew?: () => void;
		onsearch: () => void;
		onpeople: () => void;
		onfeedback: () => void;
		onquickstart?: () => void;
		onclose?: () => void;
		onnavigate: (href: string) => void;
	}

	let { session, sidebar, nav, orgSlug, org, admin, base, place, variant, width, resize, canTerminal, appsRunning, peopleCount, onnew, onsearch, onpeople, onfeedback, onquickstart, onclose, onnavigate }: Props = $props();

	const workspace = $derived(session.workspace!);
	const phone = $derived(viewport.phone);
	const canEdit = $derived(session.canEdit);
	const store = $derived(session.containerState);
	const orgName = $derived(org?.name ?? orgSlug);
	const roleLabel = (role: string) => ROLE_LABEL[role as keyof typeof ROLE_LABEL] ?? role;
	const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

	// ── The switcher ────────────────────────────────────────────────────
	const query = $derived(nav.queries.workspace);
	const orgs = $derived<ContextOrg[]>(
		auth.orgs
			.filter((o) => !query.trim() || o.name.toLowerCase().includes(query.trim().toLowerCase()) || o.id === org?.id)
			.map((o) => ({
				id: o.id,
				name: o.id === org?.id ? orgName : o.name,
				href: `/${o.slug}`,
				detail: o.id === org?.id && nav.workspaces.loaded ? `${roleLabel(o.role)} · ${plural(nav.workspaces.workspaces.length, "workspace")}` : roleLabel(o.role),
				current: o.id === org?.id,
			})),
	);
	const workspaces = $derived(nav.workspaceGroups(workspace.id, workspace)[0]?.items ?? []);
	const switcherActions = $derived<NavMenuAction[]>([
		...nav.workspaceMenuActions(true).filter((action) => action.id !== "all"),
		{ id: "workspace-settings", label: "Workspace settings", short: "Settings", icon: "gear" },
		...(onquickstart && workspace.status === "ready" && !session.quickStart ? [{ id: "quick-start", label: "Show the quick start", icon: "check-circle" as const }] : []),
	]);

	// ── The runner, in the switcher: a dot on the button ────────────────
	let checking = $state(false);
	let runnerRow = $state<HTMLElement | null>(null);
	let healthOpen = $state(false);
	const runner = $derived.by(() => {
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
		const row = nav.runners.runners.find((r) => r.id === workspace.runner?.id);
		const canMove = workspace.role === "owner" && (chip.kind !== "offline" || workspace.storageConnected);
		return {
			...chip,
			facts: [...(row ? [{ label: "Hosting", value: row.hosting.enabled ? `On · ${plural(appsRunning, "app")} running` : "Off" }, { label: "Workspaces on it", value: String(row.workspaceCount) }] : []), ...chip.facts],
			others: nav.runners.runners.filter((r) => r.id !== workspace.runner?.id).map((r) => runnerOther(r, runnerSettingsUrl(page.url.href, r.id))),
			allHref: `/${orgSlug}/runners`,
			connectHref: admin ? `/${orgSlug}/runners?register=1` : undefined,
			retrying: checking,
			onretry: chip.kind === "ok" ? undefined : async () => {
				checking = true;
				try {
					await session.refresh();
				} finally {
					checking = false;
				}
			},
			onmove: canMove ? () => void openSettings("runner") : undefined,
			settingsHref: workspace.runner ? runnerSettingsUrl(page.url.href, workspace.runner.id) : undefined,
		};
	});
	const dot = $derived(runner?.kind === "offline" ? ("danger" as const) : runner?.kind === "lagging" || runner?.kind === "busy" ? ("warn" as const) : runner ? ("ok" as const) : undefined);

	// ── The account ─────────────────────────────────────────────────────
	let accountOpen = $state(false);
	const orgState = findOrgState();
	const billing = $derived(orgState?.billing.billing ?? null);
	const standing = $derived(!billing?.enabled ? null : billing.enterprise ? "Enterprise" : billing.caller.licensed ? "Licensed" : billing.caller.free ? "Owner" : "Read-only");
	const accountOrg = $derived(org ? { id: org.id, name: orgName, detail: [roleLabel(org.role), standing].filter(Boolean).join(" · ") } : null);
	const orgLinks = $derived<AccountPanelLink[]>([
		{ id: "members", label: "Members", icon: "users", href: orgSettingsUrl(page.url.href, "members") },
		{ id: "runners", label: nav.runners.loaded ? `Runners · ${nav.runners.runners.length}` : "Runners", icon: "server", href: `/${orgSlug}/runners` },
		...(admin ? [{ id: "billing", label: "Billing", icon: "key" as const, href: orgSettingsUrl(page.url.href, "billing") }, { id: "org-settings", label: "Settings", icon: "gear" as const, href: orgSettingsUrl(page.url.href, "general") }] : []),
	]);
	const accountLinks = $derived<AccountPanelLink[]>([
		{ id: "profile", label: "Profile and account", icon: "user", href: accountUrl(page.url.href, "profile") },
		{ id: "email", label: "Notification settings", icon: "bell", href: accountUrl(page.url.href, "email") },
		{ id: "agents", label: "API tokens and agents", icon: "key", href: accountUrl(page.url.href, "agents") },
		...(auth.user?.isAdmin ? [{ id: "instance-admin", label: "Instance admin", icon: "lock" as const, href: "/admin" }] : []),
		{ id: "docs", label: "Docs", icon: "help", href: "/docs", external: true, divider: true },
		...(phone ? [] : [{ id: "shortcuts", label: "Keyboard shortcuts", icon: "grid" as const, href: HOTKEYS_DOCS }]),
		{ id: "feedback", label: "Send feedback", icon: "megaphone" },
	]);
	$effect(() => {
		if (accountOpen && org?.id) void nav.runners.load();
	});
	async function signOut() {
		if (await auth.signOut()) await goto("/signin");
	}

	// ── More ────────────────────────────────────────────────────────────
	let moreAnchor = $state<HTMLElement | null>(null);
	type MoreRow = { id: string; label: string; icon: IconName; href?: string; run?: () => void; aside?: string; current?: boolean };
	const moreRows = $derived.by<MoreRow[][]>(() => [
		[
			{ id: "repositories", label: "Manage repositories", icon: "repo", href: `${base}/repos`, aside: workspace.repoCount ? String(workspace.repoCount) : undefined, current: place === "repos" },
			{ id: "monitors", label: "Monitors", icon: "activity", href: `${base}/monitors`, aside: session.monitorsNav?.note?.label, current: place === "monitors" },
			{ id: "insights", label: "Insights", icon: "table", href: `${base}/insights`, current: place === "insights" },
			{ id: "apps", label: "Apps", icon: "globe", href: `${base}/apps`, aside: appsRunning ? String(appsRunning) : undefined, current: place === "apps" },
			{ id: "feedback", label: "Feedback", icon: "feedback", href: `${base}/feedback`, aside: session.feedbackNew ? String(session.feedbackNew) : undefined, current: place === "feedback" },
			{ id: "history", label: "History", icon: "clock", href: `${base}/history`, current: place === "history" },
			...(canTerminal ? [{ id: "terminal", label: "Terminal", icon: "terminal" as const, href: `${base}/terminal`, current: place === "terminal" }] : []),
		],
		[
			{ id: "people", label: "People", icon: "users", run: onpeople, aside: peopleCount ? String(peopleCount) : undefined },
			{ id: "settings", label: "Settings", icon: "gear", run: () => void openSettings("general") },
		],
	]);
	function moreRow(row: MoreRow) {
		moreAnchor = null;
		onclose?.();
		if (row.run) row.run();
		else if (row.href) void goto(row.href);
	}

	// ── Projects' filter menu ───────────────────────────────────────────
	let filterAnchor = $state<HTMLElement | null>(null);
	let customizing = $state(false);
	const customizable = $derived<SidebarCustomizeItem[]>(
		sidebar.tree
			.sorted(HIDEABLE.map((id) => ({ id, label: { pinned: "Pinned", docs: "Docs", uploads: "Uploads", repos: "Repositories", prototypes: "Prototypes", research: "Research", canvases: "Sheets" }[id], icon: { pinned: "pin", docs: "file-text", uploads: "upload", repos: "repo", prototypes: "square-dashed", research: "search", canvases: "grid" }[id] as IconName })))
			.map((entry) => ({ ...entry, group: "content" as const, hidden: sidebar.tree.isHidden(entry.id) })),
	);

	// ── Goals ───────────────────────────────────────────────────────────
	let goalsAnchor = $state<HTMLElement | null>(null);
	function goalsRow(event: MouseEvent) {
		const goals = sidebar.goalRows;
		if (goals.length === 1) {
			onnavigate(goals[0]!.href);
			return;
		}
		goalsAnchor = goalsAnchor ? null : (event.currentTarget as HTMLElement);
	}
	const goalsWaiting = $derived((session.goals?.items ?? []).filter((goal) => goal.needsYou).length);

	// ── Unsaved work and history, at the head of Resources ──────────────
	const dirty = $derived(session.dirty);
	const conflictCount = $derived(session.conflicts?.count ?? 0);
	const away = $derived(session.ready && !session.runnerOnline && workspace.role !== "viewer");
	const AWAY_TEXT = "The runner is offline. These changes are kept and can be saved to history once it is back.";
	let saveAnchor = $state<HTMLElement | null>(null);
	let message = $state("");
	$effect(() => {
		if (dirty.length === 0) saveAnchor = null;
	});
	async function save() {
		const history = session.history;
		if (!history || away) return;
		try {
			await history.save(message);
			message = "";
			saveAnchor = null;
			session.toast("Saved to history");
		} catch (err) {
			const code = (err as { code?: string }).code;
			if (code === "runner_offline" || code === "timeout" || code === "runner_timeout") session.toast("The runner did not answer. Your changes are kept and can be saved once it is back.", "error");
			else session.toast(errorText(err), "error");
		}
	}

	const health = $derived(session.health);
	const lag = $derived(health.lagReason);
	const LAG_TEXT = { reconnecting: "Reconnecting", "no-reply": "No reply from the API", "runner-quiet": "Runner not responding" };
	let healthTab = $state<HealthTab>("connection");

	$effect(() => sidebar.use());
	$effect(() => sidebar.sync());
	$effect(() => sidebar.reveal());
	$effect(() => {
		if (variant === "beside") sidebar.recordCurrent();
	});
	$effect(() => {
		void sidebar.readChangedFiles(sidebar.openProject);
	});
</script>

{#snippet switcher()}
	<ContextSwitcher
		org={{ id: org?.id ?? orgSlug, name: orgName }}
		workspace={workspace.name}
		open={nav.menu === "workspace"}
		ontoggle={(open) => nav.toggle("workspace", open)}
		{orgs}
		orgActions={nav.orgActions(admin, orgSettingsUrl(page.url.href, "general"))}
		{workspaces}
		allHref="/{nav.preview?.slug ?? orgSlug}"
		preview={nav.preview?.id ?? null}
		onpreview={(o) => void nav.previewOrg(auth.orgs.find((a) => a.id === o.id) ?? null)}
		actions={switcherActions}
		{query}
		onquery={(q) => nav.setQuery("workspace", q)}
		loading={nav.preview ? !nav.previewLoaded : !nav.workspaces.loaded}
		onaction={(action) => (action.id === "new" ? nav.openNew() : action.id === "quick-start" ? onquickstart?.() : action.id === "workspace-settings" ? void openSettings("general") : undefined)}
		{phone}
		sidebar={{ dot, dotLabel: runner ? `Runner ${runner.kind === "ok" ? "connected" : runner.kind}` : undefined }}
		class="w-full max-w-full"
		more={runner ? runnerSection : undefined}
	/>
{/snippet}

{#snippet runnerSection(close: () => void)}
	<div class="flex flex-col gap-2" data-switcher-runner bind:this={runnerRow}>
		<RunnerChip {...runner!} embedded open ontoggle={() => close()} />
		<button type="button" class="flex min-h-8 items-center gap-2 rounded-control border-none bg-transparent px-1 text-left text-small text-fg-muted hover:bg-surface-hover hover:text-fg max-sm:min-h-11" data-switcher-health data-lagging={lag ?? undefined} onclick={() => (healthOpen = !healthOpen)}><Icon name="activity" size={14} class="flex-none" />Connection details</button>
		{#if healthOpen}
			<Popover anchor={runnerRow} placement="right-start" gap={8} width={300} padding={0} label="Workspace health" onclose={() => (healthOpen = false)}>
				<div data-context-layer>
				<HealthCard
					tab={healthTab}
					ontab={(tab) => (healthTab = tab)}
					apiMs={health.apiRttMs}
					runnerMs={health.runnerRttMs}
					lastReply={health.apiRttMs !== null || health.stale ? `${agoText(health.sinceReplyMs)} ago` : null}
					replyAge={health.sinceReplyMs > LAG_AFTER_MS ? "late" : health.stale ? "stale" : "fresh"}
					trips={health.trips}
					runner={!session.ready ? "none" : session.runnerOnline ? "online" : "offline"}
					host={session.runnerOnline ? health.host : null}
					load={session.runnerOnline ? health.load : null}
					boxes={session.runnerOnline ? health.boxes : null}
					onlimits={() => {
						healthOpen = false;
						void openSettings("resources");
					}}
					readOnly={session.ready && (!session.runnerOnline || lag !== null)}
					lag={lag ? LAG_TEXT[lag] : null}
					persisted={!!session.lastSyncedAt}
					lastSync={null}
					sizeWarning={session.runnerOnline && health.host?.memTotalBytes ? belowMinimum({ memBytes: health.host.memTotalBytes }) : null}
				/>
				</div>
			</Popover>
		{/if}
	</div>
{/snippet}

{#snippet goalsSnippet()}
	<button type="button" class="flex h-9 w-full items-center gap-2 rounded-control border-none bg-transparent px-2 text-left text-small font-medium text-fg hover:bg-surface-hover max-sm:h-11" data-goals-row aria-haspopup={sidebar.goalRows.length > 1 ? "menu" : undefined} onclick={goalsRow}>
		<Icon name="target" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Goals</span>
		{#if goalsWaiting}<span class="size-2 flex-none rounded-full bg-warn" aria-label="{goalsWaiting} need you" role="img"></span>{/if}
		<span class="flex-none font-normal text-fg-muted">{sidebar.goalRows.length}</span>
	</button>
{/snippet}

{#snippet listActions()}
	{#if sidebar.view === "projects"}
		<span class="flex" data-projects-filter><IconButton label="Filter projects" size={viewport.phone ? 44 : 28} active={sidebar.mine} onclick={(event: MouseEvent) => (filterAnchor = filterAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="sliders" size={14} /></IconButton></span>
	{:else}
		{#if conflictCount > 0}
			<button type="button" class="h-7 rounded-control border-none bg-danger-bg px-2 text-small font-medium text-danger-text" data-footer-conflicts data-resources-conflicts onclick={() => session.openConflict()}>{conflictCount} conflict{conflictCount === 1 ? "" : "s"}</button>
		{/if}
		{#if dirty.length > 0 && (canEdit || away)}
			<button type="button" class="h-7 rounded-control border-none bg-warn-bg px-2 text-small font-medium text-warn-text" title={away ? AWAY_TEXT : undefined} data-footer-unsaved data-resources-unsaved data-waiting={away ? "" : undefined} onclick={(event) => (saveAnchor = saveAnchor ? null : (event.currentTarget as HTMLElement))}>{away ? `${dirty.length} waiting` : `${dirty.length} unsaved`}</button>
		{/if}
	{/if}
{/snippet}

{#snippet moreSnippet()}
	<button type="button" class={["flex h-9 w-full items-center gap-2.5 rounded-control border-none px-2 text-left text-small font-medium text-fg max-sm:h-11", moreAnchor ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover"]} aria-haspopup="menu" aria-expanded={!!moreAnchor} data-sidebar-more onclick={(event) => (moreAnchor = moreAnchor ? null : (event.currentTarget as HTMLElement))}>
		<Icon name="dots" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">More</span>
		{#if session.monitorsNav?.note?.tone === "danger"}<span class="size-2 flex-none rounded-full bg-danger" role="img" aria-label={session.monitorsNav.note.label}></span>{/if}
	</button>
{/snippet}

{#snippet accountSnippet()}
	<div class="flex items-center gap-1" data-sidebar-account>
		{#if auth.user}
			<AccountPanel
				user={{ id: auth.user.id, name: auth.user.name, email: auth.user.email }}
				org={accountOrg}
				onswitch={() => nav.toggle("workspace", true)}
				{orgLinks}
				links={accountLinks}
				theme={appearance.theme}
				ontheme={(theme) => appearance.setTheme(theme)}
				onselect={(id) => (id === "feedback" ? onfeedback() : id === "profile" ? void openAccount("profile") : undefined)}
				onsignout={signOut}
				{phone}
				row
				open={accountOpen}
				ontoggle={(open) => (accountOpen = open)}
			/>
		{/if}
		<NotificationsMenu />
	</div>
{/snippet}

<Sidebar
	{variant}
	switcher={switcher}
	{onsearch}
	searchKeys={formatKeys(KEYS.palette)}
	onnew={canEdit && session.work ? onnew : undefined}
	newKeys="Ctrl J"
	view={sidebar.view}
	onview={(view) => sidebar.setView(view)}
	goals={sidebar.view === "projects" && sidebar.goalRows.length ? goalsSnippet : undefined}
	{listActions}
	more={moreSnippet}
	account={accountSnippet}
	list={sidebar.list}
	onkindfold={(kind) => sidebar.tree.fold(kind)}
	{itemMenu}
	selectable={["project", "pinned", "goals", "docs", "prototypes", "repos", "canvases"]}
	onitemselect={(item, how, section) => sidebar.select(item, how, section)}
	selecting={sidebar.selecting}
	onitemrename={(item, title) => sidebar.items.rename(item, title)}
	onitemdrag={(item, event) => (sidebar.draggable(item) ? sidebar.items.drag(item, event) : event.preventDefault())}
	onpindrop={canEdit ? (ref, at) => session.pins.pin(ref, at) : undefined}
	onattachdrop={canEdit ? (target, ref) => void sidebar.drop(target, ref) : undefined}
	attachable={(target) => sidebar.attachable(target)}
	onholdopen={(target) => {
		if (sidebar.attachable(target) && target.href) onnavigate(target.href);
	}}
	{onnavigate}
	{onclose}
	{width}
	{resize}
/>

{#if sidebar.picked.length}
	<div class="fixed bottom-2 left-2 z-40 w-[256px]" data-selection-projects><SelectionBar label="Selected projects" count={sidebar.picked.length} actions={canEdit ? bulkActions(sidebar.picked) : []} running={sidebar.bulk.running ?? (store?.busy?.startsWith("queue:") ? "queue" : null)} onaction={(id) => sidebar.bulk.ask(id, sidebar.picked)} onclear={() => sidebar.selection.clear()} /></div>
{:else if sidebar.rowsPicked.length && sidebar.rowsSection}
	<div class="fixed bottom-2 left-2 z-40 w-[256px]" data-selection-rows><SelectionBar label={`Selected ${sidebar.rowsSection === "repos" ? "repositories" : sidebar.rowsSection}`} count={sidebar.rowsPicked.length} actions={sidebar.rowsBulk.actions(sidebar.rowsSection, sidebar.rowsPicked)} running={sidebar.rowsBulk.running} onaction={(id) => sidebar.rowsSection && sidebar.rowsBulk.ask(id, sidebar.rowsSection, sidebar.rowsPicked)} onclear={() => sidebar.rows.clear()} /></div>
{/if}

{#if sidebar.rowsBulk.confirming}
	{@const ask = sidebar.rowsBulk.confirming}
	<ConfirmDialog title={ask.title} body={ask.body} confirmLabel={ask.confirmLabel} tone="danger" busy={sidebar.rowsBulk.running !== null} onconfirm={() => void sidebar.rowsBulk.confirm()} oncancel={() => (sidebar.rowsBulk.confirming = null)}>
		{#if ask.rows.length > 1}
			<ul class="m-0 mt-[6px] flex max-h-[160px] list-none flex-col gap-[4px] overflow-y-auto rounded-panel bg-bg p-[8px]" data-bulk-confirm-list>
				{#each ask.rows as row (row.id)}<li class="min-w-0 truncate text-small text-fg">{row.title}</li>{/each}
			</ul>
		{/if}
	</ConfirmDialog>
{/if}

<ProjectBulkDialogs bulk={sidebar.bulk} waitForChecks={!!workspace.mergeQueueWaitForChecks} queueBusy={!!store?.busy?.startsWith("queue:")} onsettings={() => void openSettings("general")} />

{#if customizing}
	<SidebarCustomizeDialog items={customizable} ontoggle={(id, hidden) => sidebar.tree.setHidden(id as NavItemId, hidden)} onmove={(ids, id, by) => sidebar.tree.move(ids, id, by)} onreset={() => (sidebar.tree.showAll(), sidebar.tree.resetOrder())} onclose={() => (customizing = false)} />
{/if}

{#if moreAnchor}
	<Menu anchor={moreAnchor} placement="top-start" width={248} label="More" onclose={() => (moreAnchor = null)}>
		{#each moreRows as group, at (at)}
			{#if at > 0}<MenuDivider />{/if}
			{#each group as row (row.id)}
				<MenuItem onselect={() => moreRow(row)}>
					{#snippet leading()}<Icon name={row.icon} size={16} class="flex-none text-fg-muted" />{/snippet}
					<span class="flex min-w-0 items-baseline gap-2" data-more-item={row.id} data-current={row.current ? "" : undefined}><span class="min-w-0 flex-1 truncate">{row.label}</span>{#if row.aside}<span class="flex-none text-small text-fg-muted">{row.aside}</span>{/if}</span>
				</MenuItem>
			{/each}
		{/each}
	</Menu>
{/if}

{#if filterAnchor}
	<Menu anchor={filterAnchor} placement="bottom-end" width={220} label="Filter projects" onclose={() => (filterAnchor = null)}>
		<MenuItem checked={!sidebar.mine} onselect={() => ((filterAnchor = null), (sidebar.mine = false))}><span data-projects-filter-item="all">All</span></MenuItem>
		<MenuItem checked={sidebar.mine} onselect={() => ((filterAnchor = null), (sidebar.mine = true))}><span data-projects-filter-item="mine">Mine</span></MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => ((filterAnchor = null), onnavigate(`${base}/projects`))}>All projects</MenuItem>
		<MenuItem onselect={() => ((filterAnchor = null), onnavigate(`${base}/projects?closed=1`))}>Closed projects</MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => ((filterAnchor = null), (customizing = true))}><span data-sidebar-customize>Customize sidebar</span></MenuItem>
	</Menu>
{/if}

{#if goalsAnchor}
	<Menu anchor={goalsAnchor} placement="bottom-start" width={248} label="Goals" onclose={() => (goalsAnchor = null)}>
		{#each sidebar.goalRows as goal (goal.id)}
			<MenuItem onselect={() => ((goalsAnchor = null), onnavigate(goal.href))}>
				{#snippet leading()}<Icon name="target" size={16} class="flex-none text-fg-muted" />{/snippet}
				<span class="truncate" data-goal-item={goal.id}>{goal.title}</span>
			</MenuItem>
		{/each}
	</Menu>
{/if}

{#if saveAnchor}
	<Popover anchor={saveAnchor} placement="bottom-start" gap={8} width={340} padding={12} label="Save to history" onclose={() => (saveAnchor = null)}>
		<SavePanel changes={dirty} {message} busy={session.history?.saving ?? false} blocked={away ? AWAY_TEXT : undefined} oninput={(value) => (message = value)} onsave={save} />
	</Popover>
{/if}

{#snippet itemMenu({ item, anchor, point, onclose: closeMenu, rename, select }: NavItemMenuArgs)}
	{@const model = sidebar.items.menu(item, rename)}
	{@const goal = item.kind === "goal" && canEdit ? { onarchive: () => sidebar.rowsBulk.ask("close", "goals", [item]), ondelete: () => sidebar.rowsBulk.ask("delete", "goals", [item]) } : {}}
	<NavItemMenu {anchor} {point} href={item.onselect ? undefined : item.href} title={item.title} icon={item.icon} onclose={closeMenu} {...model} {...goal} selected={!!item.selected} onselect={select} />
{/snippet}
