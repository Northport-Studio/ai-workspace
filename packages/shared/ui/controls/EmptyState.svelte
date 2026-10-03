<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		title?: string;
		/** `page`: a page-level empty (12px radius, 16px padding, 13px text). */
		size?: "sm" | "page";
		/** Button or link under the hint. */
		action?: Snippet;
		class?: string;
		children: Snippet;
	}

	let { title, action, size = "sm", class: klass = "", children }: Props = $props();
</script>

<div class={cx("flex flex-col gap-[6px] border border-dashed border-line-2 leading-[1.5] text-fg-4", size === "page" ? "rounded-[12px] p-[16px] text-[13px]" : "rounded-[8px] p-[11px] text-[12px]", klass)}>
	{#if title}<span class="text-[12.5px] font-medium text-fg-2">{title}</span>{/if}
	<span>{@render children()}</span>
	{#if action}<div class="flex pt-[2px]">{@render action()}</div>{/if}
</div>
