<script lang="ts">
	/*
	 * The sidebar of a workspace on screen: what it lists comes from `sidebar.svelte.ts`, and everything around it from
	 * `sidebar-host.svelte.ts`; this draws the switcher, the places, the foot (Workspace settings, More in workspace, the
	 * account and its bell), and the bars and dialogs of what is selected.
	 */
	import { ActionSheet, AccountPanel, ContextTray, ContextSwitcher, Icon, Menu, MenuDivider, MenuItem, NavItemMenu, SelectionBar, BulkMenu, Sidebar, SidebarCustomizeDialog, type NavItemMenuArgs } from "@yard/shared/ui";
	import type { NavItemId } from "./nav-tree.svelte.ts";
	import NotificationsMenu from "./NotificationsMenu.svelte";
	import ProjectBulkDialogs from "./ProjectBulkDialogs.svelte";
	import { bulkActions } from "./project-bulk.svelte.ts";
	import { sidebarHost, type SidebarHostProps } from "./sidebar-host.svelte.ts";
	import { withMessages } from "./messages-section.ts";
	import { HoldSheet } from "./hold-sheet.svelte.ts";

	let props: SidebarHostProps = $props();
	const host = sidebarHost(() => props);
	const { session, sidebar, nav, orgSlug, org, variant, width, resize, onnew, onfeedback, onquickstart, onclose, onnavigate } = $derived(props);
	const phone = $derived(host.phone);
	const canEdit = $derived(host.canEdit);
	const store = $derived(host.store);
	const workspace = $derived(host.workspace);
	const moreAnchor = $derived(host.moreAnchor);
	const SELECTABLE = ["project", "pinned", "docs", "prototypes", "repos", "canvases"] as const;
	const selectableHere = (kind: string | undefined, section: string | null) => (SELECTABLE as readonly string[]).includes(kind ?? "doc") || (!!section && (SELECTABLE as readonly string[]).includes(section));
	/** A row held on a touch screen: its action sheet. */
	const hold = new HoldSheet(() => props.sidebar.items, {
		navigate: (href) => props.onnavigate(href),
		select: (item, section) => (selectableHere(item.kind, section) ? () => props.sidebar.select(item, "pick", section as never) : null),
	});
	const FOOT_ROW = "mx-2 flex items-center gap-2 rounded-control border-none bg-transparent px-2 text-left text-small font-medium text-fg hover:bg-surface-hover";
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
		roomy={variant === "drawer"}
		onremove={(key) => host.context.remove(key)}
		onstart={() => host.context.start()}
		onattach={(anchor) => (host.context.attachAt = anchor)}
		onpinall={() => host.context.pinAll()}
		onclear={() => host.context.clear()}
		ongroupdrag={(event) => host.context.groupDrag(event)}
	/>
{/snippet}

