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

<div class={cx("flex flex-col gap-[6px] border border-dashed border-line-strong text-fg-muted", size === "page" ? "rounded-panel p-[16px] text-small" : "rounded-panel p-[11px] text-small", klass)}>
	{#if title}<span class="text-small font-medium text-fg">{title}</span>{/if}
	<span>{@render children()}</span>
	{#if action}<div class="flex pt-[2px]">{@render action()}</div>{/if}
</div>
