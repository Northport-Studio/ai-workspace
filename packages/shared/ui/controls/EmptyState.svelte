<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		title?: string;
		/** `page`: a page-level empty (more padding, body text). */
		size?: "sm" | "page";
		/** Button or link under the hint. */
		action?: Snippet;
		class?: string;
		children: Snippet;
	}

	let { title, action, size = "sm", class: klass = "", children }: Props = $props();
</script>

<div class={cx("flex flex-col gap-1.5 rounded-panel border border-line bg-bg-subtle text-fg-muted", size === "page" ? "p-4 text-body" : "p-3 text-small", klass)}>
	{#if title}<span class={cx("font-medium text-fg", size === "page" ? "text-body" : "text-small")}>{title}</span>{/if}
	<span>{@render children()}</span>
	{#if action}<div class="flex pt-1">{@render action()}</div>{/if}
</div>
