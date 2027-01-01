<script lang="ts">
	interface Props {
		/** Files are being dragged over the canvas. */
		visible: boolean;
		/** Second line, e.g. what the files turn into. */
		hint?: string;
	}

	let { visible, hint }: Props = $props();
</script>

{#if visible}
	<div class="pointer-events-none absolute inset-0 z-40" role="status">
		<div class="absolute inset-3 flex flex-col items-center justify-center gap-1.5 rounded-(--r-3) border-2 border-dashed border-accent bg-(--accent-soft) text-center">
			<span class="text-(length:--text-md)/(--lh) font-semibold text-fg">Drop to add to the board</span>
			{#if hint}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{hint}</span>{/if}
		</div>
	</div>
{/if}
