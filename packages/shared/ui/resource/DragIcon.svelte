<script lang="ts">
	/*
	 * The leading mark of anything that shows a reference: what it is at rest, and the drag handle on hover or focus,
	 * in the same place, so nothing moves. The parent carries `group`.
	 */
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		icon?: IconName;
		size?: number;
		/** Shows the handle on hover. */
		draggable?: boolean;
		/** Drawn instead of `icon` (a status). */
		children?: Snippet;
	}

	let { icon = "file", size = 14, draggable = false, children }: Props = $props();
</script>

<span class="relative inline-grid flex-none place-items-center" style="width:{size}px;height:{size}px">
	<span class={cx("inline-grid place-items-center transition-opacity duration-150", draggable && "group-hover:opacity-0 group-focus-within:opacity-0")}>
		{#if children}{@render children()}{:else}<Icon name={icon} {size} />{/if}
	</span>
	{#if draggable}
		<span data-drag-handle class="absolute inset-0 inline-grid place-items-center opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
			<Icon name="grip-vertical" {size} />
		</span>
	{/if}
</span>
