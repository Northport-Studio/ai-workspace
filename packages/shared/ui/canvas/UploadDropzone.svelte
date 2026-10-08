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
		<div class="absolute inset-[12px] flex flex-col items-center justify-center gap-[6px] rounded-panel border-2 border-dashed border-accent bg-accent-subtle text-center">
			<span class="text-body font-semibold">Drop to add to the canvas</span>
			{#if hint}<span class="text-small text-fg-muted">{hint}</span>{/if}
		</div>
	</div>
{/if}
