<script lang="ts">
	/* "Luma · a red chair…": on a block a connected service made, over its top edge, so the prompt is never lost. */
	interface Props {
		provider: string;
		prompt: string;
	}

	let { provider, prompt }: Props = $props();
</script>

<span class="pointer-events-none flex max-w-full min-w-0 items-center gap-[5px] rounded-[6px] bg-surface/90 px-[7px] py-[3px] text-[11px] leading-[1.3] shadow-sm backdrop-blur-sm" title="{provider} · {prompt}" data-source-caption>
	<span class="flex-none font-medium text-fg-2">{provider}</span>
	<span class="flex-none text-fg-5" aria-hidden="true">·</span>
	<span class="min-w-0 truncate text-fg-3">{prompt}</span>
</span>
