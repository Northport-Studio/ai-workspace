<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		title?: string;
		/** Button or link under the hint. */
		action?: Snippet;
		class?: string;
		children: Snippet;
	}

	let { title, action, class: klass = "", children }: Props = $props();
</script>

<div class={cx("flex flex-col gap-[6px] rounded-[8px] border border-dashed border-line-2 p-[11px] text-[12px] leading-[1.5] text-fg-4", klass)}>
	{#if title}<span class="text-[12.5px] font-medium text-fg-2">{title}</span>{/if}
	<span>{@render children()}</span>
	{#if action}<div class="flex pt-[2px]">{@render action()}</div>{/if}
</div>
