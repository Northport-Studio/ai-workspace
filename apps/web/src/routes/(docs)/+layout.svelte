<script lang="ts">
	import { page } from "$app/state";
	import { docNav } from "#lib/docs/docs.ts";
	import DocsSidebar from "#lib/docs/DocsSidebar.svelte";
	import SiteHeader from "#lib/marketing/SiteHeader.svelte";
	import SiteFooter from "#lib/marketing/SiteFooter.svelte";

	let { children } = $props();

	const nav = docNav();
	const current = $derived(page.url.pathname.replace(/^\/docs\/?/, "").replace(/\/$/, "") || "index");
	const currentTitle = $derived(nav.flatMap((s) => s.pages).find((p) => p.slug === current)?.title ?? "Docs");
</script>

<div class="min-h-screen bg-bg text-fg">
	<SiteHeader />
	<div class="mx-auto box-content max-w-[1180px] px-[20px] min-[480px]:px-[28px]">
		<div class="grid gap-[24px] pb-[72px] pt-[24px] md:grid-cols-[220px_minmax(0,1fr)] md:gap-[48px] md:pt-[48px]">
			<!-- Wide screens: the list beside the page. Narrow ones: a disclosure above it, which works without scripts. -->
			<aside class="hidden md:block">
				<div class="sticky top-[92px] max-h-[calc(100vh-116px)] overflow-y-auto pb-[24px]">
					<DocsSidebar {nav} {current} />
				</div>
			</aside>
			<details class="menu rounded-panel border border-line bg-surface md:hidden">
				<summary class="flex cursor-pointer items-center justify-between px-[14px] py-[10px] text-small">
					<span class="text-fg-muted">Docs</span>
					<span class="min-w-0 flex-1 truncate px-[10px] font-medium text-fg">{currentTitle}</span>
					<span class="chevron text-fg-muted" aria-hidden="true">▾</span>
				</summary>
				<div class="border-t border-line px-[8px] py-[14px]">
					<DocsSidebar {nav} {current} />
				</div>
			</details>
			<main class="docs min-w-0 max-w-[760px]">
				{@render children()}
			</main>
		</div>
		<SiteFooter />
	</div>
</div>

<style>
	.menu summary {
		list-style: none;
	}
	.menu summary::-webkit-details-marker {
		display: none;
	}
	.menu[open] .chevron {
		transform: rotate(180deg);
	}
	.docs :global(.eyebrow) {
		display: block;
		margin-bottom: 10px;
		font-family: var(--font-mono);
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--accent-text);
	}
	.docs :global(h1) {
		margin: 0 0 8px;
		font-size: 2.75rem;
		font-weight: 600;
		line-height: 1.1;
	}
	.docs :global(.meta) {
		margin: 0 0 28px;
		font-size: 0.875rem;
		color: var(--text-muted);
	}
	.docs :global(.prose h2) {
		margin: 40px 0 10px;
		font-size: 1.25rem;
		font-weight: 600;
		scroll-margin-top: 92px;
	}
	.docs :global(.prose h3) {
		margin: 26px 0 6px;
		font-size: 1rem;
		font-weight: 600;
		scroll-margin-top: 92px;
	}
	.docs :global(.prose p),
	.docs :global(.prose li),
	.docs :global(.prose td),
	.docs :global(.prose th) {
		font-size: 0.875rem;
		line-height: 1.65;
		color: var(--text);
	}
	.docs :global(.prose p) {
		margin: 0 0 12px;
	}
	.docs :global(.prose ul),
	.docs :global(.prose ol) {
		margin: 0 0 14px;
		padding-left: 20px;
	}
	.docs :global(.prose ul) {
		list-style: disc;
	}
	.docs :global(.prose ol) {
		list-style: decimal;
	}
	.docs :global(.prose li) {
		margin-bottom: 6px;
	}
	.docs :global(.prose a) {
		color: var(--accent-text);
		text-decoration: underline;
		text-underline-offset: 2px;
	}
	.docs :global(.prose code) {
		font-family: var(--font-mono);
		font-size: 0.9em;
		color: var(--text);
	}
	.docs :global(.prose :not(pre) > code) {
		border-radius: var(--radius-control);
		background: var(--surface);
		padding: 1px 5px;
	}
	.docs :global(.prose pre) {
		margin: 0 0 16px;
		overflow-x: auto;
		border: 1px solid var(--line);
		border-radius: var(--radius-panel);
		background: var(--surface);
		padding: 14px 16px;
		font-size: 0.875rem;
		line-height: 1.6;
	}
	.docs :global(.prose strong) {
		font-weight: 600;
		color: var(--text);
	}
	.docs :global(.prose blockquote) {
		margin: 0 0 16px;
		border-left: 3px solid var(--accent);
		border-radius: 0 10px 10px 0;
		background: var(--surface);
		padding: 12px 16px;
	}
	.docs :global(.prose blockquote p:last-child) {
		margin-bottom: 0;
	}
	.docs :global(.prose table) {
		display: block;
		margin: 0 0 18px;
		max-width: 100%;
		overflow-x: auto;
		border-collapse: collapse;
	}
	.docs :global(.prose th),
	.docs :global(.prose td) {
		border-bottom: 1px solid var(--line);
		padding: 8px 14px 8px 0;
		text-align: left;
		vertical-align: top;
	}
	.docs :global(.prose th) {
		font-weight: 600;
		color: var(--text);
		border-bottom-color: var(--line);
	}
	.docs :global(.prose hr) {
		margin: 32px 0;
		border: 0;
		border-top: 1px solid var(--line);
	}
	.docs :global(.toc) {
		margin: 0 0 28px;
		border: 1px solid var(--line);
		border-radius: var(--radius-panel);
		background: var(--surface);
		padding: 14px 18px;
	}
	.docs :global(.toc p) {
		margin: 0 0 6px;
		font-size: 0.875rem;
		color: var(--text);
	}
	.docs :global(.toc ul) {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.docs :global(.toc li) {
		margin: 0;
		font-size: 0.875rem;
	}
	.docs :global(.toc li.sub) {
		padding-left: 14px;
	}
	.docs :global(.toc a) {
		color: var(--text-muted);
		text-decoration: none;
	}
	.docs :global(.toc a:hover) {
		color: var(--text);
	}
	.docs :global(.demo) {
		margin: 8px 0 22px;
	}
	.docs :global(.pager) {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
		margin-top: 48px;
		border-top: 1px solid var(--line);
		padding-top: 24px;
	}
	.docs :global(.pager a) {
		display: flex;
		flex-direction: column;
		gap: 2px;
		border: 1px solid var(--line);
		border-radius: var(--radius-panel);
		padding: 12px 14px;
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--text);
		text-decoration: none;
	}
	.docs :global(.pager a:hover) {
		background: var(--surface-hover);
	}
	.docs :global(.pager a span) {
		font-size: 0.875rem;
		font-weight: 400;
		color: var(--text-muted);
	}
	.docs :global(.pager a.next) {
		grid-column: 2;
		text-align: right;
	}
</style>
