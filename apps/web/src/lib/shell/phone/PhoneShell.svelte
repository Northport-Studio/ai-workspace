<script lang="ts">
	/*
	 * The shell on a phone (F46, Pane's `.p-phone`): a top bar with Back (below an app's own page) or the sidebar
	 * button, the title and an action (search); the body; the tab bar (Home, Inbox, Items, Chat, More); the floating
	 * button; and the More sheet. The bars step aside while the body scrolls down and while the keyboard is up
	 * (`phone.svelte.ts`). The sidebar opens as a drawer from the left. Stateless: `chrome` holds the bars' state, the
	 * layout gives the rest.
	 */
	import type { Snippet } from "svelte";
	import { Icon, type IconName } from "@yard/shared/ui";
	import MoreSheet from "./MoreSheet.svelte";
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
		onclassic?: () => void;
		/** Inside a catalog frame: the frame's box, not the window's. */
		contained?: boolean;
		sidebar: Snippet;
		children: Snippet;
	}

	let { title, sub, back, tabs, current, more, chrome, moreOpen, onmore, sidebarOpen, onsidebar, onsearch, fab, onclassic, contained = false, sidebar, children }: Props = $props();

	$effect(() => {
		if (typeof window !== "undefined" && !contained) return chrome.watchKeyboard(window);
	});
</script>

<div class={["p-phone", "phone", { contained, "hide-top": chrome.hideTop, "hide-tabs": chrome.hideTabs }]} data-shell="phone">
	<header class="p-topbar" data-tap-region>
		{#if back}
			<a class="p-back" href={back} aria-label="Back"><Icon name="chevron-left" class="p-i" />Back</a>
		{:else}
			<button type="button" class="p-ib" aria-label="Open the sidebar" aria-expanded={sidebarOpen} onclick={() => onsidebar(true)}><Icon name="panel-left" class="p-i" /></button>
		{/if}
		<h1 class="p-topbar-title">{title}{#if sub}<small>{sub}</small>{/if}</h1>
		{#if onsearch}
			<button type="button" class="p-ib" aria-label="Search" onclick={onsearch}><Icon name="search" class="p-i" /></button>
		{:else}
			<span class="spacer"></span>
		{/if}
	</header>

	<div class="p-phone-body" data-mount="main" onscroll={(event) => chrome.scrolled(event.currentTarget.scrollTop)}>
		{@render children()}
	</div>

	{#if fab}
		<button type="button" class="p-fab" aria-label={fab.label} data-tip={fab.label} onclick={fab.run}><Icon name={fab.icon} class="p-i" /></button>
	{/if}

	<nav class="p-tabbar" aria-label="Apps" data-tap-region>
		{#each tabs as tab (tab.id)}
			<a class="p-tabbar-item" href={tab.href} aria-current={tab.id === current ? "page" : undefined}>
				<Icon name={tab.icon} class="p-i" />{tab.label}{#if tab.count}<span class="p-count">{tab.count}</span>{/if}
			</a>
		{/each}
		<button type="button" class={["p-tabbar-item", { "is-current": current === "more" }]} aria-expanded={moreOpen} aria-haspopup="dialog" onclick={() => onmore(true)}>
			<Icon name="ellipsis" class="p-i" />More
		</button>
	</nav>

	{#if sidebarOpen}
		<button type="button" class="scrim" aria-label="Close the sidebar" onclick={() => onsidebar(false)}></button>
		<div class="drawer" data-tap-region>{@render sidebar()}</div>
	{/if}
	{#if moreOpen}
		<MoreSheet rows={more} inline onclose={() => onmore(false)} onsidebar={() => onsidebar(true)} {onclassic} />
	{/if}
</div>

<style>
	.phone {
		height: 100dvh;
	}
	.phone.contained {
		height: 100%;
	}
	.p-topbar,
	.p-tabbar {
		transition:
			margin var(--t) var(--ease),
			transform var(--t) var(--ease);
	}
	.p-topbar-title {
		margin: 0;
	}
	.hide-top .p-topbar {
		margin-top: -48px;
	}
	.hide-tabs .p-tabbar {
		margin-bottom: -82px;
		transform: translateY(100%);
	}
	.hide-tabs .p-fab {
		display: none;
	}
	.p-tabbar {
		padding-bottom: max(6px, env(safe-area-inset-bottom, 0px));
		height: auto;
		min-height: 60px;
	}
	.p-tabbar-item {
		min-height: 48px;
		border: 0;
		background: transparent;
		font: inherit;
		text-decoration: none;
	}
	.p-fab {
		bottom: calc(76px + env(safe-area-inset-bottom, 0px));
		border: 0;
	}
	.spacer {
		width: 40px;
		flex: none;
	}
	.drawer {
		position: absolute;
		inset: 0 auto 0 0;
		width: min(86%, 320px);
		z-index: 71;
		display: flex;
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
