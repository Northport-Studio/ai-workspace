<script lang="ts">
	import { MarketingNav } from "@yard/shared/ui";
	import { NAV_LINKS, ACCESS_CTA } from "./content.ts";

	interface Props {
		signedIn?: boolean;
	}

	let { signedIn = false }: Props = $props();

	let scrollY = $state(0); // ui-state: the page's scroll position
	/** The phone's "Menu" panel. */
	let menuOpen = $state(false); // ui-state: the phone menu is open
</script>

<svelte:window bind:scrollY onkeydown={(event) => event.key === "Escape" && (menuOpen = false)} />

<!-- The bar of the public pages. Mount it outside the page column: its border spans the window. -->
<MarketingNav links={NAV_LINKS} signInHref="/signin" startHref={signedIn ? "/app" : ACCESS_CTA.href} startLabel={ACCESS_CTA.navLabel} {signedIn} scrolled={scrollY > 0} {menuOpen} onmenu={(open) => (menuOpen = open)} />
