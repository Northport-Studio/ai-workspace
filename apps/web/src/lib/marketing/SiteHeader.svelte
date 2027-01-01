<script lang="ts">
	/*
	 * The bar of the public pages (O40): Pane's `.p-site-nav` with the Yard mark, Product (the mega menu), Resources,
	 * the plain links, the theme switch, Sign in and Download. Below 1100px the links fold into the menu button, which
	 * opens the phone sheet (PhoneMenu). Menus open on click, Enter, Space or ↓; Esc closes them and focus goes back.
	 */
	import { Icon } from "@yard/shared/ui";
	import { YARD_MARK as mark } from "#lib/site/mark.ts";
	import type { Theme } from "#lib/state/appearance.svelte.ts";
	import { CHANGES, YARD_MINOR, YARD_VERSION } from "#lib/site/changelog-source.ts";
	import { focusFirstItem, onMenuKey } from "#lib/site/menu-keys.ts";
	import { statusLine, type StatusLine } from "#lib/site/status-strip.svelte.ts";
	import "#lib/site/site.css";
	import { DOWNLOAD, NAV_LINKS, PRODUCT_MENU, RESOURCES_MENU, SIGN_IN } from "./content.ts";
	import MegaMenu from "./MegaMenu.svelte";
	import PhoneMenu from "./PhoneMenu.svelte";

	interface Props {
		signedIn?: boolean;
		/** The page's path, to mark its link as current. */
		current?: string;
		theme?: Theme;
		ontheme?: (theme: Theme) => void;
		/** The status line for the mega menu's foot and Resources → Status. */
		status?: StatusLine;
		/** The page's hero has its own Download (the home page): the bar's is a plain button, so a view has one primary. */
		heroDownload?: boolean;
	}

	let { signedIn = false, current = "", theme, ontheme, status = statusLine(null), heroDownload = false }: Props = $props();

	type MenuId = "product" | "resources";
	let open = $state<MenuId | null>(null); // ui-state: which of the bar's menus is open
	let phoneOpen = $state(false); // ui-state: the phone menu sheet is open
	let menuLeft = $state(0); // ui-state: where the open menu sits, from its button
	let productButton = $state<HTMLButtonElement>(); // ui-state: the Product button, to give focus back
	let resourcesButton = $state<HTMLButtonElement>(); // ui-state: the Resources button, to give focus back
	let resourcesMenu = $state<HTMLElement>(); // ui-state: the Resources menu element, to move focus in it

	const highlight = CHANGES.find((entry) => entry.area !== "Smaller, cleaner, faster") ?? CHANGES[0];
	const feature = { version: YARD_MINOR, title: highlight?.area ?? "What's new", body: highlight?.title ?? "See what changed in the latest release.", href: "/#whats-new" };
	const resources = $derived(RESOURCES_MENU.map((item) => (item.label === "Changelog" ? { ...item, meta: YARD_VERSION } : item.label === "Status" ? { ...item, href: status.href, meta: status.tone === "muted" ? undefined : status.label } : item)));

	function toggle(id: MenuId, button: HTMLButtonElement | undefined) {
		if (open === id) return close(false);
		const rect = button?.getBoundingClientRect();
		if (id === "product") {
			const width = Math.min(1040, window.innerWidth - 16);
			menuLeft = Math.max(8, Math.min(rect?.left ?? 8, window.innerWidth - width - 8));
		} else menuLeft = Math.max(8, Math.min(rect?.left ?? 8, window.innerWidth - 270));
		open = id;
	}

	function close(refocus: boolean) {
		const was = open;
		open = null;
		if (refocus) (was === "product" ? productButton : resourcesButton)?.focus();
	}

	function onButtonKey(event: KeyboardEvent, id: MenuId, button: HTMLButtonElement | undefined) {
		if (event.key === "ArrowDown" && open !== id) {
			event.preventDefault();
			toggle(id, button);
		}
	}

	$effect(() => {
		if (open === "resources") focusFirstItem(resourcesMenu);
	});

	function onWindowClick(event: MouseEvent) {
		if (!open) return;
		const target = event.target as Element | null;
		if (target?.closest("[data-site-mega], [data-site-resources], [data-site-menu-button]")) return;
		open = null;
	}

	function onWindowKey(event: KeyboardEvent) {
		if (event.key === "Escape" && phoneOpen) phoneOpen = false;
	}

	const nextTheme = $derived<Theme>(theme === "dark" ? "light" : theme === "light" ? "dark" : "dark");
