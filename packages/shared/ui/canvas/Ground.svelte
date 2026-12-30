<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "../cx.ts";
	import type { GroundViewport } from "./ground.ts";

	/**
	 * The board's ground (A49): Pane's `.p-canvas` with its dot grid, which follows the pan and scales with the zoom.
	 * The board's engine (apps/web/src/lib/canvas) owns the pointer and the keys; the ground only draws. Its children
	 * are the block layer, which the board moves with the same viewport.
	 */
	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
		viewport: GroundViewport;
		/** The dot grid (Appearance › Canvas grid); off draws the plain ground. */
		grid?: boolean;
		/** The pointer over the ground: grab while panning, not-allowed while the board is read-only. */
		cursor?: string;
		/** Every descendant takes this cursor too (a drag over a block, a read-only board). */
		forceCursor?: "grabbing" | "not-allowed" | null;
		children?: Snippet;
		class?: string;
	}

	let { viewport, grid = true, cursor = "default", forceCursor = null, children, class: klass = "", ...rest }: Props = $props();
</script>

<!-- `touch-action` stops at a scrolling element, and blocks have those inside: every descendant says it again, so a finger on a block drags (or pans) instead of being taken by the browser. -->
<div
	{...rest}
	class={cx(
		"p-canvas touch-none select-none overflow-hidden [&_*]:touch-none",
		!grid && "no-grid",
		forceCursor === "grabbing" && "[&_*]:cursor-grabbing!",
		forceCursor === "not-allowed" && "[&_*]:cursor-not-allowed!",
		klass,
	)}
	style:cursor
	style:--zoom={viewport.zoom}
	style:--ox="{viewport.x}px"
	style:--oy="{viewport.y}px"
>
	{@render children?.()}
</div>
