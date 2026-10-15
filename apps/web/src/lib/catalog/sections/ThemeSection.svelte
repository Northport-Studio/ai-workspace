<script lang="ts">
	/*
	 * One "Just for fun" theme on its own: the pieces of the workspace it restyles, inside a wrapper that carries
	 * the theme's `data-skin`, so every theme can be seen whatever the reader chose. The sections are listed from
	 * the theme registry (lib/themes/registry.ts): a new theme appears here with no edit to the catalog.
	 */
	import { Button, Icon } from "@yard/shared/ui";
	import ThemeDecor from "#lib/themes/ThemeDecor.svelte";
	import { themeById, type ThemeActions } from "#lib/themes/registry.ts";

	let { skin: id }: { skin: string } = $props();

	const skin = $derived(themeById(id));
	const schemes = $derived<("light" | "dark")[]>(skin?.scheme === "both" ? ["light", "dark"] : skin ? [skin.scheme] : []);
	let ready = $state(false);
	$effect(() => {
		ready = false;
		let live = true;
		void skin?.css().then(() => {
			if (live) ready = true;
		});
		return () => {
			live = false;
		};
	});

	/** The catalog's copy of a theme has no workspace to act on. */
	const actions: ThemeActions = { home: () => {}, deleteDoc: () => {} };
	const swatchNames = ["Ground", "Surface", "Accent"];
	const voiceSample = "Done! I've added the bulk bar to `src/lib/board/Bar.svelte` and it passes the checks.";
</script>

{#if skin}
	<div class="flex flex-col gap-3" data-theme-section={skin.id}>
		<p class="m-0 text-body text-fg-muted">{skin.description}</p>
		<div class="flex flex-wrap items-center gap-3 text-small text-fg-muted">
			{#each skin.swatch as colour, i (i)}
				<span class="inline-flex items-center gap-1.5"><span class="size-5 rounded-control border border-line-strong" style:background={colour}></span>{swatchNames[i]}</span>
			{/each}
			<span>· {skin.scheme === "both" ? "own light and dark" : `${skin.scheme} only`}</span>
			{#if skin.voice}<span>· changes the voice of chat replies</span>{/if}
			{#if skin.decor}<span>· decoration around the doc</span>{/if}
		</div>
		{#if ready}
			{#each schemes as scheme (scheme)}
				<div class={["theme-" + scheme, "relative overflow-hidden rounded-panel border border-line"]} data-skin={skin.id} data-theme={scheme} data-page="workspace" data-theme-sample={scheme}>
					<header class="frame-stone flex h-14 items-center gap-3 bg-bg px-3 text-fg" data-top-nav>
						<Icon name="board" size={18} /><span class="font-semibold">Yard</span><span class="text-fg-muted">/ Northport</span>
						<span class="ml-auto inline-flex h-9 items-center rounded-control border border-line-strong bg-surface px-3 text-small text-fg-muted">Search or jump to…</span>
					</header>
					<div class="flex min-h-[300px]">
						<nav class="frame-stone flex w-[200px] flex-none flex-col gap-1 bg-surface p-3 text-small" data-sidebar="left">
							<span class="text-fg-muted">Docs</span>
							<span class="rounded-control bg-surface-active px-2 py-1 text-fg">Bulk select</span>
							<span class="px-2 py-1 text-fg">Review notes</span>
							<span class="pt-2 text-fg-muted">Files</span>
							<span class="px-2 py-1 text-fg">spec.md</span>
						</nav>
						<section class="relative flex min-w-0 flex-1 flex-col bg-bg" data-doc-page>
							<div class="flex h-[60px] items-center gap-2 border-b border-line bg-bg px-4" data-doc-bar>
								<span class="font-semibold text-fg">Bulk select</span>
								<span class="inline-flex h-6 items-center rounded-full border border-line px-2 text-small text-fg-muted">Saved</span>
								<span class="ml-auto"><Button variant="primary" size="sm">Start work</Button></span>
							</div>
							<div class="relative flex-1 overflow-hidden" data-doc-scroll>
								<div class="mx-auto flex max-w-[560px] flex-col gap-2 px-6 pt-6" data-doc-body>
									<span class="text-h2 font-bold text-fg" data-doc-title>Bulk select in the asset library</span>
									<p class="m-0 text-small text-fg-muted" data-doc-meta>A doc in Asset library · you · started 2 hours ago</p>
									<p class="m-0 text-body text-fg">Select several assets at once and act on them together. <a href="#top" class="text-accent-text">A link</a> and a <button type="button" class="rounded-control border border-line-strong bg-surface px-2 text-small text-fg">button</button>.</p>
									<div class="flex items-center gap-2 pb-3">
										<input class="h-9 rounded-control border border-line-strong bg-surface px-2 text-small text-fg" value="An input" aria-label="Sample input" />
										<Button variant="secondary" size="sm">Secondary</Button>
									</div>
								</div>
								<ThemeDecor {skin} {actions} />
							</div>
							<div class="m-3 flex flex-col gap-2 rounded-panel border border-line bg-surface p-3 text-small" data-chat-window>
								<span class="rounded-control bg-surface-hover px-2 py-1 text-fg" data-chat-message>{skin.voice ? skin.voice(voiceSample) : voiceSample}</span>
								<span class="flex items-center gap-2 rounded-control border border-line-strong bg-bg px-2 py-1 text-fg-muted" data-composer>Ask the agent<Icon name="send" size={14} class="ml-auto" /></span>
							</div>
						</section>
					</div>
					<footer class="frame-stone flex h-8 items-center gap-3 border-t border-line bg-bg px-3 text-small text-fg-muted" data-tap-region="footer"><span>main · 4 commits</span><span class="ml-auto">Synced</span></footer>
				</div>
			{/each}
		{/if}
	</div>
{/if}
