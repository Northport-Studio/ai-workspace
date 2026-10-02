<script lang="ts" module>
	export interface ContextBoxItem {
		id: string;
		kind: "note" | "image" | "link" | "file" | "repo";
		title: string;
		text?: string;
	}
</script>

<script lang="ts">
	import Badge from "../Badge.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		title: string;
		items: ContextBoxItem[];
		/** Blocks are being dragged over the box. */
		dropActive?: boolean;
		onitemclick?: (id: string) => void;
	}

	let { title, items, dropActive = false, onitemclick }: Props = $props();

	const tile = (item: ContextBoxItem) =>
		cx(
			"box-border min-h-[54px] rounded-[8px] px-[8px] py-[7px] text-left text-[11px] leading-[1.4]",
			item.kind === "note" ? "bg-paper text-ink" : "bg-hover text-fg-3",
		);
</script>

{#snippet content(item: ContextBoxItem)}
	<b class="break-words text-[11.5px]">{item.title}</b>{#if item.text}<br />{item.text}{/if}
{/snippet}

<div
	class={cx(
		"box-border flex h-full flex-col gap-[8px] rounded-[14px] border-[1.5px] border-dashed bg-accent/6 p-[10px] leading-[normal] transition-colors duration-100",
		dropActive ? "border-accent" : "border-accent-text/50",
	)}
>
	<div class="flex items-center gap-[8px]">
		<Badge tone="accent-light">CONTEXT</Badge>
		<span class="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{title}</span>
		<span class="flex-none font-mono text-[10.5px] text-fg-4">{items.length} blocks</span>
	</div>
	<div class="canvas-dots-inner grid flex-1 grid-cols-[repeat(auto-fill,minmax(110px,1fr))] content-start gap-[7px] overflow-hidden rounded-[9px] p-[6px]">
		{#each items as item (item.id)}
			{#if onitemclick}
				<!-- A button centres its content; the wrapper keeps the text at the top as in the design. -->
				<button type="button" data-nodrag="1" class={cx(tile(item), "flex flex-col justify-start border-none hover:brightness-110")} onclick={() => onitemclick(item.id)}>
					<span class="block">{@render content(item)}</span>
				</button>
			{:else}
				<div class={tile(item)}>{@render content(item)}</div>
			{/if}
		{/each}
	</div>
	<span class="text-[11px] text-fg-4">Drop blocks here to group them</span>
</div>
