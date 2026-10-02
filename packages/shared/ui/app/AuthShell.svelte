<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Logo from "../Logo.svelte";

	interface Props {
		/** 980px two-column wizard layout (`aside` + children) instead of the 380px column. */
		wide?: boolean;
		/** Step list shown left of the content in the wide layout. */
		aside?: Snippet;
		homeHref?: string;
		/** Do not fill the viewport height (catalog, previews). */
		embedded?: boolean;
		children: Snippet;
	}

	let { wide = false, aside, homeHref = "/", embedded = false, children }: Props = $props();
</script>

<!-- The violet glow is the one raw colour allowed here: the gradient from horus-auth.dc.html, which has no token. -->
<div
	class={cx("flex flex-col bg-bg-deep text-fg", embedded ? "min-h-[460px] w-full" : "min-h-screen")}
	style="background-image: radial-gradient(900px 500px at 50% -10%, rgba(124, 92, 240, 0.18), transparent 60%)"
>
	<div class="flex h-[64px] flex-none items-center gap-[10px] px-[28px]">
		<Logo href={homeHref} />
	</div>
	{#if wide}
		<div class="flex flex-1 justify-center px-[24px] pb-[60px] pt-[24px]">
			<div class="grid w-full max-w-[980px] grid-cols-1 gap-[40px] min-[760px]:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
				<div class="min-w-0">{@render aside?.()}</div>
				<!-- The card fills the column to the bottom of the page, as in the design. -->
				<div class="grid min-w-0">{@render children()}</div>
			</div>
		</div>
	{:else}
		<div class="flex flex-1 items-center justify-center p-[24px]">
			<div class="flex w-full max-w-[380px] flex-col gap-[18px]">
				{@render children()}
			</div>
		</div>
	{/if}
</div>
