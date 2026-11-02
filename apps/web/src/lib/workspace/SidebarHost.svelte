<script lang="ts">
	/*
	 * The sidebar of a workspace on screen: what it lists comes from `sidebar.svelte.ts`, and everything around it from
	 * `sidebar-host.svelte.ts`; this draws the switcher with the runner in it, More, the account and its bell, and the
	 * bars and dialogs of what is selected.
	 */
	import { AccountPanel, ConfirmDialog, ContextSwitcher, HealthCard, Icon, IconButton, Menu, MenuDivider, MenuItem, NavItemMenu, Popover, RunnerChip, SavePanel, SelectionBar, Sidebar, SidebarCustomizeDialog, type NavItemMenuArgs } from "@yard/shared/ui";
	import NotificationsMenu from "./NotificationsMenu.svelte";
	import ProjectBulkDialogs from "./ProjectBulkDialogs.svelte";
	import { bulkActions } from "./project-bulk.svelte.ts";
	import type { NavItemId } from "./nav-tree.svelte.ts";
	import { sidebarHost, type SidebarHostProps } from "./sidebar-host.svelte.ts";

	let props: SidebarHostProps = $props();
	const host = sidebarHost(() => props);
	const { session, sidebar, nav, orgSlug, org, variant, width, resize, onnew, onsearch, onfeedback, onquickstart, onclose, onnavigate } = $derived(props);
	const phone = $derived(host.phone);
	const canEdit = $derived(host.canEdit);
	const store = $derived(host.store);
	const workspace = $derived(host.workspace);
	const runner = $derived(host.runner);
	const health = $derived(host.health);
	const lag = $derived(host.lag);
	const dirty = $derived(host.dirty);
	const away = $derived(host.away);
	const conflictCount = $derived(host.conflictCount);
	const moreAnchor = $derived(host.moreAnchor);
</script>

