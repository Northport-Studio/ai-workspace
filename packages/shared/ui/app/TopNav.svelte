<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Logo from "../Logo.svelte";

	interface Props {
		/** Where the logo goes: the organisation's home. */
		homeHref: string;
		/** Before the logo: the ☰ that opens a narrow window's sidebar as a drawer. */
		lead?: Snippet;
		/** Where you are: the organisation / workspace `ContextSwitcher`. */
		switchers: Snippet;
		/** After the switcher: status the page wants at hand. */
		status?: Snippet;
		/** Search, wide and in the middle of the bar. */
		search?: Snippet;
		/** The menus of the level you are on (`NavMenu`s): Runners, Settings. A workspace has none: its places are in its sidebar. */
		menus?: Snippet;
		/** The same places as plain links, for the "Menu" panel on a narrow window. Without links or menus (a workspace) there is no "Menu". */
		links?: { label: string; href: string; count?: number; current?: boolean }[];
		/** Search, notifications, the account; on workspace pages also who is here and Share. */
		actions: Snippet;
		/** The narrow window's "Menu" panel is open. */
		menuOpen?: boolean;
		onmenu?: (open: boolean) => void;
		/** Search, first in the phone's "Menu" panel (the bar has no room for it there). */
		onsearch?: () => void;
		/** Share, in the phone's "Menu" panel on workspace pages (the bar hides its Share button there). */
		onshare?: () => void;
		/** Send feedback, offered in the phone's "Menu" panel (the footer has no room for it there). */
		onfeedback?: () => void;
		/** More rows at the end of the "Menu" panel (on a phone: settings, notifications); `close` closes it. */
		rows?: Snippet<[close: () => void]>;
		/** A dot on the "Menu" button on a phone: something in the panel is unread. */
		menuDot?: boolean;
	}

	let { homeHref, lead, switchers, status, search, menus, links = [], actions, menuOpen = false, onmenu = () => {}, onsearch, onshare, onfeedback, rows, menuDot = false }: Props = $props();
	const uid = $props.id();
	const hasMenu = $derived(links.length > 0 || !!menus);
</script>

<!-- The same bar on organisation, workspace and admin pages; a bottom border separates it from the page under it. -->
<!-- On a phone its switchers and the Computers pill are at least 44px, so a thumb can hit them. -->
<!-- Its own width decides when the menus fold into "Menu" (48rem, the md breakpoint in the app), so a narrow bar never crowds them. -->
<header class="frame-stone @container relative z-40 flex h-14 flex-none items-center border-b border-line gap-1 bg-bg px-2 text-fg sm:gap-2 sm:px-3 max-md:[&_[data-runners-pill]]:h-11 max-md:[&_[data-org-switcher]]:min-w-11 max-md:[&_[data-org-switcher]]:min-h-11 max-md:[&_[data-context-switcher]]:min-w-11 max-md:[&_[data-context-switcher]]:min-h-11" data-top-nav data-no-clip="top bar" data-tap-region="top bar">
	{@render lead?.()}
	<Logo href={homeHref} markOnly size={24} label="Yard home" class="max-sm:hidden" />
	<nav aria-label="Where you are" class="flex min-w-0 flex-[0_1_auto] items-center gap-0.5">
		{@render switchers()}
	</nav>
	{@render status?.()}
	{#if menus}
		<span class="mx-1 hidden h-6 w-px flex-none bg-line @3xl:block" aria-hidden="true"></span>
		<!-- The menus keep their width; where the bar is narrow the switchers' names truncate instead, so nothing lies over search. -->
		<nav aria-label="Sections" class="hidden flex-[1_0_auto] items-center gap-0.5 @3xl:flex">
			{@render menus()}
		</nav>
		<div class="flex-1 @3xl:hidden"></div>
	{:else if search}
		<!-- Search in the middle: equal room on both sides of it, shrinking before anything else does. -->
		<div class="flex-1"></div>
		{@render search()}
		<div class="flex-1"></div>
	{:else}
		<div class="flex-1"></div>
	{/if}
	{#if hasMenu}
	<button
		type="button"
		class={cx("relative inline-flex h-10 flex-none items-center gap-2 rounded-(--r-2) border border-line-strong px-3 text-(length:--text-md)/(--lh) text-fg max-sm:h-11 max-sm:px-2.5 @3xl:hidden", menuOpen ? "bg-(--press)" : "bg-(--panel) hover:bg-(--hover)")}
		aria-expanded={menuOpen}
		aria-controls={menuOpen ? `${uid}-menu` : undefined}
		data-top-nav-menu
		onclick={() => onmenu(!menuOpen)}
	>
		<Icon name="menu" size={16} />Menu
		{#if menuDot}<span class="absolute right-[3px] top-[3px] size-2 rounded-full bg-accent sm:hidden" aria-label="Unread notifications" data-menu-dot></span>{/if}
	</button>
	{/if}
	{#if search && menus}{@render search()}{/if}
	<div class="flex flex-none items-center gap-1 sm:gap-2">
		{@render actions()}
	</div>
	{#if menuOpen && hasMenu}
		<nav id="{uid}-menu" aria-label="Sections" class="absolute inset-x-0 top-full z-50 flex flex-col gap-1 border-b border-line bg-(--panel) p-2 shadow-overlay @3xl:hidden">
			{#if onsearch}
				<button type="button" class="flex h-11 items-center gap-2 rounded-(--r-2) border-none bg-transparent px-3 text-left text-(length:--text-md)/(--lh) text-fg hover:bg-(--hover) sm:hidden" onclick={() => (onmenu(false), onsearch())}>
					<Icon name="search" size={16} class="text-(--text-2)" />Search
				</button>
			{/if}
			{#if onshare}
				<button type="button" class="flex h-11 items-center gap-2 rounded-(--r-2) border-none bg-transparent px-3 text-left text-(length:--text-md)/(--lh) text-fg hover:bg-(--hover) sm:hidden" data-top-nav-share onclick={() => (onmenu(false), onshare())}>
					<Icon name="users" size={16} class="text-(--text-2)" />Invite
				</button>
			{/if}
			{#if onfeedback}
				<button type="button" class="flex h-11 items-center gap-2 rounded-(--r-2) border-none bg-transparent px-3 text-left text-(length:--text-md)/(--lh) text-fg hover:bg-(--hover) sm:hidden" data-top-nav-feedback onclick={() => (onmenu(false), onfeedback())}>
					<Icon name="megaphone" size={16} class="text-(--text-2)" />Send feedback
				</button>
			{/if}
			{#each links as link (link.href)}
				<a
					href={link.href}
					class={cx("flex h-11 items-center gap-2 rounded-(--r-2) px-3 text-(length:--text-md)/(--lh) no-underline", link.current ? "bg-accent font-semibold text-accent-contrast" : "text-fg hover:bg-(--hover)")}
					aria-current={link.current ? "page" : undefined}
					onclick={() => onmenu(false)}
				>
					<span class="flex-1">{link.label}</span>
					{#if link.count !== undefined}<span class={cx("text-(length:--text-sm)/(--lh)", link.current ? "text-accent-contrast" : "text-(--text-2)")}>{link.count}</span>{/if}
				</a>
			{/each}
			{#if rows}
				<span class="my-1 h-px flex-none bg-line sm:hidden" aria-hidden="true"></span>
				{@render rows(() => onmenu(false))}
			{/if}
		</nav>
	{/if}
</header>
