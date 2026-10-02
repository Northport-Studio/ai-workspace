<script lang="ts">
	import Spinner from "../Spinner.svelte";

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
	}

	let { title, url, favicon, site, description, image, loading = false }: Props = $props();

	/** The picture that failed to load. Remembered by address, so a refreshed preview gets another go. */
	let broken = $state<string | null>(null);
	const cover = $derived(image && /^https?:\/\//i.test(image) && image !== broken ? image : null);
</script>

<div class="link-card flex h-full flex-col overflow-hidden rounded-[12px] border border-line-soft bg-surface-3 leading-[normal]">
	{#if cover}
		<div class="link-cover" data-link-cover>
			<img src={cover} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" draggable="false" onerror={() => (broken = cover)} />
		</div>
	{/if}
	<div class="flex flex-none flex-col gap-[5px] p-[12px]">
		<span class="flex min-w-0 items-center gap-[6px] font-mono text-[10px] text-fg-4">
			<span class="flex-none">LINK</span>
			{#if site}
				<span class="flex-none" aria-hidden="true">·</span>
				<span class="min-w-0 truncate font-sans text-[11px] text-fg-3" data-link-site>{site}</span>
			{/if}
			{#if loading}<Spinner size={8} />{/if}
		</span>
		<span class="flex items-center gap-[7px] text-[13px] font-medium">
			{#if favicon}<img src={favicon} alt="" draggable="false" class="h-[14px] w-[14px] flex-none rounded-[3px]" />{/if}
			<span class="min-w-0 flex-1 break-words" data-link-title>{title}</span>
		</span>
		{#if description}<span class="line-clamp-2 break-words text-[12px] leading-[1.45] text-fg-3" data-link-description>{description}</span>{/if}
		<span class="truncate font-mono text-[11px] text-fg-4">{url}</span>
	</div>
</div>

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
