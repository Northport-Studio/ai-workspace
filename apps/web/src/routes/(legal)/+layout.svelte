<script lang="ts">
	import SiteHeader from "#lib/marketing/SiteHeader.svelte";
	import SiteFooter from "#lib/marketing/SiteFooter.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";

	let { children } = $props();
</script>

<!-- The legal pages read like a docs article: the same type, measure and headings (lib/docs/prose.css). -->
<div class="min-h-dvh bg-bg text-fg">
	<SiteHeader />
	<div class="mx-auto box-content max-w-[1080px] px-4 md:px-8">
		<main class="legal mx-auto max-w-[72ch] pb-20 pt-10 md:pt-16">
			{@render children()}
		</main>
	</div>
	<SiteFooter theme={appearance.theme} ontheme={(theme) => appearance.setTheme(theme)} />
</div>

<style>
	.legal :global(h1) {
		margin: 0 0 12px;
		font-size: 2rem;
		line-height: 2.5rem;
		font-weight: 700;
	}
	.legal :global(.meta) {
		margin: 0 0 32px;
		font-size: 0.875rem;
		color: var(--text-muted);
	}
	.legal :global(.summary) {
		margin: 0 0 24px;
		border: 1px solid var(--line);
		border-radius: var(--radius-panel);
		background: var(--surface);
		padding: 16px 20px;
	}
	.legal :global(.summary p:last-child),
	.legal :global(.summary ul:last-child) {
		margin-bottom: 0;
	}
</style>
