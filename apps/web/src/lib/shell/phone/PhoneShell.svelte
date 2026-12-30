<script lang="ts">
	/*
	 * The shell on a phone (F46, O54, Pane's `.p-phone`): a top bar with Back (below an app's own page) or the sidebar
	 * button, the title and an action (search); Add to home screen while the browser offers it; the body; the tab bar
	 * (`PhoneTabBar.svelte`: Home, Inbox, Items, Chat, More); the floating button; and the More sheet. The bars step
	 * aside while the body scrolls down and while the keyboard is up (`phone.svelte.ts`). The sidebar opens as a
	 * drawer from the left. Every edge keeps clear of the notch and the home indicator (the safe areas). Stateless:
	 * `chrome` holds the bars' state and the install offer, the layout gives the rest.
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

		/** Inside a catalog frame: the frame's box, not the window's. */
		contained?: boolean;
		/** None while the sidebar mod is off: no sidebar button, drawer or More row. */
		sidebar?: Snippet;
		children: Snippet;
	}

	let { title, sub, back, tabs, current, more, chrome, moreOpen, onmore, sidebarOpen, onsidebar, onsearch, fab, contained = false, sidebar, children }: Props = $props();

	$effect(() => {
		if (typeof window === "undefined" || contained) return;
		const keyboard = chrome.watchKeyboard(window);
		const install = chrome.install.watch(window);
		return () => {
			keyboard();
			install();
		};
	});
</script>

<div class={["p-phone", "phone", { contained, "hide-top": chrome.hideTop, "hide-tabs": chrome.hideTabs }]} data-shell="phone">
	<header class="p-topbar" data-tap-region="top bar">
		{#if back}
			<a class="p-back" href={back} aria-label="Back"><Icon name="chevron-left" class="p-i" />Back</a>
		{:else if sidebar}
			<button type="button" class="p-ib" aria-label="Open the sidebar" aria-expanded={sidebarOpen} onclick={() => onsidebar(true)}><Icon name="panel-left" class="p-i" /></button>
		{:else}
			<span class="spacer"></span>
		{/if}
		<h1 class="p-topbar-title">{title}{#if sub}<small>{sub}</small>{/if}</h1>
		{#if onsearch}
			<button type="button" class="p-ib" aria-label="Search" onclick={onsearch}><Icon name="search" class="p-i" /></button>
		{:else}
			<span class="spacer"></span>
		{/if}
	</header>

	{#if chrome.install.visible && chrome.install.kind && !chrome.keyboard}
		<InstallPrompt kind={chrome.install.kind} busy={chrome.install.busy} oninstall={() => void chrome.install.install()} ondismiss={() => chrome.install.dismiss()} />
	{/if}

	<!-- With the floating button, the page ends above it, so its last card is never under the button. -->
	<div class={["p-phone-body", { "fab-clear": fab && !chrome.hideTabs }]} data-mount="main" onscroll={(event) => chrome.scrolled(event.currentTarget.scrollTop)}>
		{@render children()}
	</div>

	{#if fab}
		<button type="button" class="p-fab" aria-label={fab.label} data-tip={fab.label} onclick={fab.run}><Icon name={fab.icon} class="p-i" /></button>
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
	.p-topbar .p-ib {
		min-width: 44px;
		min-height: 44px;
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
	/* The button sits 14px to 66px above the tab bar (Pane's phone.css): the body's end clears it. */
	.fab-clear {
		padding-bottom: 76px;
	}
	.hide-tabs .p-fab {
		display: none;
	}
	.p-phone-body {
		padding-left: env(safe-area-inset-left, 0px);
		padding-right: env(safe-area-inset-right, 0px);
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
