<script lang="ts">
	/*
	 * The drag handle of a row with no leading icon of its own, at its left edge on hover or focus; the row carries
	 * `group relative`. Given `drag` (from `resourceDrag`), only the handle drags: a message's words stay selectable.
	 */
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	let { drag, class: klass = "" }: { drag?: Record<string, unknown>; class?: string } = $props();
</script>

<span
	{...drag}
	data-drag-handle
	aria-hidden="true"
	class={cx("absolute left-0.5 top-1/2 z-[1] inline-grid -translate-y-1/2 place-items-center text-(--text-2) opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-hover/sent:opacity-100 group-hover/reply:opacity-100 group-focus-within:opacity-100", drag ? "cursor-grab active:cursor-grabbing" : "pointer-events-none", klass)}
>
	<Icon name="grip-vertical" size={14} />
</span>
