<script lang="ts">
	import { page } from "$app/state";
	import { Icon, Logo } from "@yard/shared/ui";
	import { docNav, docSearchIndex } from "#lib/docs/docs.ts";
	import DocsSearch from "#lib/docs/DocsSearch.svelte";
	import DocsSidebar from "#lib/docs/DocsSidebar.svelte";
	import SiteFooter from "#lib/marketing/SiteFooter.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";

	let { children } = $props();

	const nav = docNav();
	const index = docSearchIndex();
	const current = $derived(page.url.pathname.replace(/^\/docs\/?/, "").replace(/\/$/, "") || "index");
	const currentTitle = $derived(nav.flatMap((s) => s.groups.flatMap((g) => g.pages)).find((p) => p.slug === current)?.title ?? "Docs");
</script>

<div class="min-h-dvh bg-bg text-fg pad-safe">
	<header class="frame-stone sticky top-0 z-30 flex h-16 items-center gap-3 bg-bg px-4 md:gap-6 md:px-6" data-docs-header>
		<a href="/docs" class="flex flex-none items-center gap-2 text-fg no-underline" aria-label="Yard docs">
			<Logo markOnly size={24} />
			<span class="text-reading font-bold">Yard</span>
			<span class="text-body text-fg-muted">Docs</span>
		</a>
		<div class="hidden min-w-0 flex-1 sm:block"><DocsSearch {index} /></div>
		<div class="flex-1 sm:hidden"></div>
		<nav aria-label="Site" class="flex flex-none items-center gap-1">
			<a href="/docs/api" class="hidden h-10 items-center rounded-control px-3 text-body font-medium text-fg no-underline hover:bg-surface-hover lg:flex">API reference</a>
			<a href="/" class="hidden h-10 items-center rounded-control px-3 text-body font-medium text-fg no-underline hover:bg-surface-hover md:flex">Website</a>
			<a href="/signin" class="flex h-10 items-center rounded-control border border-line-strong bg-surface px-3.5 text-body font-medium text-fg no-underline hover:bg-surface-hover">Sign in</a>
		</nav>
	</header>

	<div class="mx-auto flex max-w-[1440px]">
		<!-- Wide screens: the list beside the page. Narrow ones: a "Menu" disclosure above it, which works without scripts. -->
		<aside class="hidden w-[272px] flex-none border-r border-line lg:block">
			<div class="sticky top-16 max-h-[calc(100dvh-64px)] overflow-y-auto px-4 py-8">
				<DocsSidebar {nav} {current} />
			</div>
		</aside>
		<div class="min-w-0 flex-1 px-4 pb-20 pt-6 md:px-10 lg:px-14 lg:pt-12">
			<div class="mb-6 flex flex-col gap-3 lg:hidden">
				<div class="sm:hidden"><DocsSearch {index} /></div>
				<details class="docs-menu rounded-panel border border-line bg-surface">
					<summary class="flex min-h-11 cursor-pointer items-center gap-3 px-4 text-body">
						<Icon name="menu" size={18} class="flex-none text-fg-muted" />
						<span class="font-medium">Menu</span>
						<span class="min-w-0 flex-1 truncate text-fg-muted">{currentTitle}</span>
						<Icon name="chevron-down" size={18} class="chevron flex-none text-fg-muted" />
					</summary>
					<div class="border-t border-line px-2 py-4">
						<DocsSidebar {nav} {current} />
					</div>
				</details>
			</div>
			<main class="docs">
				{@render children()}
			</main>
		</div>
	</div>
	<SiteFooter theme={appearance.theme} ontheme={(theme) => appearance.setTheme(theme)} />
</div>

<style>
	.docs-menu summary {
		list-style: none;
	}
	.docs-menu summary::-webkit-details-marker {
		display: none;
	}
	.docs-menu[open] :global(.chevron) {
		transform: rotate(180deg);
	}
</style>
