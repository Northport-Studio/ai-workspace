<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/**
		 * Axis the handle moves along: `horizontal` sits between columns, `vertical` between rows, `both` is a corner
		 * that resizes width and height at once.
		 */
		direction: "horizontal" | "vertical" | "both";
		/** Edge that carries the hairline border. For `vertical`, `left` means top and `right` bottom. */
		side?: "left" | "right";
		/** Thickness in pixels: 5 for the sidebars, 6 for the spec split. */
		size?: number;
		/** The slightly stronger tint the design gives the spec split. */
		strong?: boolean;
		/**
		 * Lies over the edge of a panel instead of taking room between two: no border, no fill until hovered, placed by
		 * `class` (`absolute inset-y-0 left-0`).
		 */
		overlay?: boolean;
		/** Accessible name, e.g. "Resize sidebar". */
		label: string;
		/** Current size of the pane it resizes, in px, for assistive tech. Without it the handle reports 50 of 0 to 100. */
		value?: number;
		/** Smallest and largest size `value` can take. */
		min?: number;
		max?: number;
		/** Said instead of the value: "420 by 560 pixels". */
		valuetext?: string;
		/** The tooltip: "Drag to resize, double-click to reset". */
		title?: string;
		/** Where an `overlay` handle lies. */
		class?: string;
		/** Set on the handle, for tests and the callers that look it up. */
		data?: Record<string, string>;
		ondragstart?: () => void;
		/** Pixels moved since the drag started (negative = left / up); a corner gets both. */
		ondrag: (deltaPx: number, deltaY: number) => void;
		ondragend?: () => void;
		/** Double-click or Home: the size it had by default. */
		onreset?: () => void;
	}

	let { direction, side = "right", size = 5, strong = false, overlay = false, label, value, min, max, valuetext, title, class: klass = "", data = {}, ondragstart, ondrag, ondragend, onreset }: Props = $props();

	const known = $derived(value !== undefined);

	const NUDGE = 16;
	const horizontal = $derived(direction === "horizontal");
	const corner = $derived(direction === "both");
	let dragging = $state(false);
	let origin = { x: 0, y: 0 };

	function down(event: PointerEvent) {
		if (event.button !== 0) return;
		event.preventDefault();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		origin = { x: event.clientX, y: event.clientY };
		dragging = true;
		ondragstart?.();
	}

	function move(event: PointerEvent) {
		if (!dragging) return;
		const dx = event.clientX - origin.x;
		const dy = event.clientY - origin.y;
		ondrag(corner || horizontal ? dx : dy, dy);
	}

	function up() {
		if (!dragging) return;
		dragging = false;
		ondragend?.();
	}

	function keydown(event: KeyboardEvent) {
		if (event.key === "Home" && onreset) {
			event.preventDefault();
			onreset();
			return;
		}
		const dx = event.key === "ArrowLeft" ? -NUDGE : event.key === "ArrowRight" ? NUDGE : 0;
		const dy = event.key === "ArrowUp" ? -NUDGE : event.key === "ArrowDown" ? NUDGE : 0;
		const along = corner ? dx || dy : horizontal ? dx : dy;
		if (!along) return;
		event.preventDefault();
		ondragstart?.();
		ondrag(corner ? dx : along, dy);
		ondragend?.();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	role="separator"
	aria-orientation={corner ? undefined : horizontal ? "vertical" : "horizontal"}
	aria-label={label}
	aria-valuenow={known ? Math.round(value!) : 50}
	aria-valuemin={known ? Math.round(min ?? 0) : 0}
	aria-valuemax={known ? Math.round(max ?? Math.max(Math.round(value!), min ?? 0)) : 100}
	aria-valuetext={valuetext}
	tabindex="0"
	{title}
	{...data}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={up}
	onlostpointercapture={up}
	ondblclick={onreset}
	onkeydown={keydown}
	style={overlay ? undefined : horizontal ? `width:${size}px` : `height:${size}px`}
	class={cx(
		"touch-none select-none transition-colors duration-150 hover:bg-accent-subtle focus-visible:bg-accent-subtle focus-visible:-outline-offset-2",
		corner ? "cursor-nwse-resize" : horizontal ? "cursor-col-resize" : "cursor-row-resize",
		overlay
			? cx("z-10", dragging && "bg-accent-subtle")
			: cx(
					"box-content flex-none border-line",
					horizontal ? "self-stretch" : "w-full",
					horizontal ? (side === "left" ? "border-l" : "border-r") : side === "left" ? "border-t" : "border-b",
					dragging ? "bg-accent-subtle" : strong ? "bg-surface-hover" : "bg-surface-hover",
				),
		klass,
	)}
></div>
