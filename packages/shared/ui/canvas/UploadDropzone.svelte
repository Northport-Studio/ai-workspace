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
	<div class="pointer-events-none absolute inset-0 z-40 leading-[normal]" role="status">
		<div class="absolute inset-[12px] flex flex-col items-center justify-center gap-[6px] rounded-[16px] border-2 border-dashed border-accent bg-accent/8 text-center">
			<span class="text-[15px] font-semibold">Drop to add to the canvas</span>
			{#if hint}<span class="text-[12px] text-fg-3">{hint}</span>{/if}
		</div>
	</div>
{/if}
