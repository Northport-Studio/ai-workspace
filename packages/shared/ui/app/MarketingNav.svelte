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
		/** Replaces Sign in / Get started with a single Open app button. */
		signedIn?: boolean;
		homeHref?: string;
	}

	let { links, signInHref, startHref, signedIn = false, homeHref = "/" }: Props = $props();
</script>

<nav aria-label="Main" class="flex h-[68px] items-center gap-[28px] whitespace-nowrap">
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
		{signedIn ? "Open app" : "Get started"}
	</a>
</nav>
