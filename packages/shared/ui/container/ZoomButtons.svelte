<script lang="ts">
	interface Props {
		/** 1 = 100%. */
		zoom: number;
		onzoomin: () => void;
		onzoomout: () => void;
	}

	let { zoom, onzoomin, onzoomout }: Props = $props();

	const BTN = "h-[28px] w-[28px] flex-none rounded-[7px] border border-line-2 bg-transparent text-fg transition-colors duration-100 hover:bg-white/4";
</script>

<div class="flex flex-none items-center gap-[10px]">
	<button type="button" class={BTN} aria-label="Zoom out" title="Zoom out" onclick={() => onzoomout()}>−</button>
	<span class="w-[44px] text-center font-mono text-[11.5px] text-fg-3" aria-live="polite">{Math.round(zoom * 100)}%</span>
	<button type="button" class={BTN} aria-label="Zoom in" title="Zoom in" onclick={() => onzoomin()}>+</button>
</div>
