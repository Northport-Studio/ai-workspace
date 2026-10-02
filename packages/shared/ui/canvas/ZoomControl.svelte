<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		/** 1 = 100%. */
		zoom: number;
		onzoomin: () => void;
		onzoomout: () => void;
		/** Clicking the percentage goes back to 100%. */
		onreset: () => void;
		onfit: () => void;
		class?: string;
	}

	let { zoom, onzoomin, onzoomout, onreset, onfit, class: klass = "" }: Props = $props();

	const BUTTON = "rounded-[7px] border-none bg-transparent px-[10px] py-[6px] text-[12px] text-fg-3 hover:bg-hover-3 hover:text-fg";
</script>

<div role="group" aria-label="Zoom" class={cx("flex items-center gap-[2px] rounded-[10px] border border-line-soft bg-surface-3 p-[3px] leading-[normal]", klass)}>
	<button type="button" aria-label="Zoom out" class={BUTTON} onclick={() => onzoomout()}>−</button>
	<button type="button" title="Reset to 100%" class={cx(BUTTON, "min-w-[52px] px-[6px]! text-center font-mono text-[11.5px]!")} onclick={() => onreset()}>
		{Math.round(zoom * 100)}%
	</button>
	<button type="button" aria-label="Zoom in" class={BUTTON} onclick={() => onzoomin()}>+</button>
	<button type="button" class={cx(BUTTON, "text-fg!")} onclick={() => onfit()}>Fit</button>
</div>
