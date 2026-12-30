<script lang="ts">
	/*
	 * The sidebar of a workspace on screen: what it lists comes from `sidebar.svelte.ts`, and everything around it from
	 * `sidebar-host.svelte.ts`; this draws the switcher, the places, the foot (Workspace settings, More in workspace, the
	 * account and its bell), and the bars and dialogs of what is selected.
	 */
	import { ActionSheet, AccountPanel, ContextTray, ContextSwitcher, Dot, Icon, Menu, MenuDivider, MenuItem, NavItemMenu, SelectionBar, BulkMenu, Sidebar, SidebarCustomizeDialog, type NavItemMenuArgs } from "@yard/shared/ui";
	import type { NavKindSection } from "@yard/shared/ui";
	import { viewSectionId } from "./sidebar-sections.ts";
	import NotificationsMenu from "./NotificationsMenu.svelte";
	import ProjectBulkDialogs from "./ProjectBulkDialogs.svelte";
	import { bulkActions } from "./project-bulk.svelte.ts";
	import { sidebarHost, type SidebarHostProps } from "./sidebar-host.svelte.ts";
	import { withMessages } from "./messages-section.ts";
	import { withDocs } from "./docs-section.ts";
	import { HoldSheet } from "./hold-sheet.svelte.ts";
	import ViewSlot from "#lib/views/ViewSlot.svelte";
	import { rowHref } from "#lib/views/row-drag.ts";
	import { inWorkspace } from "#lib/mods/modules.ts";
	import { page } from "$app/state";
	import { IconButton, Segmented, type SegmentedItem } from "@yard/shared/ui";
	import type { PeekMode, PeekShown } from "./nav-peek.svelte.ts";
	import { contextMenuAt, portal } from "@yard/shared/ui";
	import { floating } from "@yard/shared/ui/controls/floating.ts";


	let props: SidebarHostProps = $props();
	const host = sidebarHost(() => props);
	const { session, sidebar, nav, orgSlug, org, variant, width, resize, onnew, onfeedback, onquickstart, onclose, onnavigate, registry } = $derived(props);
	const phone = $derived(host.phone);
	const canEdit = $derived(host.canEdit);
	const store = $derived(host.store);
	const workspace = $derived(host.workspace);
	const moreAnchor = $derived(host.moreAnchor);
	const SELECTABLE = ["project", "pinned", "docs", "prototypes", "repos"] as const;
	const selectableHere = (kind: string | undefined, section: string | null) => (SELECTABLE as readonly string[]).includes(kind ?? "doc") || (!!section && (SELECTABLE as readonly string[]).includes(section));
	/** A row held on a touch screen: its action sheet. */
	const hold = new HoldSheet(() => props.sidebar.items, {
		navigate: (href) => props.onnavigate(href),
		select: (item, section) => (selectableHere(item.kind, section) ? () => props.sidebar.select(item, "pick", section as never) : null),
	});
	// ── A mod's peek: a bar the page's height just right of the sidebar, or a card by the row ──
	const PEEK_MODES: SegmentedItem[] = [
		{ value: "bar", label: "Bar", icon: "panel-left", title: "Show as a bar beside the sidebar" },
		{ value: "card", label: "Card", icon: "columns-2", title: "Show as a card by the row" },
	];
	/** Where the bar starts: the sidebar's right edge (the row's sidebar), over the page. */
	const barLeft = (anchor: HTMLElement): number => Math.round((anchor.closest("aside") ?? anchor).getBoundingClientRect().right);
	/** A row of the peek clicked: its page, and the peek goes. */
	function openPeekRow(row: unknown): void {
		const href = rowHref(row);
		if (!href) return;
		host.peek.close();
		onnavigate(inWorkspace(href, page.url.pathname) ?? href);
	}
	const FOOT_ROW = "mx-2 flex items-center gap-2 rounded-(--r-2) border-none bg-transparent px-2 text-left text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover)";
	/** Each view a mod adds to `sidebar.section` is a section of its own, folded, moved and hidden like Yard's. */
	const modSections = $derived<NavKindSection[]>(registry.forSlot("sidebar.section").map((entry) => ({ id: viewSectionId(entry.key), label: entry.view.title || entry.key, items: [], folded: sidebar.tree.folded(viewSectionId(entry.key)), body: modSection })));
	/** Every section before the person's order and hiding. */
	const ownSections = $derived.by(() => {
		const withMessagesList = host.messagesList ? withMessages(sidebar.list, host.messagesList) : sidebar.list;
		return host.docsList ? withDocs(withMessagesList, host.docsList) : withMessagesList;
	});
	const allSections = $derived([...host.withUnread(ownSections), ...modSections]);
	/** The foot's rows above Workspace settings (plan 6): Mods and Computers; Agents (plan 10) follows them and opens its settings tab. */
	const footRows = $derived([
		{ id: "mods", label: "Mods", icon: "puzzle" as const, href: `${props.base}/mods`, current: props.place === "mods" },
		{ id: "computers", label: "Computers", icon: "monitor" as const, href: `${props.base}/computers`, current: props.place === "computers" },
	]);
