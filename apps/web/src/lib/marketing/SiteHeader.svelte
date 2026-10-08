<script lang="ts">
	import { MarketingNav } from "@yard/shared/ui";
	import { NAV_LINKS, WAITLIST_CTA } from "./content.ts";

	interface Props {
		signedIn?: boolean;
	}

	let { signedIn = false }: Props = $props();

	let scrollY = $state(0);
</script>

<svelte:window bind:scrollY />

<!-- The sticky bar of the public pages. Mount it outside the 1180px column: its background spans the window. -->
<MarketingNav links={NAV_LINKS} signInHref="/signin" startHref={signedIn ? "/app" : WAITLIST_CTA.href} startLabel={WAITLIST_CTA.navLabel} {signedIn} scrolled={scrollY > 0} />
