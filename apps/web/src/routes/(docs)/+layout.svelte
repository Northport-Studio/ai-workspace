<script lang="ts">
	/* The docs site (O43) in the public site's frame (SitePage): Pane's docs layout, the nav tree on the left, the page
	   and "On this page" (DocsArticle), and the docs palette on ⌘K or `/`. The hub (`/docs`) takes the whole width. */
	import { onMount, setContext } from "svelte";
	import { page } from "$app/state";
	import { Icon } from "@yard/shared/ui";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { docNav, docSearchIndex } from "#lib/docs/docs.ts";
	import DocsPalette from "#lib/docs/DocsPalette.svelte";
	import DocsSidebar from "#lib/docs/DocsSidebar.svelte";
	import { DOCS_CHROME, DocFeedback, type DocsChrome } from "#lib/docs/feedback.svelte.ts";
	import { DOCS_SEARCH, DocsSearch } from "#lib/docs/search.svelte.ts";
	import { isTyping } from "#lib/hotkeys.svelte.ts";
	import { CHANGES } from "#lib/site/changelog-source.ts";
	import { SiteSession } from "#lib/site/site-session.svelte.ts";
	import SitePage from "#lib/site/SitePage.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";

	let { children } = $props();

	const site = new SiteSession();
	onMount(() => site.start());

	const nav = docNav();
	const search = new DocsSearch(docSearchIndex(), CHANGES);
	const feedback = new DocFeedback();
	const current = $derived(page.url.pathname.replace(/^\/docs\/?/, "").replace(/\/$/, "") || "index");
	/** `/docs`, the hub: cards by goal across the whole width, no nav tree and no "Was this helpful?". */
	const hub = $derived(current === "index");
	// The hub's own search field opens the same palette.
	setContext(DOCS_SEARCH, search);
	setContext<DocsChrome>(DOCS_CHROME, {
		get signedIn() {
			return site.signedIn;
		},
		feedback,
	});

	/** Under 900px the nav tree is behind "Menu". */
	let menuOpen = $state(false); // ui-state: the narrow window's docs menu is open

	$effect(() => {
		search.signedIn = site.signedIn;
	});
	$effect(() => {
		feedback.reset(page.url.pathname);
		menuOpen = false;
	});
	// ⌘K is the app's search everywhere else; on the docs it is the docs palette.
	onMount(() =>
		commands.provide("palette.search", () => {
			search.show();
		}),
	);

	function keydown(event: KeyboardEvent) {
		if (event.key === "Escape" && menuOpen) menuOpen = false;
		if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || search.open || isTyping(event.target)) return;
		event.preventDefault();
		search.show();
	}
</script>

<svelte:window onkeydown={keydown} />

{#snippet searchButton(wide: boolean)}
	<button type="button" class="p-site-navsearch" class:docs-search-wide={wide} aria-label="Search the docs" aria-keyshortcuts="Meta+K /" aria-haspopup="dialog" aria-expanded={search.open} data-docs-search onclick={() => search.show()}>
		<Icon name="search" size={14} class="p-i" />Search docs<kbd class="p-kbd">⌘K</kbd>
	</button>
{/snippet}

<SitePage current="/docs" signedIn={site.signedIn} status={site.status.line} theme={appearance.theme} ontheme={(theme) => appearance.setTheme(theme)} page="docs">
	{#if hub}
		{@render children()}
	{:else}
		<div class="p-site-docs docs-grid">
			<div class="docs-phonebar">
				<button type="button" class="p-btn" aria-expanded={menuOpen} aria-controls="docs-menu" data-docs-menu onclick={() => (menuOpen = !menuOpen)}>
					<Icon name={menuOpen ? "x" : "menu"} size={16} class="p-i" />Menu
				</button>
				{@render searchButton(false)}
			</div>
			<aside id="docs-menu" class="p-site-docnav" class:open={menuOpen} aria-label="Docs" data-docs-menu-panel>
				<div class="docs-navsearch">{@render searchButton(true)}</div>
				<DocsSidebar {nav} {current} onnavigate={() => (menuOpen = false)} />
			</aside>
			{@render children()}
		</div>
	{/if}
</SitePage>

<DocsPalette {search} />

<style>
	.docs-search-wide {
		width: 100%;
	}
	.docs-navsearch {
		margin-bottom: var(--s2);
	}
	.docs-phonebar {
		display: none;
	}
	@media (max-width: 1199px) {
		.docs-grid {
			grid-template-columns: 248px minmax(0, 1fr);
		}
		.docs-grid :global(.p-site-article) {
			padding: var(--s6) var(--s6) var(--s6);
		}
	}
	@media (max-width: 899px) {
		.docs-grid {
			grid-template-columns: minmax(0, 1fr);
		}
		.docs-phonebar {
			position: sticky;
			top: 60px;
			z-index: 5;
			display: flex;
			gap: var(--s2);
			padding: var(--s2) var(--s4);
			background: var(--bg);
			box-shadow: inset 0 -1px 0 var(--line);
		}
		.docs-phonebar .p-site-navsearch {
			flex: 1;
			width: auto;
			height: var(--row-lg);
		}
		.p-site-docnav {
			display: none;
			position: static;
			height: auto;
			box-shadow: inset 0 -1px 0 var(--line);
		}
		.p-site-docnav.open {
			display: block;
		}
		.docs-navsearch {
			display: none;
		}
		.docs-grid :global(.p-site-article) {
			padding: var(--s5) var(--s4) var(--s6);
		}
	}
</style>
