<script lang="ts">
	import { onMount } from "svelte";
	import { page } from "$app/state";
	import { SiteSession } from "#lib/site/site-session.svelte.ts";
	import SitePage from "#lib/site/SitePage.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";

	let { children } = $props();

	const site = new SiteSession();
	onMount(() => site.start());
</script>

<!-- The legal pages read like a docs article: Pane's `.p-site-article` type and headings, in one readable column. -->
<SitePage current={page.url.pathname} signedIn={site.signedIn} status={site.status.line} theme={appearance.theme} ontheme={(theme) => appearance.setTheme(theme)} page="legal">
	<div class="p-site-wrap">
		<div class="legal">{@render children()}</div>
	</div>
</SitePage>

<style>
	.legal {
		max-width: 760px;
		margin: 0 auto;
	}
	@media (max-width: 767.98px) {
		.legal :global(.p-site-article) {
			padding: 24px 0 64px;
		}
	}
</style>
