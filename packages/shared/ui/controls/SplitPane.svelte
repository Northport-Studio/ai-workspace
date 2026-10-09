<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import ResizeHandle from "./ResizeHandle.svelte";

	interface Props {
		/** `horizontal` puts the panes side by side; `vertical` stacks them. */
		direction: "horizontal" | "vertical";
		/** Pixel size of the `fixed` pane; the other pane takes the rest. The parent owns it. */
		size: number;
		fixed: "first" | "second";
		min: number;
		max: number;
		onresize: (size: number) => void;
		/** Accessible name of the handle. */
		label?: string;
		first: Snippet;
		second: Snippet;
	}

	let { direction, size, fixed, min, max, onresize, label = "Resize panes", first, second }: Props = $props();

	const horizontal = $derived(direction === "horizontal");
	const fixedStyle = $derived(`${horizontal ? "width" : "height"}:${size}px`);
	let startSize = 0;

	function drag(delta: number) {
		const next = startSize + (fixed === "first" ? delta : -delta);
		onresize(Math.round(Math.min(max, Math.max(min, next))));
	}
</script>

<div class={cx("flex h-full min-h-0 w-full min-w-0", !horizontal && "flex-col")}>
	<div class={cx("relative min-h-0 min-w-0 overflow-hidden", fixed === "first" ? "flex-none" : "flex-1")} style={fixed === "first" ? fixedStyle : undefined}>
		{@render first()}
	</div>
	<ResizeHandle {direction} {label} value={size} {min} {max} size={6} strong side={fixed === "first" ? "right" : "left"} ondragstart={() => (startSize = size)} ondrag={drag} />
	<div class={cx("relative min-h-0 min-w-0 overflow-hidden", fixed === "second" ? "flex-none" : "flex-1")} style={fixed === "second" ? fixedStyle : undefined}>
		{@render second()}
	</div>
</div>
