<script lang="ts">
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import Tag from "../Tag.svelte";
	import WebFrame from "./WebFrame.svelte";

	interface Props {
		title: string;
		url: string;
		/** Small site icon shown before the title. */
		favicon?: string;
		/** The site's own name (or its host), from the page's preview. Shown beside the kind label. */
		site?: string;
		/** What the page says about itself. Up to two lines. */
		description?: string;
		/**
		 * The page's preview picture: an absolute http(s) address on someone else's server. Shown as a cover only
		 * where the block has room for one (wide enough, or taller than its text); at the default size the card
		 * stays compact. It is loaded lazily and without a referrer, and one that does not load is left out.
		 */
		image?: string;
		/** The page is being read for its preview. */
		loading?: boolean;
		/** `web`: the page itself, live in a frame filling the block ("Show page"), under a slim bar with its address. */
		view?: "card" | "web";
		/** The page view: the address to frame (checked by the caller). */
		src?: string;
		/** The page view: why the page is not shown (the site refuses frames, …). */
		notice?: string;
		/** The page view: the page takes the pointer (the block is selected on its own). */
		interactive?: boolean;
		/** The page view: "Open", the address in a tab of its own. */
		onopen?: () => void;
	}

	let { title, url, favicon, site, description, image, loading = false, view = "card", src, notice, interactive = false, onopen }: Props = $props();

	/** The picture that failed to load. Remembered by address, so a refreshed preview gets another go. */
	let broken = $state<string | null>(null);
	const cover = $derived(image && /^https?:\/\//i.test(image) && image !== broken ? image : null);
</script>

{#if view === "web"}
	<div class="flex h-full flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel)" data-link-view="web">
		<!-- The bar is the block's handle while the page below takes the pointer. -->
		<div class="@container flex flex-none items-center gap-2 border-b border-line px-3 py-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
			<Tag>Link</Tag>
			{#if favicon}<img src={favicon} alt="" draggable="false" class="h-4 w-4 flex-none rounded-(--r-2)" />{/if}
			<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) font-medium text-fg" title={title}>{site || title}</span>
			<span class="hidden min-w-0 max-w-[45%] truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2) @[360px]:inline">{url}</span>
			{#if loading}<Spinner size={12} />{/if}
			{#if onopen}
				<button type="button" title="Open in a new tab" class="flex h-6 flex-none items-center gap-1 rounded-(--r-2) border-none bg-transparent px-1.5 text-(length:--text-sm)/(--lh) font-medium text-(--text-2) transition-colors duration-150 hover:bg-(--hover) hover:text-fg" onclick={() => onopen()}>Open<Icon name="external-link" size={14} /></button>
			{/if}
		</div>
		<div class="min-h-0 flex-1">
			<WebFrame {src} {title} {notice} {interactive} {onopen} />
		</div>
	</div>
{:else}
	<div class="link-card flex h-full flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
		{#if cover}
			<div class="link-cover" data-link-cover>
				<img src={cover} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" draggable="false" onerror={() => (broken = cover)} />
			</div>
		{/if}
		<div class="flex flex-none flex-col gap-1.5 p-3">
			<span class="flex min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
				<Tag>Link</Tag>
				{#if site}<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-link-site>{site}</span>{/if}
				{#if loading}<Spinner size={12} />{/if}
			</span>
			<span class="flex items-center gap-2 text-(length:--text-md)/(--lh) font-semibold">
				{#if favicon}<img src={favicon} alt="" draggable="false" class="h-4 w-4 flex-none rounded-(--r-2)" />{/if}
				<span class="min-w-0 flex-1 break-words" data-link-title>{title}</span>
			</span>
			{#if description}<span class="line-clamp-2 break-words text-(length:--text-sm)/(--lh) text-(--text-2)" data-link-description>{description}</span>{/if}
			<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{url}</span>
		</div>
	</div>
{/if}

<style>
	/*
	 * The cover takes the room the text leaves. A block as tall as its content leaves none, so a narrow one shows
	 * no picture at all (the compact card); a wide one gives the picture a height of its own; and in a block that
	 * was made taller the picture fills what is left. A strip too thin to read as a picture is not shown.
	 */
	.link-card {
		container: link-card / inline-size;
	}
	.link-cover {
		container: link-cover / size;
		position: relative;
		flex: 1 1 0px;
		min-height: 0;
		overflow: hidden;
	}
	.link-cover img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		user-select: none;
	}
	@container link-card (min-width: 300px) {
		.link-cover {
			flex-basis: 132px;
		}
	}
	@container link-cover (max-height: 43px) {
		.link-cover img {
			display: none;
		}
	}
</style>
