<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** Axis the handle moves along: `horizontal` sits between columns, `vertical` between rows. */
		direction: "horizontal" | "vertical";
		/** Edge that carries the hairline border. For `vertical`, `left` means top and `right` bottom. */
		side?: "left" | "right";
		/** Thickness in pixels: 5 for the sidebars, 6 for the spec split. */
		size?: number;
		/** The slightly stronger tint the design gives the spec split. */
		strong?: boolean;
		/** Accessible name, e.g. "Resize sidebar". */
		label: string;
		ondragstart?: () => void;
		/** Pixels moved since the drag started (negative = left / up). */
		ondrag: (deltaPx: number) => void;
		ondragend?: () => void;
	}

	let { direction, side = "right", size = 5, strong = false, label, ondragstart, ondrag, ondragend }: Props = $props();

	const NUDGE = 16;
	const horizontal = $derived(direction === "horizontal");
	let dragging = $state(false);
	let origin = 0;

	function down(event: PointerEvent) {
		if (event.button !== 0) return;
		event.preventDefault();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		origin = horizontal ? event.clientX : event.clientY;
		dragging = true;
		ondragstart?.();
	}

	function move(event: PointerEvent) {
		if (dragging) ondrag((horizontal ? event.clientX : event.clientY) - origin);
	}

	function up() {
		if (!dragging) return;
		dragging = false;
		ondragend?.();
	}

	function keydown(event: KeyboardEvent) {
		const back = horizontal ? "ArrowLeft" : "ArrowUp";
		const forward = horizontal ? "ArrowRight" : "ArrowDown";
		if (event.key !== back && event.key !== forward) return;
		event.preventDefault();
		ondragstart?.();
		ondrag(event.key === back ? -NUDGE : NUDGE);
		ondragend?.();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	role="separator"
	aria-orientation={horizontal ? "vertical" : "horizontal"}
	aria-label={label}
	tabindex="0"
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={up}
	onlostpointercapture={up}
	onkeydown={keydown}
	style={horizontal ? `width:${size}px` : `height:${size}px`}
	class={cx(
		"box-content flex-none touch-none select-none transition-colors duration-100 focus-visible:outline-none",
		strong ? "border-line hover:bg-accent-subtle focus-visible:bg-accent-subtle" : "border-line hover:bg-accent-subtle focus-visible:bg-accent-subtle",
		horizontal ? "cursor-col-resize self-stretch" : "w-full cursor-row-resize",
		horizontal ? (side === "left" ? "border-l" : "border-r") : side === "left" ? "border-t" : "border-b",
		dragging ? (strong ? "bg-accent-subtle" : "bg-accent-subtle") : strong ? "bg-surface-hover" : "bg-surface-hover",
	)}
></div>
