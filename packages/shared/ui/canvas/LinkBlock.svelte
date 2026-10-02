<script lang="ts">
	interface Props {
		title: string;
		url: string;
		/** Small site icon shown before the title. */
		favicon?: string;
	}

	let { title, url, favicon }: Props = $props();
</script>

<div class="flex h-full flex-col gap-[5px] overflow-hidden rounded-[12px] border border-line-soft bg-surface-3 p-[12px] leading-[normal]">
	<span class="font-mono text-[10px] text-fg-4">LINK</span>
	<span class="flex items-center gap-[7px] text-[13px] font-medium">
		{#if favicon}<img src={favicon} alt="" draggable="false" class="h-[14px] w-[14px] flex-none rounded-[3px]" />{/if}
		<span class="min-w-0 flex-1 break-words">{title}</span>
	</span>
	<span class="truncate font-mono text-[11px] text-fg-4">{url}</span>
</div>
