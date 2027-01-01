<script lang="ts">
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	/**
	 * A file sent with a message (Pane's `.p-attach`): a picture as its preview, a video with its player, any other file
	 * as its name, size and Download; "Link to an item" when the page offers it.
	 */
	interface Props {
		name: string;
		/** "2.4 MB"; left out when not known. */
		size?: string | null;
		/** Where the file's bytes load from. */
		src?: string | null;
		kind?: "image" | "video" | "file";
		/** Download (the file's address with `download`). */
		download?: boolean;
		onlink?: () => void;
		onopen?: () => void;
	}

	let { name, size = null, src = null, kind = "file", download = true, onlink, onopen }: Props = $props();
	const icon: IconName = $derived(kind === "image" ? "image" : kind === "video" ? "film" : /\.(pdf|md|txt|docx?)$/i.test(name) ? "file-text" : "file");
</script>

<div class={["card", kind !== "file" && src && "media"]} data-attachment={name}>
	{#if kind === "image" && src}
		<button type="button" class="preview" aria-label="Open {name}" onclick={onopen}><img {src} alt={name} loading="lazy" /></button>
	{:else if kind === "video" && src}
		<!-- svelte-ignore a11y_media_has_caption -->
		<video {src} controls preload="metadata" class="preview"></video>
	{/if}
	<span class="p-attach">
		<Icon name={icon} size={14} class="p-i" />
		<span class="p-attach-name" title={name}>{name}</span>
		{#if size}<span class="p-attach-size">{size}</span>{/if}
		{#if onlink}<button type="button" class="p-ib" aria-label="Link {name} to an item" title="Link to an item" onclick={onlink}><Icon name="link" size={12} /></button>{/if}
		{#if download && src}<a class="p-ib" href={src} download={name} aria-label="Download {name}" title="Download"><Icon name="download" size={12} /></a>{/if}
	</span>
</div>

<style>
	.card {
		display: inline-flex;
		flex-direction: column;
		gap: 4px;
		max-width: 320px;
	}
	.preview {
		display: block;
		padding: 0;
		border: 0;
		border-radius: var(--r-3);
		overflow: hidden;
		background: var(--sunken);
		max-width: 320px;
		max-height: 240px;
		cursor: zoom-in;
	}
	.preview img {
		display: block;
		max-width: 100%;
		max-height: 240px;
		object-fit: cover;
	}
	video.preview {
		cursor: default;
		width: 320px;
	}
</style>
