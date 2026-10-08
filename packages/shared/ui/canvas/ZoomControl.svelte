<script lang="ts">
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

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

	const BUTTON = "inline-flex h-8 min-w-8 items-center justify-center rounded-control border-none bg-transparent px-2 text-small font-medium text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg";
</script>

<div role="group" aria-label="Zoom" class={cx("flex items-center gap-0.5 rounded-panel border border-line bg-surface p-1", klass)}>
	<button type="button" aria-label="Zoom out" class={BUTTON} onclick={() => onzoomout()}><Icon name="minus" size={16} /></button>
	<button type="button" title="Reset to 100%" class={cx(BUTTON, "min-w-[52px] text-center tabular-nums")} onclick={() => onreset()}>
		{Math.round(zoom * 100)}%
	</button>
	<button type="button" aria-label="Zoom in" class={BUTTON} onclick={() => onzoomin()}><Icon name="plus" size={16} /></button>
	<button type="button" class={cx(BUTTON, "text-fg!")} onclick={() => onfit()}>Fit</button>
</div>
