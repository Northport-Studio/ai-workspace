<script lang="ts">
	/*
	 * The shell on a phone (F46, O54, Pane's `.p-phone`): a top bar with Back (below an app's own page) or the sidebar
	 * button, the title and an action (search); Add to home screen while the browser offers it; the body; the tab bar
	 * (`PhoneTabBar.svelte`: Home, Inbox, Items, Chat, More); the floating button; and the More sheet. The bars step
	 * aside while the body scrolls down and while the keyboard is up (`phone.svelte.ts`). The sidebar opens as a
	 * drawer from the left. Every edge keeps clear of the notch and the home indicator (the safe areas). Stateless:
	 * `chrome` holds the bars' state and the install offer, the layout gives the rest.
	 *
	 * Below an app's own page (round 3's phone screens): Back names where it goes ("‹ Inbox"), the title is the page's
	 * (else the scope), and the bar ends in a compact Ask (`ask`, which takes the floating button's place there) and
	 * ⋯ (`onmenu`, the page's actions). Going from an app's list to one of its pages and back slides like Pane's push
	 * views (`.p-push` › `.p-view.list|detail`); with reduced motion it does not move.
	 */
	import type { Snippet } from "svelte";
	import { Icon, type IconName } from "@yard/shared/ui";
	import InstallPrompt from "./InstallPrompt.svelte";
	import MoreSheet from "./MoreSheet.svelte";
	import PhoneTabBar from "./PhoneTabBar.svelte";
	import type { MoreRow, PhoneChrome, PhoneTabLink } from "./phone.svelte.ts";

	interface Props {
		title: string;
		/** Under the title: the scope. */
		sub?: string;
		/** Where Back goes; null on an app's own page (the sidebar button is there instead). */
		back: string | null;
		/** What Back says: where it goes. The app's name (`title`) when not given. */
		backLabel?: string;
		/** Below an app's page: the page's own name (an item's key, a doc's title). The scope when not given. */
		pageTitle?: string;
		/** The tab bar, More excluded. */
		tabs: PhoneTabLink[];
		/** The tab that is current (`more` while a More place is open). */
		current: string | null;
		more: MoreRow[];
		chrome: PhoneChrome;
		/** The More sheet is open. */
		moreOpen: boolean;
		onmore: (open: boolean) => void;
		/** The sidebar drawer. */
		sidebarOpen: boolean;
		onsidebar: (open: boolean) => void;
		/** The top bar's action. */
		onsearch?: () => void;
		/** The floating button: what it does here. */
		fab?: { label: string; icon: IconName; run: () => void } | null;
		/** The compact Ask in the top bar below an app's page (the floating button steps aside there). */
		ask?: { label: string; icon: IconName; run: () => void } | null;
		/** ⋯ in the top bar below an app's page: the page's actions, from the button. */
		onmenu?: (anchor: HTMLElement) => void;

		/** Inside a catalog frame: the frame's box, not the window's. */
		contained?: boolean;
		/** None while the sidebar mod is off: no sidebar button, drawer or More row. */
		sidebar?: Snippet;
		children: Snippet;
	}

	let { title, sub, back, backLabel, pageTitle, tabs, current, more, chrome, moreOpen, onmore, sidebarOpen, onsidebar, onsearch, fab, ask, onmenu, contained = false, sidebar, children }: Props = $props();

	$effect(() => {
		if (typeof window === "undefined" || contained) return;
		const keyboard = chrome.watchKeyboard(window);
		const install = chrome.install.watch(window);
		return () => {
			keyboard();
			install();
		};
	});

	const inner = $derived(!!back);
	const backText = $derived(backLabel ?? title);
	const heading = $derived(inner ? (pageTitle ?? sub ?? "") : title);
	const headingSub = $derived(inner ? (pageTitle ? sub : undefined) : sub);
	/** Below a page with Ask in its bar the floating button steps aside; it stays on an app's list. */
	const fabShown = $derived(fab && !(inner && ask) ? fab : null);

	// The push views: the depth is the list (an app's own page) or a page under it. A change of depth slides the new
	// view in, from the right going in and from the left coming back; the first page drawn does not move.
	const depth = $derived(inner ? "detail" : "list");
	// ui-state: the view that slides in, set before the change is drawn; null while nothing moves
	let entering = $state<"list" | "detail" | null>(null);
	let drawn: "list" | "detail" | null = null;
	$effect.pre(() => {
		const now = depth;
		if (drawn !== null && drawn !== now) entering = now;
		drawn = now;
	});

	/** The page's scroller (the pane's body, else the view) moved: the bars follow it. Scroll events do not bubble. */
	function scrolled(event: Event) {
		const el = event.target as HTMLElement | null;
		if (!el || !(el.parentElement === event.currentTarget || el.hasAttribute?.("data-pane-body"))) return;
		chrome.scrolled(el.scrollTop);
	}
