<script lang="ts">
	import { onMount, setContext } from "svelte";
	import { page } from "$app/state";
	import { CommandPalette, Icon, Logo } from "@yard/shared/ui";
	import { docEditHref, docNav, docSearchIndex } from "#lib/docs/docs.ts";
	import DocsFeedback from "#lib/docs/DocsFeedback.svelte";
	import DocsSearchButton from "#lib/docs/DocsSearch.svelte";
	import DocsSidebar from "#lib/docs/DocsSidebar.svelte";
	import { DocFeedback } from "#lib/docs/feedback.svelte.ts";
	import { DOCS_SEARCH, DocsSearch } from "#lib/docs/search.svelte.ts";
	import { isTyping } from "#lib/hotkeys.svelte.ts";
	import { DOCS_FOOTER_LINKS } from "#lib/marketing/content.ts";
	import SiteFooter from "#lib/marketing/SiteFooter.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";

	let { children } = $props();

	const nav = docNav();
	const search = new DocsSearch(docSearchIndex());
	const feedback = new DocFeedback();
	const current = $derived(page.url.pathname.replace(/^\/docs\/?/, "").replace(/\/$/, "") || "index");
	/** `/docs`, the hub: cards by goal across the whole width, no sidebar and no "Was this page useful?". */
	const hub = $derived(current === "index");
	// The hub's own search field opens the same palette as the header's.
	setContext(DOCS_SEARCH, search);

	/** Under 900px the sidebar and the site links are behind "Menu". */
	let menuOpen = $state(false);
	// Prerendered signed out; the session is only looked up in the browser ("Was this page useful?" sends for someone signed in).
	let signedIn = $state(false);
	onMount(async () => {
		await auth.ensureIfSeen();
		signedIn = auth.status === "authed";
	});

	$effect(() => {
		feedback.reset(page.url.pathname);
		menuOpen = false;
	});

	function keydown(event: KeyboardEvent) {
		if (event.key === "Escape" && menuOpen) menuOpen = false;
		if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || search.open || isTyping(event.target)) return;
		event.preventDefault();
		search.show();
	}

	const LINK = "flex h-10 items-center rounded-(--r-2) px-3 text-(length:--text-md)/(--lh) font-medium text-fg no-underline hover:bg-(--hover)";
	const OUTLINED = "flex items-center justify-center rounded-(--r-2) border border-line-strong bg-(--panel) px-3.5 text-(length:--text-md)/(--lh) font-medium text-fg no-underline hover:bg-(--hover)";
</script>

<svelte:window onkeydown={keydown} />

<div class="min-h-dvh bg-bg text-fg pad-safe">
	<header class="frame-stone sticky top-0 z-30 border-b border-line bg-bg" data-docs-header>
		<div class="flex h-16 items-center gap-2 px-4 min-[640px]:gap-4 md:px-6">
			<a href="/docs" class="flex flex-none items-center gap-2 text-fg no-underline" aria-label="Yard Docs home">
				<Logo markOnly size={24} />
				<span class="text-reading font-bold">Yard</span>
				<span class="text-reading font-medium text-(--text-2)">Docs</span>
			</a>
			<DocsSearchButton variant="field" open={search.open} onopen={() => search.show()} />
			<div class="flex-1"></div>
			<nav aria-label="Site" class="flex items-center gap-1 max-[899px]:hidden">
				<a href="/docs/api" class={LINK}>API reference</a>
				<a href="/" class={LINK}>Website</a>
			</nav>
			<a href="/signin" class="{OUTLINED} h-10 max-sm:hidden">Sign in</a>
			<DocsSearchButton variant="icon" open={search.open} onopen={() => search.show()} />
			<button
				type="button"
				class="inline-flex h-11 flex-none items-center gap-2 rounded-(--r-2) border border-line-strong px-3 text-(length:--text-md)/(--lh) font-medium text-fg min-[900px]:hidden {menuOpen ? 'bg-(--press)' : 'bg-(--panel) hover:bg-(--hover)'}"
				aria-expanded={menuOpen}
				aria-controls={menuOpen ? "docs-menu" : undefined}
				data-docs-menu
				onclick={() => (menuOpen = !menuOpen)}
			>
				<Icon name="menu" size={16} />Menu
			</button>
		</div>
		{#if menuOpen}
			<!-- The narrow window's Menu: the docs' lists, the site links and Sign in, on stone under the bar. -->
			<div id="docs-menu" class="flex max-h-[calc(100dvh-64px)] flex-col gap-4 overflow-y-auto border-t border-line px-4 pb-6 pt-4 min-[900px]:hidden md:px-6" data-docs-menu-panel>
				<div class="border-b border-line pb-4">
					<DocsSidebar {nav} {current} idPrefix="docs-menu-nav" onnavigate={() => (menuOpen = false)} />
				</div>
				<nav aria-label="Site links" class="flex flex-col">
					<a href="/docs/api" class="{LINK} min-h-11 text-reading">API reference</a>
					<a href="/" class="{LINK} min-h-11 text-reading">Website</a>
				</nav>
				<a href="/signin" class="{OUTLINED} min-h-11">Sign in</a>
			</div>
		{/if}
	</header>

	{#if hub}
		<main class="docs min-w-0 pb-24">
			{@render children()}
		</main>
	{:else}
		<div class="mx-auto grid max-w-[1440px] px-4 min-[900px]:grid-cols-[240px_minmax(0,1fr)] min-[900px]:gap-10 md:px-6 min-[1200px]:grid-cols-[264px_minmax(0,1fr)] min-[1200px]:gap-12">
			<aside class="max-[899px]:hidden">
				<div class="sticky top-16 max-h-[calc(100dvh-64px)] overflow-y-auto py-8">
					<DocsSidebar {nav} {current} />
				</div>
			</aside>
			<main class="docs min-w-0 pb-24 pt-6 min-[900px]:pt-10">
				{@render children()}
				<DocsFeedback answer={feedback.answer} status={feedback.status} signInHref="/signin?next={encodeURIComponent(page.url.pathname)}" editHref={docEditHref(current)} onanswer={(answer) => feedback.send(answer, signedIn)} />
			</main>
		</div>
	{/if}
	<SiteFooter theme={appearance.theme} ontheme={(theme) => appearance.setTheme(theme)} links={DOCS_FOOTER_LINKS} wide />
</div>

{#if search.open}
	<CommandPalette
		query={search.query}
		sections={search.sections}
		selected={search.selected}
		placeholder="Search the docs"
		label="Search the docs"
		oninput={(query) => search.search(query)}
		onmove={(delta) => search.move(delta)}
		onpick={(i) => search.pick(i)}
		onclose={() => search.close()}
	/>
{/if}
