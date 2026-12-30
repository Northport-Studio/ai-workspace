<script lang="ts" module>
	export interface GalleryImage {
		/** Its workspace path: kept as `data-message-file`. */
		path: string;
		src: string;
		name: string;
		/** Where it opens. */
		href: string;
	}
</script>

<script lang="ts">
	/*
	 * Several pictures of one message as a 2×2 grid: the first four, the fourth covered with `+N` for the rest, and
	 * under it `N images · Use all in` (the caller's menu). One picture is not a gallery: the caller draws it as itself.
	 */
	import type { Snippet } from "svelte";

	interface Props {
		images: readonly GalleryImage[];
		/** The Use all in menu, after the count. */
		use?: Snippet;
		/** A picture is dragged out (into a project, a doc). */
		ondragstart?: (event: DragEvent, image: GalleryImage) => void;
		/** A picture is opened; without it, the link opens. */
		onopen?: (event: MouseEvent, index: number) => void;
	}

	let { images, use, ondragstart, onopen }: Props = $props();

	const shown = $derived(images.slice(0, 4));
	const more = $derived(images.length - shown.length);
</script>

<div class="mt-2 w-full max-w-[440px]" data-image-gallery={images.length}>
	<div class="grid grid-cols-2 gap-1.5">
		{#each shown as image, i (image.path)}
			<a
				class="relative block overflow-hidden rounded border border-line bg-(--hover)"
				href={image.href}
				title={image.name}
				draggable="true"
				ondragstart={(event) => ondragstart?.(event, image)}
				onclick={(event) => onopen?.(event, i)}
				data-message-file={image.path}
			>
				<img class="block h-[120px] w-full object-cover" src={image.src} alt={image.name} draggable="false" />
				{#if more > 0 && i === shown.length - 1}
					<span class="absolute inset-0 grid place-items-center bg-(--panel)/70 text-base font-semibold text-fg" data-gallery-more>+{more}</span>
				{/if}
			</a>
		{/each}
	</div>
	<div class="mt-1 flex items-center gap-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
		<span>{images.length} images ·</span>
		{#if use}{@render use()}{/if}
	</div>
</div>
