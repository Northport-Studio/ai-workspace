<script lang="ts">
	import type { Snippet } from "svelte";
	import { cyclePane, splitSizes } from "./keys.ts";
	import Resize from "./Resize.svelte";

	interface Props {
		/** `row` puts the panes side by side, `col` stacks them. */
		direction?: "row" | "col";
		/** The panes' fractions ([0.6, 0.4]). */
		sizes?: number[];
		/** Each pane's minimum in px. */
		min?: number[];
		/** The focused pane (it gets the accent edge), or -1. */
		focused?: number;
		/** Accessible name of the separator. */
		label?: string;
		onResize?: (sizes: number[]) => void;
		/** F6 / Shift+F6 moved focus to pane `i`. */
		onFocusPane?: (i: number) => void;
		first: Snippet;
		second: Snippet;
		class?: string;
	}

	let { direction = "row", sizes = [0.5, 0.5], min = [120, 120], focused = -1, label = "Resize panes", onResize, onFocusPane, first, second, class: klass = "" }: Props = $props();

	let width = $state(0); // ui-state: measured track size, to turn the separator's px into fractions
	let height = $state(0); // ui-state: measured track size
	let panes = $state<HTMLElement[]>([]); // ui-state: pane elements, for F6 focus

	const total = $derived(direction === "row" ? width : height);
	const px = $derived(Math.round((sizes[0] ?? 0.5) * total));

	function keydown(e: KeyboardEvent) {
		const next = cyclePane(e.key, e.shiftKey, focused, 2);
		if (next < 0) return;
		e.preventDefault();
		panes[next]?.focus();
		onFocusPane?.(next);
	}
</script>

<div
	class="p-splitview h-full {klass}"
	data-dir={direction}
	style:--a="{(sizes[0] ?? 0.5) * 100}%"
	bind:clientWidth={width}
	bind:clientHeight={height}
	onkeydown={keydown}
	role="presentation"
>
	<div bind:this={panes[0]} class:is-focus-pane={focused === 0} tabindex="-1" style:min-width={direction === "row" ? `${min[0]}px` : undefined}>{@render first()}</div>
	<Resize
		orientation={direction === "row" ? "vertical" : "horizontal"}
		value={px}
		min={min[0] ?? 0}
		max={Math.max(min[0] ?? 0, total - (min[1] ?? 0))}
		{label}
		onChange={(v) => onResize?.(splitSizes(v, total, min))}
		onReset={() => onResize?.([0.5, 0.5])}
	/>
	<div bind:this={panes[1]} class:is-focus-pane={focused === 1} tabindex="-1">{@render second()}</div>
</div>
