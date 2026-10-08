<script lang="ts" module>
	export interface NavLink {
		label: string;
		href: string;
	}
</script>

<script lang="ts">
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
	}

	let { links, signInHref, startHref, startLabel = "Get started", signedIn = false, homeHref = "/", scrolled = false }: Props = $props();
</script>

<!--
	Sticks to the top of the page. The bar spans the window, the navigation inside it keeps the 1180px column of the
	public pages, so it must be mounted outside that column. Anchors below it need 68px more scroll margin.
-->
<header
	class="sticky top-0 z-40 border-b transition-colors duration-150 {scrolled ? 'border-line-faint bg-bg-deep' : 'border-transparent'}"
	data-scrolled={scrolled ? "" : undefined}
>
<nav aria-label="Main" class="mx-auto box-content flex h-[68px] max-w-[1180px] items-center gap-[28px] whitespace-nowrap px-[20px] min-[480px]:px-[28px]">
	<Logo href={homeHref} />
	<div class="hidden min-w-0 gap-[22px] text-[13.5px] min-[760px]:flex">
		{#each links as link (link.href + link.label)}
			<a href={link.href} class="text-fg-3 transition-colors duration-100 hover:text-fg">{link.label}</a>
		{/each}
	</div>
	<div class="flex-1"></div>
	{#if !signedIn}
		<a href={signInHref} class="text-[13.5px] text-fg-2 transition-colors duration-100 hover:text-fg">Sign in</a>
	{/if}
	<a href={startHref} class="rounded-[9px] bg-accent px-[15px] py-[9px] text-[13.5px] font-semibold text-white transition-[filter] duration-100 hover:brightness-110">
		{signedIn ? "Open app" : startLabel}
	</a>
</nav>
</header>
