<script lang="ts">
	import { resizeKey, type ResizeOrientation } from "./keys.ts";

	interface Props {
		/** `vertical` sits between columns (moves left and right), `horizontal` between rows. */
		orientation?: ResizeOrientation;
		/** The size in px of the pane it sizes: the one before the separator, or after it with `dir` -1. */
		value: number;
		min?: number;
		max?: number;
		/** Arrow step in px. */
		step?: number;
		/** Shift+arrow step in px. */
		bigStep?: number;
		/** Accessible name ("Resize sidebar"). */
		label: string;
		/** Drag direction: 1 grows the pane as the pointer moves right or down, -1 as it moves left or up (a right panel). */
		dir?: 1 | -1;
		onChange?: (px: number) => void;
		onReset?: () => void;
		class?: string;
	}

	let { orientation = "vertical", value, min = 0, max = 10000, step = 8, bigStep = 40, label, dir = 1, onChange, onReset, class: klass = "" }: Props = $props();

	const TURNED: Record<string, string> = { ArrowLeft: "ArrowRight", ArrowRight: "ArrowLeft", ArrowUp: "ArrowDown", ArrowDown: "ArrowUp" };

	let drag = $state<{ from: number; start: number } | null>(null); // ui-state: pointer drag in progress

	function keydown(e: KeyboardEvent) {
		// An arrow moves the separator its way: with `dir` -1 (the pane is after it), towards the start grows the pane.
		const act = resizeKey(dir === 1 ? e.key : (TURNED[e.key] ?? e.key), e.shiftKey, orientation, { value, min, max, step, bigStep });
		if (!act) return;
		e.preventDefault();
		if (act.kind === "reset") onReset?.();
		else onChange?.(act.value);
	}

	const at = (e: PointerEvent) => (orientation === "vertical" ? e.clientX : e.clientY);

	function down(e: PointerEvent) {
		if (e.button !== 0) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		drag = { from: at(e), start: value };
	}

	function move(e: PointerEvent) {
		if (!drag) return;
		const px = Math.round(drag.start + dir * (at(e) - drag.from));
		onChange?.(Math.min(max, Math.max(min, px)));
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
	class="p-resize {klass}"
	class:is-dragging={drag}
	role="separator"
	tabindex="0"
	aria-orientation={orientation}
	aria-label={label}
	aria-valuenow={value}
	aria-valuemin={min}
	aria-valuemax={max}
	onkeydown={keydown}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={() => (drag = null)}
	onpointercancel={() => (drag = null)}
	ondblclick={() => onReset?.()}
></div>
