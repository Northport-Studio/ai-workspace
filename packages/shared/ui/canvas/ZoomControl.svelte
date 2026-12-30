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

	/** A phone's buttons are 44px: the hit area a finger needs. */
	const BIG = $derived(compact ? "size-11!" : "");
</script>

<!-- Pane's zoom group (`.p-canvas-zoom` in the toolbar row instead of over the ground): out, the percentage (back to 100%), in, Fit. -->
<div role="group" aria-label="Zoom" class={cx("inline-flex h-8 items-center gap-px rounded-(--r-3) bg-(--raised) shadow-[0_0_0_1px_var(--line)]", compact ? "h-11 p-0" : "px-0.5", klass)} data-zoom-control>
	<button type="button" aria-label="Zoom out" class={cx("p-ib sm", BIG)} onclick={() => onzoomout()}><Icon name="minus" size={14} class="p-i" /></button>
	{#if !compact}
		<button type="button" title="Reset to 100%" class="p-tbtn h-(--row-sm) min-w-12 text-(length:--text-sm)/(--lh) tabular-nums" onclick={() => onreset()}>
			{Math.round(zoom * 100)}%
		</button>
	{/if}
	<button type="button" aria-label="Zoom in" class={cx("p-ib sm", BIG)} onclick={() => onzoomin()}><Icon name="plus" size={14} class="p-i" /></button>
	{#if !compact}<span class="p-vsep" aria-hidden="true"></span><button type="button" class="p-tbtn h-(--row-sm) text-(length:--text-sm)/(--lh)" onclick={() => onfit()}>Fit</button>{/if}
</div>