{#snippet switcher()}
	<ContextSwitcher
		org={{ id: org?.id ?? orgSlug, name: host.orgName }}
		workspace={workspace.name}
		open={nav.menu === "workspace"}
		ontoggle={(open) => nav.toggle("workspace", open)}
		orgs={host.orgs}
		orgActions={host.orgActions()}
		workspaces={host.workspaces}
		allHref="/{nav.preview?.slug ?? orgSlug}"
		preview={nav.preview?.id ?? null}
		onpreview={(o) => host.previewOrg(o.id)}
		actions={host.switcherActions}
		query={host.query}
		onquery={(q) => nav.setQuery("workspace", q)}
		loading={nav.preview ? !nav.previewLoaded : !nav.workspaces.loaded}
		onaction={(action) => (action.id === "new" ? nav.openNew() : action.id === "quick-start" ? onquickstart?.() : action.id === "workspace-settings" ? host.openSettings("general") : undefined)}
		{phone}
		sidebar={{ dot: host.dot, dotLabel: runner ? `Runner ${runner.kind === "ok" ? "connected" : runner.kind}` : undefined }}
		class="w-full max-w-full"
		more={runner ? runnerSection : undefined}
	/>
{/snippet}

{#snippet runnerSection(close: () => void)}
	<div class="flex flex-col gap-2" data-switcher-runner bind:this={host.runnerRow}>
		<RunnerChip {...runner!} embedded open ontoggle={() => close()} />
		<button type="button" class="flex min-h-8 items-center gap-2 rounded-control border-none bg-transparent px-1 text-left text-small text-fg-muted hover:bg-surface-hover hover:text-fg max-sm:min-h-11" data-switcher-health data-lagging={lag ?? undefined} onclick={() => (host.healthOpen = !host.healthOpen)}><Icon name="activity" size={14} class="flex-none" />Connection details</button>
		{#if host.healthOpen}
			<Popover anchor={host.runnerRow} placement="right-start" gap={8} width={300} padding={0} label="Workspace health" onclose={() => (host.healthOpen = false)}>
				<div data-context-layer>
				<HealthCard
					tab={host.healthTab}
					ontab={(tab) => (host.healthTab = tab)}
					apiMs={health.apiRttMs}
					runnerMs={health.runnerRttMs}
					lastReply={host.lastReply()}
					replyAge={host.replyAge()}
					trips={health.trips}
					runner={!session.ready ? "none" : session.runnerOnline ? "online" : "offline"}
					host={session.runnerOnline ? health.host : null}
					load={session.runnerOnline ? health.load : null}
					boxes={session.runnerOnline ? health.boxes : null}
					onlimits={() => {
						host.healthOpen = false;
						host.openSettings("resources");
					}}
					readOnly={session.ready && (!session.runnerOnline || lag !== null)}
					lag={host.lagText}
					persisted={!!session.lastSyncedAt}
					lastSync={null}
					sizeWarning={host.sizeWarning()}
				/>
				</div>
			</Popover>
		{/if}
	</div>
{/snippet}

{#snippet goalsSnippet()}
	<button type="button" class={["flex h-9 w-full items-center gap-2 rounded-control border-none px-2 text-left text-small font-medium text-fg hover:bg-surface-hover max-sm:h-11", host.onGoal ? "bg-surface-hover" : "bg-transparent"]} data-goals-row aria-haspopup={sidebar.goalRows.length > 1 ? "menu" : undefined} onclick={host.goalsRow}>
		<Icon name="target" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Goals</span>
		{#if host.goalsWaiting}<span class="size-2 flex-none rounded-full bg-warn" aria-label="{host.goalsWaiting} need you" role="img"></span>{/if}
		<span class="flex-none font-normal text-fg-muted" data-goals-running={host.goalsRunning}>{host.goalsRunning ? `${host.goalsRunning} running` : sidebar.goalRows.length}</span>
	</button>
{/snippet}

{#snippet listActions()}
	{#if sidebar.view === "projects"}
		<span class="flex" data-projects-filter><IconButton label="Filter projects" size={phone ? 44 : 28} active={sidebar.mine} onclick={(event: MouseEvent) => (host.filterAnchor = host.filterAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="sliders" size={14} /></IconButton></span>
	{:else}
		{#if conflictCount > 0}
			<button type="button" class="h-7 rounded-control border-none bg-danger-bg px-2 text-small font-medium text-danger-text" data-footer-conflicts data-resources-conflicts onclick={() => session.openConflict()}>{conflictCount} conflict{conflictCount === 1 ? "" : "s"}</button>
		{/if}
		{#if dirty.length > 0 && (canEdit || away)}
			<button type="button" class="h-7 rounded-control border-none bg-warn-bg px-2 text-small font-medium text-warn-text" title={away ? host.AWAY_TEXT : undefined} data-footer-unsaved data-resources-unsaved data-waiting={away ? "" : undefined} onclick={(event) => (host.saveAnchor = host.saveAnchor ? null : (event.currentTarget as HTMLElement))}>{away ? `${dirty.length} waiting` : `${dirty.length} unsaved`}</button>
		{/if}
	{/if}
{/snippet}

{#snippet moreSnippet()}
	<button type="button" class={["flex h-9 w-full items-center gap-2.5 rounded-control border-none px-2 text-left text-small font-medium text-fg max-sm:h-11", moreAnchor ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover"]} aria-haspopup="menu" aria-expanded={!!moreAnchor} data-sidebar-more onclick={(event) => (host.moreAnchor = moreAnchor ? null : (event.currentTarget as HTMLElement))}>
		<Icon name="dots" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">More</span>
		{#if session.monitorsNav?.note?.tone === "danger"}<span class="size-2 flex-none rounded-full bg-danger" role="img" aria-label={session.monitorsNav.note.label}></span>{/if}
	</button>
{/snippet}

{#snippet accountSnippet()}
	<div class="flex items-center gap-1" data-sidebar-account>
		{#if host.user}
			<AccountPanel
				user={{ id: host.user.id, name: host.user.name, email: host.user.email }}
				org={host.accountOrg}
				onswitch={() => nav.toggle("workspace", true)}
				orgLinks={host.orgLinks}
				links={host.accountLinks}
				theme={host.appearance.theme}
				ontheme={(theme) => host.appearance.setTheme(theme)}
				onselect={(id) => (id === "feedback" ? onfeedback() : id === "profile" ? host.openProfile() : undefined)}
				onsignout={host.signOut}
				{phone}
				row
				open={host.accountOpen}
				ontoggle={(open) => (host.accountOpen = open)}
			/>
		{/if}
		<NotificationsMenu />
	</div>
{/snippet}

{#snippet selectionBar()}
	{#if sidebar.picked.length}
		<div class="fixed bottom-2 left-2 z-40 w-[256px]" data-selection-projects><SelectionBar label="Selected projects" count={sidebar.picked.length} actions={canEdit ? bulkActions(sidebar.picked) : []} running={sidebar.bulk.running ?? (store?.busy?.startsWith("queue:") ? "queue" : null)} onaction={(id) => sidebar.bulk.ask(id, sidebar.picked)} onclear={() => sidebar.selection.clear()} /></div>
	{:else if sidebar.rowsPicked.length && sidebar.rowsSection}
		<div class="fixed bottom-2 left-2 z-40 w-[256px]" data-selection-rows><SelectionBar label={`Selected ${sidebar.rowsSection === "repos" ? "repositories" : sidebar.rowsSection}`} count={sidebar.rowsPicked.length} actions={sidebar.rowsBulk.actions(sidebar.rowsSection, sidebar.rowsPicked)} running={sidebar.rowsBulk.running} onaction={(id) => sidebar.rowsSection && sidebar.rowsBulk.ask(id, sidebar.rowsSection, sidebar.rowsPicked)} onclear={() => sidebar.rows.clear()} /></div>
	{/if}
{/snippet}

<Sidebar
	{variant}
	switcher={switcher}
	{onsearch}
	searchKeys={host.searchKeys}
	onnew={canEdit && session.work ? onnew : undefined}
	newKeys="Ctrl J"
	view={sidebar.view}
	onview={(view) => sidebar.setView(view)}
	goals={sidebar.view === "projects" && sidebar.goalRows.length ? goalsSnippet : undefined}
	{listActions}
	selection={selectionBar}
	more={moreSnippet}
	account={accountSnippet}
	list={sidebar.list}
	onkindfold={(kind) => sidebar.tree.fold(kind)}
	{itemMenu}
	selectable={["project", "pinned", "goals", "docs", "prototypes", "repos", "canvases"]}
	onitemselect={(item, how, section) => sidebar.select(item, how, section)}
	selecting={sidebar.selecting}
	onitemrename={(item, title) => sidebar.items.rename(item, title)}
	rowdraggable={(item) => sidebar.draggable(item)}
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

<ProjectBulkDialogs bulk={sidebar.bulk} waitForChecks={!!workspace.mergeQueueWaitForChecks} queueBusy={!!store?.busy?.startsWith("queue:")} onsettings={() => host.openSettings("general")} />

{#if host.customizing}
	<SidebarCustomizeDialog items={host.customizable} ontoggle={(id, hidden) => sidebar.tree.setHidden(id as NavItemId, hidden)} onmove={(ids, id, by) => sidebar.tree.move(ids, id, by)} onreset={() => (sidebar.tree.showAll(), sidebar.tree.resetOrder())} onclose={() => (host.customizing = false)} />
{/if}

{#if moreAnchor}
	<Menu anchor={moreAnchor} placement="top-start" width={248} label="More" onclose={() => (host.moreAnchor = null)}>
		{#each host.moreRows as group, at (at)}
			{#if at > 0}<MenuDivider />{/if}
			{#each group as row (row.id)}
				<MenuItem onselect={() => host.moreRow(row)}>
					{#snippet leading()}<Icon name={row.icon} size={16} class="flex-none text-fg-muted" />{/snippet}
					<span class="flex min-w-0 items-baseline gap-2" data-more-item={row.id} data-current={row.current ? "" : undefined}><span class="min-w-0 flex-1 truncate">{row.label}</span>{#if row.aside}<span class="flex-none text-small text-fg-muted">{row.aside}</span>{/if}</span>
				</MenuItem>
			{/each}
		{/each}
	</Menu>
{/if}

{#if host.filterAnchor}
	<Menu anchor={host.filterAnchor} placement="bottom-end" width={220} label="Filter projects" onclose={() => (host.filterAnchor = null)}>
		<MenuItem checked={!sidebar.mine} onselect={() => ((host.filterAnchor = null), (sidebar.mine = false))}><span data-projects-filter-item="all">All</span></MenuItem>
		<MenuItem checked={sidebar.mine} onselect={() => ((host.filterAnchor = null), (sidebar.mine = true))}><span data-projects-filter-item="mine">Mine</span></MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => ((host.filterAnchor = null), onnavigate(`${props.base}/projects`))}>All projects</MenuItem>
		<MenuItem onselect={() => ((host.filterAnchor = null), onnavigate(`${props.base}/projects?closed=1`))}>Closed projects</MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => ((host.filterAnchor = null), (host.customizing = true))}><span data-sidebar-customize>Customize sidebar</span></MenuItem>
	</Menu>
{/if}

{#if host.goalsAnchor}
	<Menu anchor={host.goalsAnchor} placement="bottom-start" width={248} label="Goals" onclose={() => (host.goalsAnchor = null)}>
		{#each sidebar.goalRows as goal (goal.id)}
			<MenuItem onselect={() => ((host.goalsAnchor = null), onnavigate(goal.href))}>
				{#snippet leading()}<Icon name="target" size={16} class="flex-none text-fg-muted" />{/snippet}
				<span class="truncate" data-goal-item={goal.id}>{goal.title}</span>
			</MenuItem>
		{/each}
	</Menu>
{/if}

{#if host.saveAnchor}
	<Popover anchor={host.saveAnchor} placement="bottom-start" gap={8} width={340} padding={12} label="Save to history" onclose={() => (host.saveAnchor = null)}>
		<SavePanel changes={dirty} message={host.message} busy={session.history?.saving ?? false} blocked={away ? host.AWAY_TEXT : undefined} oninput={(value) => (host.message = value)} onsave={host.save} />
	</Popover>
{/if}

{#snippet itemMenu({ item, anchor, point, onclose: closeMenu, rename, select }: NavItemMenuArgs)}
	{@const model = sidebar.items.menu(item, rename)}
	{@const goal = item.kind === "goal" && canEdit ? { onarchive: () => sidebar.rowsBulk.ask("close", "goals", [item]), ondelete: () => sidebar.rowsBulk.ask("delete", "goals", [item]) } : {}}
	<NavItemMenu {anchor} {point} href={item.onselect ? undefined : item.href} title={item.title} icon={item.icon} onclose={closeMenu} {...model} {...goal} selected={!!item.selected} onselect={select} />
{/snippet}
