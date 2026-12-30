<script lang="ts">
	/**
	 * The workspace's tabs and split panes (`+layout.svelte`): one strip of open tabs, or a grid of panes, each with its
	 * own strip, the focused one showing the page and the others theirs in a frame. Plus a tab's right-click menu.
	 */
	import type { Snippet } from "svelte";
	import { Icon, Menu, MenuItem, PaneGrid, PaneTabs, TabCard, Tabs, contextMenuAt, type MenuPoint, type TabsItem } from "@yard/shared/ui";
	import { SPLIT_FRAME, type PaneLayout } from "./layout.svelte.ts";
	import { MAX_PANES, paneOfTab, type PaneNode } from "./layout.ts";
	import type { OpenTabs } from "./tabs.svelte.ts";
	import type { tabCard } from "./tab-card.ts";

	let {
		panes,
		tabs,
		base,
		value,
		strip,
		phone,
		dragging,
		canAdd,
		href,
		unread,
		card,
		onadd,
		onclose,
		oncloseothers,
		menuButton,
		end: stripEnd,
		banners,
		work,
	}: {
		panes: PaneLayout | null;
		tabs: OpenTabs | null;
		/** The workspace's address (`/<org>/w/<workspace>`). */
		base: string;
		/** The tab on screen. */
		value: string;
		/** Whether there are tabs at all: not while the workspace is set up, nor in a pane's frame. */
		strip: boolean;
		phone: boolean;
		dragging: boolean;
		canAdd: boolean;
		/** The address on screen, for "Open in a window". */
		href: string;
		unread: (key: string) => true | undefined;
		card: (key: string) => ReturnType<typeof tabCard> | null;
		onadd: () => void;
		onclose: (key: string) => void;
		oncloseothers: (key: string) => void;
		/** Menu (the sidebar as a drawer), at the start of the first strip. */
		menuButton: Snippet;
		/** Who is here and Runners, at the end of the top right strip. */
		end: Snippet;
		banners: Snippet;
		/** The page on screen, in the focused pane. */
		work: Snippet<[string]>;
	} = $props();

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
			...(paneId === firstPane ? [{ value: "home", label: "Home", icon: "home" as const, href: focused ? base : undefined }] : []),
			...leaf.tabs.flatMap((key) => {
				const tab = byKey.get(key);
				return tab ? [{ value: tab.key, label: tab.label, icon: tab.icon, ref: tab.ref, closable: !tab.pinned, pinned: tab.pinned, preview: tab.preview, unread: unread(tab.key), href: focused ? `${base}${tab.href}` : undefined }] : [];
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
	const tabItems = $derived<TabsItem[]>([
		// Home is always the first tab: its icon, never closed.
		{ value: "home", label: "Home", icon: "home" as const, href: base },
		...(tabs?.tabs ?? []).map((tab) => ({ value: tab.key, label: tab.label, icon: tab.icon, ref: tab.ref, closable: !tab.pinned, pinned: tab.pinned, preview: tab.preview, unread: unread(tab.key), href: `${base}${tab.href}` })),
	]);
	/** A tab's menu (a right-click): Pin or Unpin, Close, Close others. */
	let tabMenu = $state.raw<{ key: string; anchor: HTMLElement; point?: MenuPoint } | null>(null); // ui-state: the menu that is open
	function openTabMenu(key: string, event: MouseEvent) {
		if (key === "home") return;
		const at = contextMenuAt(event);
		if (!at) return;
		tabMenu = { key, anchor: event.currentTarget as HTMLElement, point: at.point };
	}
</script>

{#snippet tabCardOf(item: TabsItem)}
	{@const view = card(item.value)}
	{#if view}<TabCard {...view} />{/if}
{/snippet}

{#if strip && panes?.shown}
	{@const system = panes}
	{@render banners()}
	<PaneGrid tree={system.tree} {dragging} onresize={(split, index, share) => system.resize(split, index, share)} onresizeend={() => system.flush()}>
		{#snippet pane(id)}
			{@const leaf = system.panes.find((at) => at.id === id)}
			{@const focused = id === system.focused}
			<PaneTabs pane={id} {focused} canSplit={system.canSplit(id)} canClose zoom={system.zoomOf(id)} onsplit={(side) => system.splitActive(id, side)} onmove={() => system.splitActive(id, "right")} onzoom={(direction) => system.zoom(id, direction)} onreload={() => system.reload(id)} onwindow={() => system.openWindow(id)} oncloseothers={leaf?.active ? () => system.closeOthers(id, leaf.active!) : undefined} onclosepane={() => system.close(id)} onreset={() => system.reset()} onfocus={(event) => pressPane(id, event)}>
				{#if id === firstPane}{@render menuButton()}{/if}
				<Tabs items={paneItems(id)} value={focused ? value : (leaf?.active ?? "home")} variant="strip" label="Tabs of this pane" class="min-w-0 flex-1 border-b-0" onchange={focused ? undefined : (key) => (key === "home" ? system.focus(id, null) : system.show(id, key))} {onclose} onmove={(from, to) => system.moveTo(from, id, to)} onpin={(key, on) => tabs?.pin(key, on)} onmenu={openTabMenu} card={tabCardOf} onadd={id === firstPane && canAdd ? () => onadd() : undefined} data-pane-tabs={id} />
				{#snippet end()}{#if id === topRightPane}{@render stripEnd()}{/if}{/snippet}
			</PaneTabs>
			{#if focused}
				{@render work(id)}
			{:else}
				{@const label = tabs?.tabs.find((tab) => tab.key === leaf?.active)?.label ?? "Home"}
				{@const zoom = system.zoomOf(id)}
				<div class="relative flex min-h-0 min-w-0 flex-1 bg-bg" data-pane-body>
					{#key system.reloads[id] ?? 0}
						<iframe name={SPLIT_FRAME} title={label} src={leaf ? system.srcOf(leaf) : base} class={["size-full border-0", (dragging || system.resizing) && "pointer-events-none"]} style={zoom !== 100 ? `zoom:${zoom / 100}` : undefined} data-split-frame={id}></iframe>
					{/key}
				</div>
			{/if}
		{/snippet}
	</PaneGrid>
{:else}
	{#if strip}
		<!-- The tabs: Menu (the sidebar as a drawer, on a narrow window or a phone, or hidden by ⌘B), Home, the open pages, +. -->
		{@const one = panes?.focused ?? "p1"}
		{#if panes && !phone}
			{@const system = panes}
			<!-- One pane: its strip has the pane's zoom and ⋯ too (Split right / down make the second pane). -->
			<PaneTabs pane={one} canSplit={(tabs?.tabs.length ?? 0) > 1 && !!tabs?.active} zoom={system.zoomOf(one)} onsplit={(side) => tabs?.active && system.splitWith(one, side, { key: tabs.active })} onmove={() => tabs?.active && system.splitWith(one, "right", { key: tabs.active })} onzoom={(direction) => system.zoom(one, direction)} onreload={() => system.reload(one)} onwindow={() => window.open(href, "_blank", "noopener,popup,width=1100,height=800")} oncloseothers={tabs?.active ? () => oncloseothers(tabs!.active!) : undefined}>
				{@render menuButton()}
				<Tabs items={tabItems} {value} variant="strip" label="Open tabs" class="min-w-0 flex-1 border-b-0" {onclose} onmove={(from, to) => tabs?.move(from, to)} onpin={(key, on) => tabs?.pin(key, on)} onmenu={openTabMenu} card={tabCardOf} onadd={canAdd ? () => onadd() : undefined} />
				{#snippet end()}{@render stripEnd()}{/snippet}
			</PaneTabs>
		{:else}
			<div class="flex flex-none items-stretch border-b border-line bg-bg-subtle" data-tab-strip>
				{@render menuButton()}
				<Tabs items={tabItems} {value} variant="strip" label="Open tabs" class="min-w-0 flex-1 border-b-0" {onclose} onmove={(from, to) => tabs?.move(from, to)} onpin={(key, on) => tabs?.pin(key, on)} onmenu={openTabMenu} card={tabCardOf} onadd={canAdd ? () => onadd() : undefined} />
				{@render stripEnd()}
			</div>
		{/if}
	{/if}
	{@render banners()}
	{@render work(panes?.focused ?? "p1")}
{/if}
{#if tabMenu}
	{@const open = tabs?.tabs.find((tab) => tab.key === tabMenu?.key)}
	{@const inPane = open && panes ? paneOfTab(panes.tree, open.key) : null}
	{@const canSplit = !!inPane && inPane.tabs.length > 1 && !phone && (panes?.panes.length ?? 0) < MAX_PANES}
	{#if open}
		<Menu anchor={tabMenu.anchor} point={tabMenu.point} placement="bottom-start" width={220} label={`Tab ${open.label}`} data={{ "data-tab-menu": open.key }} onclose={() => (tabMenu = null)}>
			<MenuItem onselect={() => tabs?.pin(open.key, !open.pinned)}>{#snippet leading()}<Icon name="pin" size={16} class="flex-none text-(--text-2)" />{/snippet}{open.pinned ? "Unpin tab" : "Pin tab"}</MenuItem>
			{#if !open.pinned}<MenuItem onselect={() => onclose(open.key)}>{#snippet leading()}<Icon name="x" size={16} class="flex-none text-(--text-2)" />{/snippet}Close</MenuItem>{/if}
			<MenuItem onselect={() => oncloseothers(open.key)}>Close others</MenuItem>
			{#if canSplit && inPane}
				<MenuItem icon="columns-2" onselect={() => panes?.splitWith(inPane.id, "right", { key: open.key })}>Split right</MenuItem>
				<MenuItem icon="rows-2" onselect={() => panes?.splitWith(inPane.id, "bottom", { key: open.key })}>Split down</MenuItem>
			{/if}
		</Menu>
	{/if}
{/if}
