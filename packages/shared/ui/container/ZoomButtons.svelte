<script lang="ts">
	import Icon from "../Icon.svelte";

	interface Props {
		/** 1 = 100%. */
		zoom: number;
		onzoomin: () => void;
		onzoomout: () => void;
	}

	let { zoom, onzoomin, onzoomout }: Props = $props();

	const BTN = "grid h-8 w-8 flex-none place-items-center rounded-control border border-line-strong bg-surface text-fg transition-colors duration-150 hover:bg-surface-hover";
</script>

<div class="flex flex-none items-center gap-2.5">
	<button type="button" class={BTN} aria-label="Zoom out" data-tip="Zoom out" onclick={() => onzoomout()}><Icon name="minus" size={16} /></button>
	<span class="w-11 text-center text-small tabular-nums text-fg-muted" aria-live="polite">{Math.round(zoom * 100)}%</span>
	<button type="button" class={BTN} aria-label="Zoom in" data-tip="Zoom in" onclick={() => onzoomin()}><Icon name="plus" size={16} /></button>
</div>
