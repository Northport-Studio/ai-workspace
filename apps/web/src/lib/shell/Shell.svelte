<script lang="ts" module>
	import type { IconName as ActionIcon } from "@yard/shared/ui";

	/** One of the page's actions, in the phone's ⋯ menu. */
	export interface PageAction {
		key: string;
		label: string;
		icon: ActionIcon;
		onpress: () => void;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { AppShell, Menu, MenuItem, Resize, StatusBar, StatusItem, type IconName } from "@yard/shared/ui";
	import { SIDEBAR } from "./frame.svelte.ts";
	import { pageOfPath, phoneMore, phoneTabs, placeById } from "./places.ts";
	import PhoneShell from "./phone/PhoneShell.svelte";
	import { backOf, moreRows, type PhoneTabLink } from "./phone/phone.svelte.ts";
	import Rail from "./Rail.svelte";
	import type { RailHover } from "./rail-hover.svelte.ts";
	import type { ShellState } from "./shell.svelte.ts";
	import Sidebar from "./Sidebar.svelte";

	/**
	 * The app shell (plan F36, Pane's `.p-shell`): rail, sidebar, main, the right panel, the status bar and the bottom
	 * panel. Wide windows dock the sidebar (resizable, Mod+\ folds it); under 1100px it is a flyout over the main area
	 * from the rail; on a phone the frame is Pane's phone shell (tabs, More, the sidebar as a drawer).
	 *
	 * Mount points: `rightPanel` is the right panel's slot (a column of its own); `panes` draws the main body (the pane
	 * area), else `children` is drawn there directly; `bottom` is the bottom panel's host, under the body; `status`
	 * adds to the status bar. `top` is the main area's top bar (F39), `statusBar` replaces the plain status bar (F41),
	 * and `overlays` is drawn over either frame, phone too (toasts, the right panel as a sheet).
	 */
	interface Props {
		shell: ShellState;
		pathname: string;
		children: Snippet;
		/** The main body as panes (`panes/PaneArea.svelte`), given what the page draws. */
		panes?: Snippet<[Snippet]>;
		/** The right panel's slot, and its width. */
		rightPanel?: Snippet;
		rightWidth?: number;
		/** The bottom panel's host (`bottom/BottomHost.svelte`). */
		bottom?: Snippet;
		/** More status bar items, on its right. */
		status?: Snippet;
		/** The main area's top bar (`TopBar.svelte`), over the body. Not on a phone: its own bar is drawn there. */
		top?: Snippet;
		/** The whole status bar (`StatusBar.svelte`), in place of the plain one. */
		statusBar?: Snippet;
		/** Drawn over the frame in every mode: toasts, sheets. */
		overlays?: Snippet;
		/** Inside a catalog frame: the height of its box, not the window's. */
		contained?: boolean;
		/** The phone top bar's search action. */
		onsearch?: () => void;
		/** The phone's floating button. */
		fab?: { label: string; icon: IconName; run: () => void } | null;
		/** The rail's hover cards (`rail-hover.svelte.ts`), and what each draws by app id. */
		railHover?: RailHover;
		railCard?: Snippet<[string]>;
		/** Runs a shell command, for the sidebar (its New, the org menu, the search field). */
		onrun?: (id: string) => void;
		/** A command's key as this machine writes it. */
		keysOf?: (id: string) => string | undefined;
		/** The org's computers online, for the sidebar's foot. */
		machines?: { online: number; total: number } | null;
		/**
		 * Below an app's page on a phone: the page's own name (its object's title, or what the page says through
		 * `pageChrome` `title`) and its actions, for the top bar's ⋯ (what the desktop's top bar shows as buttons).
		 */
		pageTitle?: string | null;
		pageActions?: readonly PageAction[];
	}

	let { shell, pathname, children, panes, rightPanel, rightWidth = 360, bottom, status, top, statusBar, overlays, contained = false, onsearch, fab = null, railHover, railCard, onrun, keysOf, machines = null, pageTitle = null, pageActions = [] }: Props = $props();

	const frame = $derived(shell.frame);
	const mode = $derived(frame.mode);
	// The sidebar is always on (spec D5): docked, as the flyout or as the phone's drawer.
	const sidebarOn = true;
	const docked = $derived(frame.sidebarDocked);
	const statusRow = $derived(frame.statusBar);

	// The phone (F46): its tabs, the More sheet's rows (places, then mods' phone rows), and Back below an app's page.
	const app = $derived(shell.app ?? "home");
	// A place's name, else the page's (Settings, Mods, Pinned, History); "Yard" only off the shell's pages.
	const title = $derived(placeById(shell.app ?? "")?.label ?? pageOfPath(pathname, shell.slug)?.label ?? placeById(app)?.label ?? "Yard");
	const tabs: PhoneTabLink[] = $derived(phoneTabs().map((p) => ({ id: p.id, label: p.label, icon: p.icon, href: shell.hrefOf(p.id), count: p.count ? shell.count(p.id) || undefined : undefined })));
	const more = $derived(moreRows(phoneMore(shell.frame.featuresOff), (id) => shell.hrefOf(id), shell.mods.phoneRows, app));
	const phoneCurrent = $derived(phoneTabs().some((p) => p.id === app) ? app : phoneMore().some((p) => p.id === app) ? "more" : null);
	// A settings section goes back to the settings list (the phone's one header: the page draws no back row of its own).
	const settingsPage = $derived(pageOfPath(pathname, shell.slug));
	const settingsBack = $derived(settingsPage?.id === "settings" && settingsPage.rest.length ? pathname.replace(/\/+$/, "").split("/").slice(0, -settingsPage.rest.length).join("/") : null);
	const back = $derived(settingsBack ?? (app === "home" ? null : backOf(pathname, shell.hrefOf(app).split("?")[0]!)));
	// ui-state: the phone's More sheet is open
	let moreOpen = $state(false);
	// ui-state: the ⋯ button the phone's page menu hangs off, while it is open
	let menuAt = $state<HTMLElement | null>(null);
	// Back below an app's page also leaves its menu.
	$effect(() => {
		void pathname;
		menuAt = null;
	});
	// Another page: the phone's bars come back.
	$effect(() => {
		void pathname;
		shell.phone.reset();
	});

	function keydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key === "\\") {
			event.preventDefault();
			frame.toggleSidebar();
		}
	}