</script>

<div class={["p-phone", "phone", { contained, "hide-top": chrome.hideTop, "hide-tabs": chrome.hideTabs }]} data-shell="phone">
	<header class="p-topbar" data-tap-region="top bar">
		{#if back}
			<a class="p-back" href={back} aria-label="Back to {backText}"><Icon name="chevron-left" class="p-i" /><span class="back-label">{backText}</span></a>
		{:else if sidebar}
			<button type="button" class="p-ib" aria-label="Open the sidebar" aria-expanded={sidebarOpen} onclick={() => onsidebar(true)}><Icon name="panel-left" class="p-i" /></button>
		{:else}
			<span class="spacer"></span>
		{/if}
		<h1 class="p-topbar-title">{heading}{#if headingSub}<small>{headingSub}</small>{/if}</h1>
		{#if onsearch && !(inner && (ask || onmenu))}
			<button type="button" class="p-ib" aria-label="Search" onclick={onsearch}><Icon name="search" class="p-i" /></button>
		{:else if !inner || !(ask || onmenu)}
			<span class="spacer"></span>
		{/if}
		{#if inner && ask}
			<!-- Pane draws the compact label itself (`.p-topbar .p-ask::after`, "Ask", at 15px); the full name is the button's name. -->
			<button type="button" class="p-btn ghost p-ask" aria-label={ask.label} data-tip="Ask about what is on this page, with it attached" onclick={ask.run}><Icon name={ask.icon} class="p-i" /></button>
		{/if}
		{#if inner && onmenu}
			<button type="button" class="p-ib" aria-label="Actions" aria-haspopup="menu" onclick={(event) => onmenu(event.currentTarget)}><Icon name="ellipsis" class="p-i" /></button>
		{/if}
	</header>

	{#if chrome.install.visible && chrome.install.kind && !chrome.keyboard}
		<InstallPrompt kind={chrome.install.kind} busy={chrome.install.busy} oninstall={() => void chrome.install.install()} ondismiss={() => chrome.install.dismiss()} />
	{/if}

	<!-- With the floating button, the page's scroller ends its content above it, so its last card is never under the
	     button, while the page itself still runs down to the tab bar. -->
	<div class={["p-phone-body", "p-push", { "fab-clear": fabShown && !chrome.hideTabs, "show-detail": inner }]} data-mount="main" onscrollcapture={scrolled}>
		{#key depth}
			<div class={["p-view", depth, { entering: entering === depth }]} onanimationend={() => (entering = null)}>
				{@render children()}
			</div>
		{/key}
	</div>

	{#if fabShown}
		<button type="button" class="p-fab" aria-label={fabShown.label} data-tip={fabShown.label} onclick={fabShown.run}><Icon name={fabShown.icon} class="p-i" /></button>
	{/if}

	<PhoneTabBar {tabs} {current} {moreOpen} onmore={() => onmore(true)} />

	{#if sidebarOpen && sidebar}
		<button type="button" class="scrim" aria-label="Close the sidebar" onclick={() => onsidebar(false)}></button>
		<div class="drawer" data-tap-region="sidebar">{@render sidebar()}</div>
	{/if}
	{#if moreOpen}
		<MoreSheet rows={more} inline onclose={() => onmore(false)} onsidebar={sidebar ? () => onsidebar(true) : undefined} />
	{/if}
</div>

<style>
	.phone {
		height: 100dvh;
		/* A double tap does not zoom (no 300ms wait on a tap); a pinch still does (no-page-zoom.ts, WCAG 1.4.4). */
		touch-action: manipulation;
		-webkit-tap-highlight-color: transparent;
	}
	.phone.contained {
		height: 100%;
	}
	/* The notch and rounded corners: the top bar grows by the top inset, and keeps clear of the sides in landscape. */
	.p-topbar {
		height: calc(48px + env(safe-area-inset-top, 0px));
		padding-top: env(safe-area-inset-top, 0px);
		padding-left: max(6px, env(safe-area-inset-left, 0px));
		padding-right: max(6px, env(safe-area-inset-right, 0px));
		transition:
			margin var(--t) var(--ease),
			transform var(--t) var(--ease);
	}
	.p-topbar-title {
		margin: 0;
	}
	.p-topbar .p-back,
	.p-topbar .p-ib,
	.p-topbar .p-ask {
		min-width: 44px;
		min-height: 44px;
	}
	/* Back names where it goes, but gives the title the room: a long app name is cut, not the title. */
	.p-topbar .p-back {
		flex: none;
		max-width: 38%;
	}
	.back-label {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.hide-top .p-topbar {
		margin-top: calc(-48px - env(safe-area-inset-top, 0px));
	}
	/* One page at a time on a phone: the panes' document tabs and Split are the desktop's; the tab bar and Back move. */
	.phone :global([data-pane-strip]) {
		display: none;
	}
	.hide-tabs :global(.p-tabbar) {
		margin-bottom: -82px;
		transform: translateY(100%);
	}
	/* The button sits 14px to 66px above the tab bar (Pane's phone.css). The page runs down to the tab bar; its
	   scroller (the pane's body, else the view itself) ends its content 76px lower, so the last card clears it. */
	.fab-clear :global([data-pane-body]),
	.fab-clear .p-view:not(:has(:global([data-pane-body]))) {
		padding-bottom: 76px;
		scroll-padding-bottom: 76px;
	}
	.hide-tabs .p-fab {
		display: none;
	}
	.p-phone-body {
		padding-left: env(safe-area-inset-left, 0px);
		padding-right: env(safe-area-inset-right, 0px);
	}
	/* The views fill the body; a page without its own scroller scrolls in its view. */
	.p-phone-body > .p-view {
		overflow: auto;
		left: env(safe-area-inset-left, 0px);
		right: env(safe-area-inset-right, 0px);
	}
	/* Only the view that came in moves (the other is gone): going in from the right, coming back from the left. */
	.p-view.detail.entering {
		animation: push-in 240ms var(--ease);
	}
	.p-view.list.entering {
		animation: pop-in 240ms var(--ease);
	}
	@keyframes push-in {
		from {
			transform: translateX(100%);
		}
	}
	@keyframes pop-in {
		from {
			transform: translateX(-28%);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.p-view.entering {
			animation: none;
		}
	}
	.p-fab {
		right: max(16px, calc(env(safe-area-inset-right, 0px) + 8px));
		bottom: calc(76px + env(safe-area-inset-bottom, 0px));
		border: 0;
	}
	/* Sheets drawn in the frame (More, Start work, a doc's ⋯) end above the home indicator. */
	.phone :global(.p-sheet) {
		padding-bottom: max(30px, calc(env(safe-area-inset-bottom, 0px) + 12px));
	}
	.spacer {
		width: 44px;
		flex: none;
	}
	.drawer {
		position: absolute;
		inset: 0 auto 0 0;
		width: min(86%, 320px);
		z-index: 71;
		display: flex;
		padding-top: env(safe-area-inset-top, 0px);
		padding-bottom: env(safe-area-inset-bottom, 0px);
		padding-left: env(safe-area-inset-left, 0px);
		background: var(--panel);
		box-shadow: var(--shadow-3);
	}
	.drawer :global(.p-sidebar) {
		flex: 1;
		height: 100%;
	}
	.scrim {
		position: absolute;
		inset: 0;
		z-index: 70;
		border: 0;
		padding: 0;
		background: var(--scrim);
	}
</style>
