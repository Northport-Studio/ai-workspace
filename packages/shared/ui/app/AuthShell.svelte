<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Logo from "../Logo.svelte";

	interface Props {
		/** 980px two-column wizard layout (`aside` + children) instead of the 380px column. */
		wide?: boolean;
		/** Step list shown left of the content in the wide layout. */
		aside?: Snippet;
		/** A 560px column from the top of the page instead of the centred 380px one: a step of a short flow with choices to read. */
		steps?: boolean;
		/** Right in the top bar, e.g. "Signed in as …". */
		trailing?: Snippet;
		homeHref?: string;
		/** Do not fill the viewport height (catalog, previews). */
		embedded?: boolean;
		children: Snippet;
	}

	let { wide = false, aside, steps = false, trailing, homeHref = "/", embedded = false, children }: Props = $props();
</script>

<!-- The page is stone; what you fill in is a light card in the page's theme (`work-surface`). -->
<div
	class={cx("frame-stone flex flex-col bg-bg text-fg", embedded ? "min-h-[460px] w-full" : "min-h-dvh")}
>
	{#if wide || steps || trailing}
		<div class="flex h-[64px] flex-none items-center gap-[10px] px-[28px]">
			<Logo href={homeHref} markOnly={steps} label={steps ? "Yard home" : undefined} />
			{#if trailing}
				<span class="flex-1"></span>
				<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{@render trailing()}</span>
			{/if}
		</div>
	{/if}
	{#if wide}
		<div class="flex flex-1 justify-center px-[24px] pb-[60px] pt-[24px]">
			<div class="grid w-full max-w-[980px] grid-cols-1 gap-[40px] min-[760px]:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
				<div class="min-w-0">{@render aside?.()}</div>
				<!-- The card fills the column to the bottom of the page, as in the design. -->
				<div class="work-surface grid min-w-0 rounded-(--r-3)">{@render children()}</div>
			</div>
		</div>
	{:else if steps}
		<div class="flex flex-1 justify-center px-[16px] pb-[60px] pt-[16px] sm:px-[24px]">
			<div class="work-surface flex w-full max-w-[560px] flex-col gap-6 rounded-(--r-3) bg-(--panel) p-[20px] sm:p-[28px]">
				{@render children()}
			</div>
		</div>
	{:else}
		<div class="flex flex-1 flex-col items-center justify-center gap-[24px] px-[16px] py-[24px] sm:px-[24px]">
			{#if !trailing}<Logo href={homeHref} />{/if}
			<div class="work-surface flex w-full max-w-[400px] flex-col gap-[18px] rounded-(--r-3) bg-(--panel) p-[20px] sm:p-[28px]">
				{@render children()}
			</div>
			<nav aria-label="Legal" class="flex gap-[20px] text-(length:--text-sm)/(--lh)">
				<a href="/privacy" class="text-(--text-2) hover:text-fg">Privacy</a>
				<a href="/terms" class="text-(--text-2) hover:text-fg">Terms</a>
			</nav>
		</div>
	{/if}
</div>
