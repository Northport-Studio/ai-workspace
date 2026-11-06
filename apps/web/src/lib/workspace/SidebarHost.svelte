<script lang="ts">
	/*
	 * The sidebar of a workspace on screen: what it lists comes from `sidebar.svelte.ts`, and everything around it from
	 * `sidebar-host.svelte.ts`; this draws the switcher, More, the account and its bell, and the
	 * bars and dialogs of what is selected.
	 */
	import { AccountPanel, ConfirmDialog, ContextTray, ContextSwitcher, Icon, IconButton, Menu, MenuDivider, MenuItem, NavItemMenu, SelectionBar, BulkMenu, Sidebar, SidebarCustomizeDialog, type NavItemMenuArgs } from "@yard/shared/ui";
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
		sidebar={{}}
		class="w-full max-w-full"
	/>
{/snippet}

{#snippet contextSnippet()}
	<ContextTray
		items={host.context.items}
		dragging={!!props.dragging}
		roomy={phone}
		onremove={(key) => host.context.remove(key)}
		onstart={() => host.context.start()}
		onattach={(anchor) => (host.context.attachAt = anchor)}
		onpinall={() => host.context.pinAll()}
		onclear={() => host.context.clear()}
		ongroupdrag={(event) => host.context.groupDrag(event)}
	/>
{/snippet}

{#snippet goalsSnippet()}
	<button type="button" class={["flex h-9 w-full items-center gap-2 rounded-control border-none px-2 text-left text-small font-medium text-fg hover:bg-surface-hover max-sm:h-11", host.onGoal ? "bg-surface-hover" : "bg-transparent"]} data-goals-row aria-haspopup={sidebar.goalRows.length > 1 ? "menu" : undefined} onclick={host.goalsRow}>
		<Icon name="target" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Goals</span>
		{#if host.goalsWaiting}<span class="size-2 flex-none rounded-full bg-warn" aria-label="{host.goalsWaiting} need you" role="img"></span>{/if}
		<span class="flex-none font-normal text-fg-muted" data-goals-running={host.goalsRunning}>{host.goalsRunning ? `${host.goalsRunning} running` : sidebar.goalRows.length}</span>
	</button>
{/snippet}

{#snippet projectsActions()}
	<span class="flex" data-projects-filter><IconButton label="Filter projects" size={phone ? 44 : 24} active={sidebar.mine} onclick={(event: MouseEvent) => (host.filterAnchor = host.filterAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="sliders" size={14} /></IconButton></span>
	{#if canEdit && onnew && session.work}<span class="flex" data-projects-new><IconButton label="New project" size={phone ? 44 : 24} onclick={onnew}><Icon name="plus" size={14} /></IconButton></span>{/if}
{/snippet}

{#snippet resourcesActions()}
	<span class="flex" data-resources-search><IconButton label="Filter resources" shortcut="/" size={phone ? 44 : 24} active={sidebar.filtering || !!sidebar.query} onclick={() => ((sidebar.filtering = !sidebar.filtering), sidebar.filtering || (sidebar.query = ""))}><Icon name="search" size={14} /></IconButton></span>
	{#if sidebar.newResource.length}<span class="flex" data-place-list-add><IconButton label="New resource" size={phone ? 44 : 24} onclick={(event: MouseEvent) => (host.addAnchor = host.addAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="plus" size={14} /></IconButton></span>{/if}
{/snippet}

{#snippet moreSnippet()}
	<button type="button" class={["flex h-9 w-full items-center gap-2.5 rounded-control border-none px-2 text-left text-small font-medium text-fg max-sm:h-11", moreAnchor ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover"]} aria-haspopup="menu" aria-expanded={!!moreAnchor} data-sidebar-more onclick={(event) => (host.moreAnchor = moreAnchor ? null : (event.currentTarget as HTMLElement))}>
		<Icon name="grid" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">More in workspace</span>
		{#if session.monitorsNav?.note?.tone === "danger"}<span class="size-2 flex-none rounded-full bg-danger" role="img" aria-label={session.monitorsNav.note.label}></span>{/if}
		<Icon name={moreAnchor ? "chevron-down" : "chevron-up"} size={14} class="flex-none text-fg-muted" />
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
		<div class="fixed bottom-2 left-2 z-40 w-[256px]" data-selection-rows><SelectionBar label={`Selected ${sidebar.rowsSection === "repos" ? "repositories" : sidebar.rowsSection === "recent" ? "items" : sidebar.rowsSection}`} count={sidebar.rowsPicked.length} actions={sidebar.rowsBulk.actions(sidebar.rowsSection, sidebar.rowsPicked)} running={sidebar.rowsBulk.running} onaction={(id) => sidebar.rowsSection && sidebar.rowsBulk.ask(id, sidebar.rowsSection, sidebar.rowsPicked)} onclear={() => sidebar.rows.clear()} /></div>
	{/if}
{/snippet}

<Sidebar
	{variant}
	switcher={switcher}
	{onsearch}
	searchKeys={host.searchKeys}
	context={canEdit && session.work ? contextSnippet : undefined}
	onnew={canEdit && session.work ? onnew : undefined}
	newKeys="Ctrl J"
	goals={sidebar.goalRows.length ? goalsSnippet : undefined}
	selection={selectionBar}
	more={moreSnippet}
	account={accountSnippet}
	panes={sidebar.panes.map((pane) => ({ ...pane, actions: pane.id === "projects" ? projectsActions : pane.id === "resources" ? resourcesActions : undefined }))}
	onpanefold={(id) => sidebar.foldPane(id)}
	onpanemove={(id, before) => sidebar.tree.movePane(id, before)}
	onfoldermove={(id, before) => sidebar.tree.place(sidebar.folders, id, before)}
	onpaneresize={(sizes) => sidebar.tree.sizePanes(sizes)}
	onkindfold={(kind) => sidebar.tree.fold(kind)}
	{itemMenu}
	selectable={["project", "pinned", "goals", "recent", "docs", "prototypes", "repos", "canvases"]}
	onitemselect={(item, how, section) => sidebar.select(item, how, section)}
	selecting={sidebar.selecting}
	onitemrename={(item, title) => sidebar.items.rename(item, title)}
	renaming={sidebar.renaming}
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
	<SidebarCustomizeDialog items={host.customizable} ontoggle={(id, hidden) => sidebar.tree.setHidden(id as NavItemId, hidden)} onmove={(ids, id, by) => sidebar.tree.move(ids, id, by)} onreset={() => (sidebar.tree.showAll(), sidebar.tree.resetOrder())} onresetorder={() => (sidebar.tree.resetOrder(), sidebar.tree.resetPaneOrder())} reordered={sidebar.tree.reordered} onclose={() => (host.customizing = false)} />
{/if}

{#if moreAnchor}
	<Menu anchor={moreAnchor} placement="top-start" width={248} label="More in workspace" onclose={() => (host.moreAnchor = null)}>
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

{#if host.addAnchor}
	<Menu anchor={host.addAnchor} placement="bottom-end" width={220} label="New resource" onclose={() => (host.addAnchor = null)}>
		{#each sidebar.newResource as entry (entry.id)}
			<MenuItem onselect={() => ((host.addAnchor = null), entry.onselect())}>
				{#snippet leading()}<Icon name={entry.icon} size={14} />{/snippet}
				<span data-new-resource={entry.id}>{entry.label}</span>
			</MenuItem>
		{/each}
	</Menu>
{/if}

{#if host.context.attachAt}
	<Menu anchor={host.context.attachAt} placement="right-start" width={280} label="Attach to a project or doc" onclose={() => (host.context.attachAt = null)}>
		{#each host.context.targets as target (target.id)}
			<MenuItem onselect={() => void host.context.attach(target)}>
				{#snippet leading()}<Icon name={target.icon} size={16} class="flex-none text-fg-muted" />{/snippet}
				<span class="truncate" data-context-attach-target={target.id}>{target.title}</span>
			</MenuItem>
		{:else}
			<p class="m-0 px-3 py-2 text-small text-fg-muted">No open projects or docs</p>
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

{#snippet itemMenu({ item, anchor, point, onclose: closeMenu, rename, select, section }: NavItemMenuArgs)}
	{@const bulk = sidebar.selectionMenu(item, section)}
	{#if bulk}
		<!-- A row of a selection of several: what the selection bar does, where the pointer is. -->
		<BulkMenu {anchor} {point} count={bulk.count} text={bulk.text} label={bulk.label} actions={bulk.actions} running={bulk.running} onaction={(id) => bulk.onaction(id)} ondeselect={select} onclear={bulk.onclear} onclose={closeMenu} />
	{:else}
		{@const model = sidebar.items.menu(item, rename)}
		{@const goal = item.kind === "goal" && canEdit ? { onarchive: () => sidebar.rowsBulk.ask("close", "goals", [item]), ondelete: () => sidebar.rowsBulk.ask("delete", "goals", [item]) } : {}}
		<NavItemMenu {anchor} {point} href={item.onselect ? undefined : item.href} title={item.title} icon={item.icon} onclose={closeMenu} {...model} {...goal} selected={!!item.selected} onselect={select} />
	{/if}
{/snippet}