{#snippet foot()}
	<!-- Feedback is a row of its own, with how many entries are new: easy to miss behind ⋯. -->
	<a href="{props.base}/feedback" class={[FOOT_ROW, "no-underline", variant === "drawer" ? "min-h-10" : "min-h-8", props.place === "feedback" && "bg-surface-active"]} aria-current={props.place === "feedback" ? "page" : undefined} data-current={props.place === "feedback" ? "" : undefined} data-sidebar-foot="feedback" onclick={() => onclose?.()}>
		<Icon name="feedback" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Feedback</span>
		{#if session.feedbackNew}<span class="flex-none text-small font-normal text-info-text" data-sidebar-feedback-new>{session.feedbackNew} new</span>{/if}
	</a>
	<div class="flex items-center gap-1 pr-2">
		<button type="button" class={[FOOT_ROW, "mr-0 min-w-0 flex-1", variant === "drawer" ? "min-h-10" : "min-h-8"]} data-sidebar-foot="settings" onclick={() => host.openSettings("general")}>
			<Icon name="gear" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Workspace settings</span>
		</button>
		<span class="relative flex" data-sidebar-more-wrap>
			<button
				type="button"
				class={["grid flex-none place-items-center rounded-control border-none text-fg-muted hover:bg-surface-hover hover:text-fg", variant === "drawer" ? "size-10" : "size-8", moreAnchor ? "bg-surface-active text-fg" : "bg-transparent"]}
				aria-label="More in workspace"
				data-tip="More in workspace"
				aria-haspopup="menu"
				aria-expanded={!!moreAnchor}
				data-sidebar-more
				onclick={(event) => (host.moreAnchor = moreAnchor ? null : (event.currentTarget as HTMLElement))}
			>
				<Icon name="dots" size={16} />
			</button>
		</span>
	</div>
	<div class="mx-2 flex items-center gap-1" data-sidebar-account>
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
	{switcher}
	context={canEdit && session.work ? contextSnippet : undefined}
	onnew={canEdit && session.work ? onnew : undefined}
	newKeys={host.newKeys}
	places={host.places}
	search={host.search}
	sections={host.withUnread(host.messagesList ? withMessages(sidebar.list, host.messagesList) : sidebar.list)}
	{foot}
	selection={selectionBar}
	onkindfold={(kind) => sidebar.fold(kind)}
	{itemMenu}
	selectable={[...SELECTABLE]}
	onitemcopy={(item, event, section) => sidebar.items.copyInto(sidebar.dragSet(item, section), event)}
	onitemhold={(item, section) => hold.open(item, section)}
	held={hold.held?.item.id ?? null}
	onitemselect={(item, how, section) => sidebar.select(item, how, section)}
	selecting={sidebar.selecting}
	onitemrename={(item, title) => sidebar.items.rename(item, title)}
	renaming={sidebar.renaming}
	rowdraggable={(item) => sidebar.draggable(item)}
	onitemdrag={(item, event, section) => (sidebar.draggable(item) ? sidebar.items.drag(sidebar.dragSet(item, section), event) : event.preventDefault())}
	onpindrop={canEdit ? (ref, at) => session.pins.pin(ref, at) : undefined}
	onattachdrop={canEdit ? (target, ref) => void sidebar.drop(target, ref) : undefined}
	attachable={(target, dragged) => sidebar.attachable(target, dragged)}
	rowmovable={(section, dragged, target) => sidebar.movable(section, dragged, target)}
	onrowmove={(section, dragged, target, after) => sidebar.move(section, dragged, target, after)}
	onholdopen={(target) => {
		if (sidebar.attachable(target) && target.href) onnavigate(target.href);
	}}
	{onnavigate}
	{onclose}
	{width}
	{resize}
/>


{#if hold.held}
	{@const sheet = hold.view(sidebar.items.menu(hold.held.item))}
	{#if sheet}<ActionSheet title={sheet.title} icon={hold.held.item.icon} items={sheet.items} onback={sheet.back} empty={sheet.empty} onclose={hold.close} />{/if}
{/if}

{#if host.customizing}
	<SidebarCustomizeDialog items={host.customizable} ontoggle={(id, hidden) => sidebar.tree.setHidden(id as NavItemId, hidden)} onmove={(ids, id, by) => sidebar.tree.move(ids, id, by)} onreset={() => (sidebar.tree.showAll(), sidebar.tree.resetOrder())} onclose={() => (host.customizing = false)} />
{/if}

<ProjectBulkDialogs bulk={sidebar.bulk} waitForChecks={!!workspace.mergeQueueWaitForChecks} queueBusy={!!store?.busy?.startsWith("queue:")} onsettings={() => host.openSettings("general")} />

{#if moreAnchor}
	<Menu anchor={moreAnchor} placement="top-start" width={248} label="More" onclose={() => (host.moreAnchor = null)}>
		{#each host.moreRows as group, at (group.label)}
			{#if at > 0}<MenuDivider />{/if}
			<p class="m-0 px-3 pb-0.5 pt-1 text-small font-medium text-fg-muted" data-more-group={group.label}>{group.label}</p>
			{#each group.rows as row (row.id)}
				<MenuItem onselect={() => host.moreRow(row)}>
					{#snippet leading()}<Icon name={row.icon} size={16} class="flex-none text-fg-muted" />{/snippet}
					<span class="flex min-w-0 items-baseline gap-2" data-more-item={row.id} data-current={row.current ? "" : undefined}><span class="min-w-0 flex-1 truncate">{row.label}</span>{#if row.aside}<span class="flex-none text-small text-fg-muted">{row.aside}</span>{/if}</span>
				</MenuItem>
			{/each}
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



{#snippet itemMenu({ item, anchor, point, onclose: closeMenu, rename, select, section }: NavItemMenuArgs)}
	{@const bulk = sidebar.selectionMenu(item, section)}
	{#if bulk}
		<!-- A row of a selection of several: what the selection bar does, where the pointer is. -->
		<BulkMenu {anchor} {point} count={bulk.count} text={bulk.text} label={bulk.label} actions={bulk.actions} running={bulk.running} onaction={(id) => bulk.onaction(id)} ondeselect={select} onclear={bulk.onclear} onclose={closeMenu} />
	{:else}
		{@const model = sidebar.items.menu(item, rename)}
		<NavItemMenu {anchor} {point} href={item.onselect ? undefined : item.href} title={item.title} icon={item.icon} onclose={closeMenu} {...model} selected={!!item.selected} onselect={select} />
	{/if}
{/snippet}
