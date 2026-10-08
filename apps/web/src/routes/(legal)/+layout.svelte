<script lang="ts">
	import SiteHeader from "#lib/marketing/SiteHeader.svelte";
	import SiteFooter from "#lib/marketing/SiteFooter.svelte";

	let { children } = $props();
</script>

<div class="min-h-screen bg-bg text-fg">
	<SiteHeader />
	<div class="mx-auto box-content max-w-[1180px] px-[20px] min-[480px]:px-[28px]">
		<main class="legal mx-auto max-w-[720px] pb-[72px] pt-[40px] md:pt-[64px]">
			{@render children()}
		</main>
		<SiteFooter />
	</div>
</div>

<style>
	.legal :global(h1) {
		margin: 0 0 8px;
		font-size: 2.75rem;
		font-weight: 600;
		line-height: 1.1;
	}
	.legal :global(.meta) {
		margin: 0 0 32px;
		font-size: 0.875rem;
		color: var(--text-muted);
	}
	.legal :global(h2) {
		margin: 40px 0 10px;
		font-size: 1.125rem;
		font-weight: 600;
		scroll-margin-top: 92px;
	}
	.legal :global(h3) {
		margin: 22px 0 6px;
		font-size: 1rem;
		font-weight: 600;
	}
	.legal :global(p),
	.legal :global(li) {
		font-size: 0.875rem;
		line-height: 1.65;
		color: var(--text);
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
		color: var(--accent-text);
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.legal :global(code) {
		font-family: var(--font-mono);
		font-size: 0.92em;
		color: var(--text);
	}
	.legal :global(strong) {
		font-weight: 600;
		color: var(--text);
	}
	.legal :global(.summary) {
		margin: 0 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-panel);
		background: var(--surface);
		padding: 16px 18px;
	}
	.legal :global(.summary p:last-child),
	.legal :global(.summary ul:last-child) {
		margin-bottom: 0;
	}
</style>