</script>

<svelte:window onkeydown={keydown} />

{#snippet body()}
	{#if panes}{@render panes(children)}{:else}{@render children()}{/if}
{/snippet}

{#snippet sidebar(style?: string)}
	<Sidebar {shell} {pathname} {style} run={onrun} {keysOf} {machines} />
{/snippet}
{#snippet phoneSidebar()}<Sidebar {shell} {pathname} run={onrun} {keysOf} {machines} />{/snippet}

{#if mode === "phone"}
	<PhoneShell
		{title}
		sub={shell.currentScope.name}
		{back}
		pageTitle={pageTitle || undefined}
		onmenu={pageActions.length ? (anchor) => (menuAt = menuAt ? null : anchor) : undefined}
		{tabs}
		current={phoneCurrent}
		{more}
		chrome={shell.phone}
		{moreOpen}
		onmore={(open) => (moreOpen = open)}
		sidebarOpen={frame.flyout && sidebarOn}
		onsidebar={(open) => (frame.flyout = open && sidebarOn)}
		sidebar={sidebarOn ? phoneSidebar : undefined}
		{onsearch}
		{fab}
		ask={fab}
		{contained}
	>
		{@render body()}
	</PhoneShell>
	{#if menuAt && pageActions.length}
		<Menu anchor={menuAt} placement="bottom-end" label="Page actions" data={{ "data-phone-menu": "" }} onclose={() => (menuAt = null)}>
			{#each pageActions as action (action.key)}
				<MenuItem icon={action.icon} onselect={action.onpress}>{action.label}</MenuItem>
			{/each}
		</Menu>
	{/if}
{:else}
	{#snippet rail()}<Rail {shell} dense={contained} hover={railHover} card={railCard} />{/snippet}
	{#snippet dockedSidebar()}
		{@render sidebar()}
		<Resize class="side-resize" value={frame.sidebarWidth} min={SIDEBAR.min} max={SIDEBAR.max} label="Resize the sidebar" onChange={(px) => frame.setSidebarWidth(px)} onReset={() => frame.resetSidebarWidth()} />
	{/snippet}
	{#snippet rightColumn()}<div class="right" data-mount="right">{@render rightPanel?.()}</div>{/snippet}
	{#snippet statusRowBar()}
		{#if statusBar}
			{@render statusBar()}
		{:else}
			<StatusBar>
				<StatusItem icon="layout-dashboard" label={shell.currentScope.name} />
				{#if shell.count("runs")}<StatusItem icon="loader-circle" label="{shell.count('runs')} running" />{/if}
				{#snippet right()}
					{@render status?.()}
					{#if !docked && sidebarOn}<StatusItem icon="panel-left" label="Sidebar" onpress={() => frame.toggleSidebar()} />{/if}
				{/snippet}
			</StatusBar>
		{/if}
	{/snippet}
	{#snippet main()}
		<main class="p-main" data-mount="main">
			{@render top?.()}
			<div class="p-main-body" data-mount="panes">{@render body()}</div>
			{#if bottom}<div class="bottom" data-mount="bottom">{@render bottom()}</div>{/if}
			{#if !docked && frame.flyout && sidebarOn}
				<button type="button" class="scrim" aria-label="Close the sidebar" onclick={() => (frame.flyout = false)}></button>
				<div class="flyout">{@render sidebar(`width: ${frame.sidebarWidth}px`)}</div>
			{/if}
		</main>
	{/snippet}
	<AppShell
		{rail}
		sidebar={docked ? dockedSidebar : undefined}
		{main}
		agentPanel={rightPanel ? rightColumn : undefined}
		statusbar={statusRow ? statusRowBar : undefined}
		sidebarWidth={frame.sidebarWidth}
		agentWidth={rightWidth}
		{contained}
		data={{ "data-shell": mode }}
	/>
{/if}
{@render overlays?.()}

<style>
	:global(.side-resize) {
		grid-area: side;
		justify-self: end;
		height: 100%;
		z-index: 2;
		background: transparent;
	}
	.right {
		grid-area: agent;
		min-width: 0;
		min-height: 0;
		display: flex;
		flex-direction: column;
		border-left: 1px solid var(--line);
		background: var(--panel);
	}
	.bottom {
		flex: none;
		min-height: 0;
	}
	.flyout {
		position: absolute;
		inset: 0 auto 0 0;
		z-index: 30;
		display: flex;
		box-shadow: var(--shadow-3);
	}
	.flyout :global(.p-sidebar) {
		height: 100%;
	}
	.scrim {
		position: absolute;
		inset: 0;
		z-index: 29;
		border: 0;
		padding: 0;
		background: var(--scrim);
	}
</style>
