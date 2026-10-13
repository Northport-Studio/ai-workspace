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

<!-- The public pages' bar, on stone: the logo, a few links, Sign in and "Join early access" (bordered: the page's own call to action is the one accent button in view). It scrolls with the page. -->
<header class="frame-stone bg-bg" data-scrolled={scrolled ? "" : undefined}>
	<nav aria-label="Main" class="mx-auto box-content flex h-16 max-w-[1080px] items-center gap-6 whitespace-nowrap px-4 md:px-8">
		<Logo href={homeHref} />
		<div class="hidden min-w-0 gap-1 sm:flex">
			{#each links as link (link.href + link.label)}
				<a href={link.href} class="flex h-10 items-center rounded-control px-3 text-body font-medium text-fg no-underline transition-colors duration-150 hover:bg-surface-hover">{link.label}</a>
			{/each}
		</div>
		<div class="flex-1"></div>
		{#if !signedIn}
			<a href={signInHref} class="flex h-10 items-center rounded-control px-3 text-body font-medium text-fg no-underline transition-colors duration-150 hover:bg-surface-hover">Sign in</a>
		{/if}
		<a href={startHref} class="flex h-11 items-center rounded-control border border-line-strong bg-surface px-4 text-body font-medium text-fg no-underline transition-colors duration-150 hover:bg-surface-hover max-sm:hidden">
			{signedIn ? "Open the app" : startLabel}
		</a>
	</nav>
</header>
