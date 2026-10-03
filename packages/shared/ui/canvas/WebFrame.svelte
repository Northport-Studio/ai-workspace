<script lang="ts">
	import Icon from "../Icon.svelte";

	interface Props {
		/** The page to show: an http(s) address the caller has checked. Without one the notice is shown. */
		src?: string;
		/** For assistive tech: what the frame holds. */
		title: string;
		/** Why the page is not shown, in a sentence (the site refuses frames, …). Shown in place of the frame. */
		notice?: string;
		/**
		 * The page takes the pointer and the keyboard. When false a cover lies over it, so presses, drags and the
		 * wheel stay with whatever the frame sits in (a canvas being panned, a block being moved).
		 */
		interactive?: boolean;
		/** Changing it loads the page again. */
		reload?: number;
		/** "Open ↗" on the notice: the address in a tab of its own. */
		onopen?: () => void;
	}

	let { src, title, notice, interactive = false, reload = 0, onopen }: Props = $props();

	/*
	 * The framed page is someone else's site, so it runs sandboxed:
	 * - `allow-scripts` + `allow-same-origin`: most pages do not work without script and their own storage. Both
	 *   together would let a page of the embedding origin lift its own sandbox, which is why callers never frame
	 *   Yard's own origins (see `frameTarget`); for any other origin they only give the page what it has in a tab.
	 * - `allow-forms`: search boxes and sign-in forms on the page.
	 * - `allow-popups` + `allow-popups-to-escape-sandbox`: a link meant for a new tab opens as an ordinary tab.
	 * Never `allow-top-navigation*`: the page cannot navigate Yard away. No modals, downloads or pointer lock.
	 */
	const SANDBOX = "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox";
</script>

<div class="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-input" data-web-frame={src && !notice ? "page" : "notice"}>
	{#if src && !notice}
		{#key `${src}#${reload}`}
			<iframe
				{src}
				{title}
				sandbox={SANDBOX}
				referrerpolicy="no-referrer"
				loading="lazy"
				inert={!interactive}
				class="h-full w-full flex-1 border-0 bg-surface-3"
				style:pointer-events={interactive ? "auto" : "none"}
			></iframe>
		{/key}
		{#if !interactive}
			<!-- Lies over the page: the canvas keeps the pointer until the block is selected on its own. -->
			<div class="absolute inset-0" data-web-cover aria-hidden="true"></div>
		{/if}
	{:else}
		<div class="flex flex-1 flex-col items-center justify-center gap-[10px] p-[16px] text-center" data-web-notice>
			<Icon name="lock" size={16} class="text-fg-5" />
			<span class="max-w-[320px] text-[12.5px] leading-[1.45] text-fg-3">{notice ?? "There is no page to show."}</span>
			{#if onopen}
				<button type="button" class="rounded-[7px] border border-line-3 bg-transparent px-[10px] py-[5px] text-[12px] text-fg-2 hover:bg-hover-3 hover:text-fg" onclick={() => onopen()}>Open ↗</button>
			{/if}
		</div>
	{/if}
</div>