</script>

<!-- Esc closes a peek, wherever focus is. -->
<svelte:window onkeydown={(event) => { if (event.key === "Escape" && host.peek.shown) { event.preventDefault(); host.peek.close(); } }} />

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
	{#each footRows as row (row.id)}
		<a href={row.href} class={[FOOT_ROW, "no-underline", variant === "drawer" ? "min-h-10" : "min-h-8", row.current && "bg-(--press)"]} aria-current={row.current ? "page" : undefined} data-sidebar-foot={row.id} onclick={(event) => (event.preventDefault(), onnavigate(row.href))}>
			<Icon name={row.icon} size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">{row.label}</span>
		</a>
	{/each}
	<!-- Agents (plan 10): their specs, tags, first tasks, computers and the lead, in Workspace settings. -->
	<button type="button" class={[FOOT_ROW, variant === "drawer" ? "min-h-10" : "min-h-8"]} data-sidebar-foot="agents" onclick={() => host.openSettings("agents")}>
		<Icon name="users" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Agents</span>
	</button>
	<div class="flex items-center gap-1 pr-2">
		<button type="button" class={[FOOT_ROW, "mr-0 min-w-0 flex-1", variant === "drawer" ? "min-h-10" : "min-h-8"]} data-sidebar-foot="settings" onclick={() => host.openSettings("general")}>
			<Icon name="settings" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate">Workspace settings</span>
		</button>
		<span class="relative flex" data-sidebar-more-wrap>
			<button
				type="button"
				class={["grid flex-none place-items-center rounded-(--r-2) border-none text-(--text-2) hover:bg-(--hover) hover:text-fg", variant === "drawer" ? "size-10" : "size-8", moreAnchor ? "bg-(--press) text-fg" : "bg-transparent"]}
				aria-label="More in workspace"
				data-tip="More in workspace"
				aria-haspopup="menu"
				aria-expanded={!!moreAnchor}
				data-sidebar-more
				onclick={(event) => (host.moreAnchor = moreAnchor ? null : (event.currentTarget as HTMLElement))}
			>
				<Icon name="ellipsis" size={16} />
				{#if host.moreNew}<Dot tone="info" class="absolute right-1 top-1" />{/if}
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

{#snippet modSection(id: string)}
	<ViewSlot {registry} workspaceId={workspace.id} slot="sidebar.section" only={id.slice("view:".length)} context={{ project: session.openContainerDto, me: session.user }} open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && onnavigate(ref.href)} />
{/snippet}

{#snippet selectionBar()}
	{#if sidebar.picked.length}
		<div class="fixed bottom-2 left-2 z-40 w-[256px]" data-selection-projects><SelectionBar label="Selected projects" count={sidebar.picked.length} actions={canEdit ? bulkActions(sidebar.picked) : []} running={sidebar.bulk.running ?? (store?.busy?.startsWith("queue:") ? "queue" : null)} onaction={(id) => sidebar.bulk.ask(id, sidebar.picked)} onclear={() => sidebar.selection.clear()} /></div>
	{:else if sidebar.rowsPicked.length && sidebar.rowsSection}
		<div class="fixed bottom-2 left-2 z-40 w-[256px]" data-selection-rows><SelectionBar label={`Selected ${sidebar.rowsSection === "repos" ? "repositories" : sidebar.rowsSection}`} count={sidebar.rowsPicked.length} actions={sidebar.rowsBulk.actions(sidebar.rowsSection, sidebar.rowsPicked)} running={sidebar.rowsBulk.running} onaction={(id) => sidebar.rowsSection && sidebar.rowsBulk.ask(id, sidebar.rowsSection, sidebar.rowsPicked)} onclear={() => sidebar.rows.clear()} /></div>
	{/if}
{/snippet}

{#if variant === "top"}
	<!-- The Sidebar mod is off: the switcher and the places in one compact row at the top of the work area. -->
	<nav class="flex min-w-0 flex-none items-center gap-1 px-2" aria-label="Workspace" data-top-switcher>
		<div class="w-56 min-w-0 flex-none max-sm:w-40">{@render switcher()}</div>
		{#each host.places as row (row.id)}
			{@const rowClass = ["relative inline-flex h-8 flex-none items-center gap-1.5 rounded-(--r-2) border-none px-2 text-(length:--text-sm)/(--lh) font-medium no-underline hover:bg-(--hover)", row.current ? "bg-(--press) text-fg" : "bg-transparent text-(--text-2)"]}
			{#if row.href}
				{@const href = row.href}
				<a {href} class={rowClass} aria-current={row.current ? "page" : undefined} data-top-place={row.id} onclick={(event) => (event.preventDefault(), onnavigate(href))}>
					<Icon name={row.icon} size={16} class="flex-none" /><span class="max-md:sr-only">{row.label}</span>
					{#if row.count}<span class="text-(length:--text-sm)/(--lh) tabular-nums text-(--text-2)">{row.count}</span>{/if}
				</a>
			{:else}
				<button type="button" class={rowClass} data-top-place={row.id} onclick={(event) => row.onselect?.(event.currentTarget)}>
					<Icon name={row.icon} size={16} class="flex-none" /><span class="max-md:sr-only">{row.label}</span>
				</button>
			{/if}
		{/each}
	</nav>
{:else}
<Sidebar
	{variant}
	{switcher}
	context={canEdit && session.work ? contextSnippet : undefined}
	onnew={canEdit && session.work ? onnew : undefined}
	newKeys={host.newKeys}
	places={host.places}
	sections={host.shownSections(allSections)}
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
{/if}


{#if hold.held}
	{@const sheet = hold.view(sidebar.items.menu(hold.held.item))}
	{#if sheet}<ActionSheet title={sheet.title} icon={hold.held.item.icon} items={sheet.items} onback={sheet.back} empty={sheet.empty} onclose={hold.close} />{/if}
{/if}

{#if host.customizing}
	<SidebarCustomizeDialog items={host.customizable(allSections)} places={host.placementItems} onplace={(key, where) => host.placeNav(key, where)} ontoggle={(id, hidden) => host.hideSection(id, hidden)} onmove={(ids, id, by) => host.moveSection(ids, id, by)} onreset={() => host.resetSections()} onclose={() => (host.customizing = false)} />
{/if}

<ProjectBulkDialogs bulk={sidebar.bulk} waitForChecks={!!workspace.mergeQueueWaitForChecks} queueBusy={!!store?.busy?.startsWith("queue:")} onsettings={() => host.openSettings("general")} />

{#if host.peek.shown}
	{@const shown = host.peek.shown}
	{@const mode = host.peek.mode(shown.view)}
	<!-- A mod's row's peek (`hover` in its `mod.json`): its `nav.hover` view, as a bar beside the sidebar or a card by the row. -->
	{#if mode === "bar"}
		<div use:portal role="dialog" aria-label={shown.label} tabindex="-1" class="fixed inset-y-0 z-[80] flex w-80 max-w-[calc(100vw-16px)] flex-col overflow-hidden border-r border-line-strong bg-(--panel) text-(length:--text-sm)/(--lh) text-fg shadow-overlay" style={`left:${barLeft(shown.anchor)}px`} onpointerenter={() => host.peek.hold(true)} onpointerleave={() => host.peek.hold(false)} ondragstart={() => host.peek.drag(true)} ondragend={() => host.peek.drag(false)} data-nav-hover={shown.view} data-peek-mode="bar">
			{@render peekBody(shown, mode)}
		</div>
	{:else}
		<div use:portal use:floating={{ anchor: shown.anchor, placement: "right-start", gap: 6, onoutside: () => host.peek.close() }} role="dialog" aria-label={shown.label} tabindex="-1" class="z-[80] flex max-h-[min(560px,calc(100vh-16px))] w-80 max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-(--r-2) border border-line-strong bg-(--panel) text-(length:--text-sm)/(--lh) text-fg shadow-overlay" onpointerenter={() => host.peek.hold(true)} onpointerleave={() => host.peek.hold(false)} ondragstart={() => host.peek.drag(true)} ondragend={() => host.peek.drag(false)} data-nav-hover={shown.view} data-peek-mode="card">
			{@render peekBody(shown, mode)}
		</div>
	{/if}
{/if}

{#snippet peekBody(shown: PeekShown, mode: PeekMode)}
	<header class="flex flex-none items-center gap-2 border-b border-line px-3 py-2">
		{#if shown.href}
			<a class="min-w-0 flex-1 truncate font-medium text-fg no-underline hover:underline" href={shown.href} onclick={() => host.peek.close()}>{shown.label}</a>
		{:else}
			<span class="min-w-0 flex-1 truncate font-medium">{shown.label}</span>
		{/if}
		<Segmented size="sm" compact label="Show as" role="radio" value={mode} items={PEEK_MODES} onchange={(value) => host.peek.setMode(shown.view, value as PeekMode)} data-peek-switch />
		<IconButton label="Close" size={24} onclick={() => host.peek.close()}><Icon name="x" size={14} /></IconButton>
	</header>
	<div class="min-h-0 flex-1 overflow-y-auto p-3">
		<ViewSlot {registry} workspaceId={workspace.id} slot="nav.hover" only={shown.view} context={{ me: session.user }} dragRows open={openPeekRow} />
	</div>
{/snippet}

{#if moreAnchor}
	<Menu anchor={moreAnchor} placement="top-start" width={248} label="More" onclose={() => (host.moreAnchor = null)}>
		{#each host.moreRows as group, at (at)}
			{#if at > 0}<MenuDivider />{/if}
			{#each group as row (row.id)}
				<!-- A mod's row: a right-click offers to show it in the sidebar instead. -->
				<div
					class="contents"
					role="none"
					oncontextmenu={(event) => {
						const key = row.key;
						const anchor = moreAnchor;
						if (!key || !anchor || phone) return;
						const at = contextMenuAt(event);
						if (!at) return;
						host.moreAnchor = null;
						host.openPlaceMenu(key, anchor, at.point);
					}}
				>
					<MenuItem onselect={() => host.moreRow(row)}>
						{#snippet leading()}<Icon name={row.icon} size={16} class="flex-none text-(--text-2)" />{/snippet}
						<span class="flex min-w-0 items-baseline gap-2" data-more-item={row.id} data-current={row.current ? "" : undefined}><span class="min-w-0 flex-1 truncate">{row.label}</span>{#if row.aside}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{row.aside}</span>{/if}</span>
					</MenuItem>
				</div>
			{/each}
		{/each}
	</Menu>
{/if}

{#if host.placeMenu}
	{@const target = host.placeMenu.row}
	<!-- `target` reads `host.placeMenu`: take the key before clearing it. -->
	{@const place = (where: "top" | "more") => {
		const key = target.key;
		host.placeMenu = null;
		host.placeNav(key, where);
	}}
	<!-- Where a mod's page shows: among the places, or in More in workspace. -->
	<Menu anchor={host.placeMenu.anchor} point={host.placeMenu.point} placement="right-start" width={248} label={`Where ${target.label} shows`} data={{ "data-nav-place-menu": target.key }} onclose={() => (host.placeMenu = null)}>
		<MenuItem checked={target.where === "top"} hint={target.defaultWhere === "top" ? "Default" : undefined} onselect={() => place("top")}>
			{#snippet leading()}<Icon name="panel-left" size={16} class="flex-none text-(--text-2)" />{/snippet}
			<span data-place-choice="top">Show in the sidebar</span>
		</MenuItem>
		<MenuItem checked={target.where === "more"} hint={target.defaultWhere === "more" ? "Default" : undefined} onselect={() => place("more")}>
			{#snippet leading()}<Icon name="ellipsis" size={16} class="flex-none text-(--text-2)" />{/snippet}
			<span data-place-choice="more">Only in More in workspace</span>
		</MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => ((host.placeMenu = null), (host.customizing = true))}>
			{#snippet leading()}<Icon name="sliders-horizontal" size={16} class="flex-none text-(--text-2)" />{/snippet}
			Customize sidebar…
		</MenuItem>
	</Menu>
{/if}

{#if host.context.attachAt}
	<Menu anchor={host.context.attachAt} placement="right-start" width={280} label="Attach to a project or doc" onclose={() => (host.context.attachAt = null)}>
		{#each host.context.targets as target (target.id)}
			<MenuItem onselect={() => void host.context.attach(target)}>
				{#snippet leading()}<Icon name={target.icon} size={16} class="flex-none text-(--text-2)" />{/snippet}
				<span class="truncate" data-context-attach-target={target.id}>{target.title}</span>
			</MenuItem>
		{:else}
			<p class="m-0 px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)">No open projects or docs</p>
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
