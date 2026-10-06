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
<div role="group" aria-label="Nothing in view" class={cx("flex min-w-0 items-center gap-[6px] whitespace-nowrap rounded-full border border-line-soft bg-surface-3 py-[4px] pl-[13px] pr-[4px] leading-[normal] shadow-toolbar", klass)}>
	<span class="min-w-0 truncate pr-[4px] text-[12px] text-fg-3">Nothing in view</span>
	<Button size="xs" variant="primary" class="shrink-0 rounded-full!" title="Go to the nearest block ({nearestKeys})" onclick={() => onnearest()}>Go to nearest block</Button>
	<Button size="xs" variant="ghost" class="shrink-0 rounded-full!" title="Fit all blocks ({fitKeys})" onclick={() => onfit()}>Fit all</Button>
</div>
