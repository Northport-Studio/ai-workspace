<script lang="ts">
	/*
	 * The Screenshots card of a project's page: the pictures in its `.yard/screenshots/` and `uploads/`
	 * (`projectScreenshots`), as thumbnails that open in a lightbox to step through, each with a way to its file in
	 * Files. A long set is folded to its first row or two. Hidden while there are none.
	 */
	import { ImageLightbox, PageCard } from "@yard/shared/ui";
	import { fileName } from "#lib/chat/feed.ts";
	import { LightboxState, type ViewerImage } from "#lib/chat/image-viewer.svelte.ts";

	interface Props {
		/** The pictures' paths, relative to the project's directory, in the order they show. */
		paths: string[];
		/** Where a picture loads from. */
		srcOf: (path: string) => string;
		/** Where a picture's file opens (Files). */
		hrefOf: (path: string) => string;
	}

	let { paths, srcOf, hrefOf }: Props = $props();

	/** How many show before "Show all". */
	const FOLDED = 8;
	let all = $state(false);

	const images = $derived<ViewerImage[]>(
		paths.map((path) => {
			const slash = path.lastIndexOf("/");
			return { path, src: srcOf(path), name: fileName(path), location: slash > 0 ? path.slice(0, slash) : undefined, href: hrefOf(path) };
		}),
	);
	const shown = $derived(all ? images : images.slice(0, FOLDED));

	const viewer = new LightboxState();
	const LINK = "min-h-6 self-start border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11";
</script>

{#if images.length > 0}
	<PageCard title="Screenshots" id="screenshots" data={{ "data-project-card": "screenshots" }}>
		{#snippet aside()}{images.length === 1 ? "1 picture" : `${images.length} pictures`}{/snippet}
		<ul class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3 p-0 max-sm:grid-cols-2" aria-label="Screenshots" data-project-screenshots>
			{#each shown as image, i (image.path)}
				<li class="min-w-0">
					<button type="button" class="flex w-full min-w-0 flex-col gap-1 border-none bg-transparent p-0 text-left" title={image.path} data-project-screenshot={image.path} onclick={() => viewer.show(images, i)}>
						<img src={image.src} alt={image.name} loading="lazy" class="aspect-[16/10] w-full rounded-control border border-line bg-bg-subtle object-cover object-top hover:border-line-strong" />
						<span class="truncate text-small text-fg-muted">{image.name}</span>
					</button>
				</li>
			{/each}
		</ul>
		{#if images.length > FOLDED}<button type="button" class={LINK} aria-expanded={all} data-project-screenshots-more onclick={() => (all = !all)}>{all ? "Show fewer" : `Show all ${images.length}`}</button>{/if}
	</PageCard>
	{#if viewer.open}
		<ImageLightbox images={viewer.images} index={viewer.index} comment="" onindex={(i) => viewer.go(i)} onclose={() => viewer.close()} onopen={() => viewer.close()} />
	{/if}
{/if}
