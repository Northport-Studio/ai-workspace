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
		/** Out and in only, 44px (a phone, which pinches): the percentage and Fit are elsewhere there. */
		compact?: boolean;
	}

	let { zoom, onzoomin, onzoomout, onreset, onfit, class: klass = "", compact = false }: Props = $props();

	const BASE = "inline-flex h-8 min-w-8 items-center justify-center rounded-control border-none bg-transparent px-2 text-small font-medium text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg";
	const BUTTON = $derived(compact ? "inline-flex size-11 items-center justify-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg" : BASE);
</script>

<div role="group" aria-label="Zoom" class={cx("flex items-center gap-0.5 rounded-panel border border-line bg-surface", compact ? "p-0" : "p-1", klass)}>
	<button type="button" aria-label="Zoom out" class={BUTTON} onclick={() => onzoomout()}><Icon name="minus" size={16} /></button>
	{#if !compact}
		<button type="button" title="Reset to 100%" class={cx(BUTTON, "min-w-[52px] text-center tabular-nums")} onclick={() => onreset()}>
			{Math.round(zoom * 100)}%
		</button>
	{/if}
	<button type="button" aria-label="Zoom in" class={BUTTON} onclick={() => onzoomin()}><Icon name="plus" size={16} /></button>
	{#if !compact}<button type="button" class={cx(BUTTON, "text-fg!")} onclick={() => onfit()}>Fit</button>{/if}
</div>
