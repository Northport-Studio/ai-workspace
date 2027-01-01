<script lang="ts">
	import Button from "../Button.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** Brings the nearest block into view. */
		onnearest: () => void;
		/** Shows every block, as the zoom control's Fit. */
		onfit: () => void;
		/** Keyboard hints for the buttons' tooltips. */
		nearestKeys?: string;
		fitKeys?: string;
		/** Positioning classes from the canvas (top centre). */
		class?: string;
	}

	let { onnearest, onfit, nearestKeys = "Shift+2", fitKeys = "Shift+1", class: klass = "" }: Props = $props();
</script>

<!-- Shown when the canvas has blocks but none of them is on screen: the way back. Neutral, like the rest of the canvas chrome. -->
<div role="group" aria-label="Nothing in view" class={cx("flex min-w-0 items-center gap-1.5 whitespace-nowrap rounded-(--r-3) border border-line bg-(--panel) py-1 pl-3 pr-1 shadow-overlay", klass)}>
	<span class="min-w-0 truncate pr-1 text-(length:--text-sm)/(--lh) text-(--text-2)">Nothing in view</span>
	<Button size="sm" variant="secondary" class="shrink-0" title="Go to the nearest block ({nearestKeys})" onclick={() => onnearest()}>Go to nearest block</Button>
	<Button size="sm" variant="ghost" class="shrink-0" title="Fit all blocks ({fitKeys})" onclick={() => onfit()}>Fit all</Button>
</div>
