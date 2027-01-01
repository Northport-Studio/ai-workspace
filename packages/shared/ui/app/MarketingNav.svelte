<script lang="ts" module>
	export interface NavLink {
		label: string;
		href: string;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Logo from "../Logo.svelte";

	interface Props {
		links: NavLink[];
		signInHref: string;
		/** Target of Get started, or of Open app when signed in. */
		startHref: string;
		/** The start button's label while signed out. */
		startLabel?: string;
		/** Replaces Sign in / Get started with a single Open app button. */
		signedIn?: boolean;
		homeHref?: string;
		/** The page has moved under the bar: it gets the page background and a bottom border. */
		scrolled?: boolean;
		/** On a phone the links and both calls to action fold into "Menu": its panel is open. */
		menuOpen?: boolean;
		onmenu?: (open: boolean) => void;
	}

	let { links, signInHref, startHref, startLabel = "Get started", signedIn = false, homeHref = "/", scrolled = false, menuOpen = false, onmenu = () => {} }: Props = $props();

	const uid = $props.id();
	const startText = $derived(signedIn ? "Open the app" : startLabel);
	const action = "flex items-center justify-center rounded-(--r-2) border border-line-strong bg-(--panel) px-4 text-(length:--text-md)/(--lh) font-medium text-fg no-underline transition-colors duration-150 hover:bg-(--hover)";
</script>

<!-- The public pages' bar, on stone: the mark, a few links, Sign in and "Join early access" (outlined: the page's own call to
     action is the one lichen button in view). It scrolls with the page. On a phone they fold into a labelled "Menu". -->
<header class="frame-stone relative z-30 border-b border-line bg-bg" data-scrolled={scrolled ? "" : undefined} data-marketing-nav>
	<nav aria-label="Main" class="mx-auto box-content flex h-16 max-w-[1080px] items-center gap-4 whitespace-nowrap px-4 md:px-8">
		<Logo href={homeHref} label="Yard home" />
		<div class="hidden min-w-0 gap-1 sm:flex">
			{#each links as link (link.href + link.label)}
				<a href={link.href} class="flex h-10 items-center rounded-(--r-2) px-3 text-(length:--text-md)/(--lh) font-medium text-fg no-underline transition-colors duration-150 hover:bg-(--hover)">{link.label}</a>
			{/each}
		</div>
		<div class="flex-1"></div>
		{#if !signedIn}
			<a href={signInHref} class="{action} h-10 max-sm:hidden">Sign in</a>
		{/if}
		<a href={startHref} class="{action} h-10 max-sm:hidden">{startText}</a>
		<button
			type="button"
			class="inline-flex h-11 items-center gap-2 rounded-(--r-2) border border-line-strong px-3 text-(length:--text-md)/(--lh) font-medium text-fg sm:hidden {menuOpen ? 'bg-(--press)' : 'bg-(--panel) hover:bg-(--hover)'}"
			aria-expanded={menuOpen}
			aria-controls={menuOpen ? `${uid}-menu` : undefined}
			data-site-menu
			onclick={() => onmenu(!menuOpen)}
		>
			<Icon name="menu" size={16} />Menu
		</button>
	</nav>
	{#if menuOpen}
	<div id="{uid}-menu" class="flex flex-col gap-4 border-t border-line px-4 pb-6 pt-2 sm:hidden" data-site-menu-panel>
		<nav aria-label="Site" class="flex flex-col">
			{#each links as link (link.href + link.label)}
				<a href={link.href} class="flex min-h-11 items-center rounded-(--r-2) px-3 text-reading text-fg no-underline hover:bg-(--hover)" onclick={() => onmenu(false)}>{link.label}</a>
			{/each}
		</nav>
		<div class="flex flex-col gap-2">
			{#if !signedIn}<a href={signInHref} class="{action} min-h-11">Sign in</a>{/if}
			<a href={startHref} class="{action} min-h-11">{startText}</a>
		</div>
	</div>
	{/if}
</header>