</script>

<svelte:window onclick={onWindowClick} onkeydown={onWindowKey} onresize={() => (open = null)} />

<!-- Mount it outside the page column: its border spans the window. -->
<header class="p-site-nav" data-site-nav>
	<div class="p-site-wrap">
		<a class="p-site-brand" href="/"><span class="p-appmark"><img src={mark} alt="" width="24" height="24" /></span>Yard</a>
		<nav class="p-site-links" aria-label="Main">
			<button bind:this={productButton} type="button" class="p-site-link" aria-haspopup="menu" aria-expanded={open === "product"} aria-controls="site-product" data-site-menu-button onclick={() => toggle("product", productButton)} onkeydown={(event) => onButtonKey(event, "product", productButton)}>Product<Icon name="chevron-down" class="p-i" /></button>
			<button bind:this={resourcesButton} type="button" class="p-site-link" aria-haspopup="menu" aria-expanded={open === "resources"} aria-controls="site-resources" data-site-menu-button onclick={() => toggle("resources", resourcesButton)} onkeydown={(event) => onButtonKey(event, "resources", resourcesButton)}>Resources<Icon name="chevron-down" class="p-i" /></button>
			{#each NAV_LINKS as link (link.label)}
				<a class="p-site-link" href={link.href} aria-current={current === link.href ? "page" : undefined}>{link.label}</a>
			{/each}
		</nav>
		<div class="p-site-nav-end">
			{#if ontheme}
				<button type="button" class="p-ib site-wide" aria-label="Switch to {nextTheme} theme" title="Switch theme" onclick={() => ontheme(nextTheme)} data-theme-toggle><Icon name="contrast" class="p-i" /></button>
			{/if}
			{#if signedIn}
				<a class="p-btn lg ghost site-signin" href="/app">Open the app</a>
			{:else}
				<a class="p-btn lg ghost site-signin" href={SIGN_IN.href}>{SIGN_IN.label}</a>
			{/if}
			<a class={["p-btn lg", !heroDownload && "primary"]} href={DOWNLOAD.href}><Icon name="download" class="p-i" />{DOWNLOAD.label}</a>
			<button type="button" class="p-ib site-menu-btn" aria-label="Menu" aria-expanded={phoneOpen} onclick={() => (phoneOpen = true)} data-phone-menu-button><Icon name="menu" class="p-i" /></button>
		</div>
	</div>
</header>

<MegaMenu id="site-product" open={open === "product"} columns={PRODUCT_MENU} {feature} {status} left={menuLeft} onclose={close} />

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div bind:this={resourcesMenu} id="site-resources" class={["p-menu wide site-menu-pos", open === "resources" && "is-open"]} style:top="54px" style:left="{menuLeft}px" role="menu" aria-label="Resources" tabindex="-1" onkeydown={(event) => resourcesMenu && onMenuKey(event, resourcesMenu, close)} data-site-resources>
	{#each resources as item (item.label)}
		<a class="p-mi" role="menuitem" tabindex="-1" href={item.href} onclick={() => close(false)}><Icon name={item.icon} class="p-i" />{item.label}{#if item.meta}<span class="p-mi-meta">{item.meta}</span>{/if}</a>
	{/each}
</div>

<PhoneMenu open={phoneOpen} product={PRODUCT_MENU} resources={resources} links={NAV_LINKS} version={YARD_VERSION} signIn={signedIn ? { label: "Open the app", href: "/app" } : SIGN_IN} download={DOWNLOAD} {mark} {status} ontheme={ontheme ? () => ontheme(nextTheme) : undefined} onclose={() => (phoneOpen = false)} />
