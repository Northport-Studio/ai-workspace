<script lang="ts">
	/*
	 * Around rendered Markdown that is not a chat reply (a Markdown file's preview): a click on one of its pictures opens
	 * them all in the lightbox the chat and the report use, the prototype's viewer without its comments. ⌘/Ctrl- or
	 * Shift-click still follows the link to the file. Laid out as `display: contents`, so it changes no layout.
	 */
	import type { Snippet } from "svelte";
	import { ImageLightbox } from "@yard/shared/ui";
	import { type OpenPictures, imagesAround, openPictures } from "./image-viewer.svelte.ts";

	let { children }: { children: Snippet } = $props();

	let viewer = $state.raw<OpenPictures | null>(null); // ui-state: the pictures open in the lightbox
	function clicked(event: MouseEvent) {
		const picture = event.target instanceof Element ? event.target.closest<HTMLElement>("a[data-chat-image]") : null;
		if (!picture || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		const { images, index } = imagesAround(picture);
		viewer = openPictures(images, index);
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -- the pictures inside are links: the keyboard follows them -->
<div class="contents" data-picture-set onclick={clicked}>{@render children()}</div>
{#if viewer}
	<ImageLightbox images={viewer.images} index={viewer.index} comment="" onindex={(i) => viewer && (viewer = { ...viewer, index: i })} onclose={() => (viewer = null)} onopen={() => (viewer = null)} />
{/if}
