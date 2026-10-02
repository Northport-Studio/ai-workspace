<script lang="ts">
	import { MarketingNav } from "@yard/shared/ui";
	import { NAV_LINKS } from "#lib/marketing/content.ts";
	import SiteFooter from "#lib/marketing/SiteFooter.svelte";

	let { children } = $props();
</script>

<div class="min-h-screen bg-bg-deep text-fg">
	<div class="mx-auto box-content max-w-[1180px] px-[20px] min-[480px]:px-[28px]">
		<header><MarketingNav links={NAV_LINKS} signInHref="/signin" startHref="/signup" /></header>
		<main class="legal mx-auto max-w-[720px] pb-[72px] pt-[40px] md:pt-[64px]">
			{@render children()}
		</main>
		<SiteFooter />
	</div>
</div>

<style>
	.legal :global(h1) {
		margin: 0 0 8px;
		font-size: clamp(30px, 2vw + 22px, 42px);
		font-weight: 600;
		line-height: 1.1;
		letter-spacing: -0.03em;
	}
	.legal :global(.meta) {
		margin: 0 0 32px;
		font-size: 13px;
		color: var(--color-fg-5);
	}
	.legal :global(h2) {
		margin: 40px 0 10px;
		font-size: 19px;
		font-weight: 600;
		letter-spacing: -0.01em;
		scroll-margin-top: 24px;
	}
	.legal :global(h3) {
		margin: 22px 0 6px;
		font-size: 15px;
		font-weight: 600;
	}
	.legal :global(p),
	.legal :global(li) {
		font-size: 14.5px;
		line-height: 1.65;
		color: var(--color-fg-2);
	}
	.legal :global(p) {
		margin: 0 0 12px;
	}
	.legal :global(ul) {
		margin: 0 0 14px;
		padding-left: 20px;
		list-style: disc;
	}
	.legal :global(li) {
		margin-bottom: 6px;
	}
	.legal :global(a) {
		color: var(--color-accent-text);
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.legal :global(code) {
		font-family: var(--font-mono);
		font-size: 0.92em;
		color: var(--color-fg);
	}
	.legal :global(strong) {
		font-weight: 600;
		color: var(--color-fg);
	}
	.legal :global(.summary) {
		margin: 0 0 8px;
		border: 1px solid var(--color-line);
		border-radius: 12px;
		background: var(--color-surface-2);
		padding: 16px 18px;
	}
	.legal :global(.summary p:last-child),
	.legal :global(.summary ul:last-child) {
		margin-bottom: 0;
	}
</style>
