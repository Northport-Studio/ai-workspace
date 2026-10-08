<script lang="ts">
	interface Props {
		/** 1 = 100%. */
		zoom: number;
		onzoomin: () => void;
		onzoomout: () => void;
	}

	let { zoom, onzoomin, onzoomout }: Props = $props();

	const BTN = "h-[28px] w-[28px] flex-none rounded-control border border-line-strong bg-transparent text-fg transition-colors duration-100 hover:bg-surface-hover";
</script>

<div class="flex flex-none items-center gap-[10px]">
	<button type="button" class={BTN} aria-label="Zoom out" title="Zoom out" onclick={() => onzoomout()}>−</button>
	<span class="w-[44px] text-center font-mono text-small text-fg-muted" aria-live="polite">{Math.round(zoom * 100)}%</span>
	<button type="button" class={BTN} aria-label="Zoom in" title="Zoom in" onclick={() => onzoomin()}>+</button>
</div>
