<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface ContextBoxItem {
		id: string;
		kind: "note" | "image" | "link" | "file" | "repo" | "code";
		title: string;
		/** Notes: the lines after the title, one per line. */
		text?: string;
		/** Images: address of the picture, shown as a thumbnail. */
		src?: string;
		/** One mono line under the title: a file's size and type, a link's host, a code block's path, a repo's branch. */
		meta?: string;
		/** It is being dragged out of the box right now. */
		lifted?: boolean;
	}

	const ICON: Record<Exclude<ContextBoxItem["kind"], "note" | "image">, IconName> = { link: "link", file: "file", repo: "branch", code: "terminal" };
</script>

<script lang="ts">
	import Badge from "../Badge.svelte";
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		title: string;
		items: ContextBoxItem[];
		/** Blocks are being dragged over the box. */
		dropActive?: boolean;
		/** Tiles can be dragged out of the box (the canvas does the dragging; each tile carries `data-child`). */
		draggable?: boolean;
		onitemclick?: (id: string) => void;
	}

	let { title, items, dropActive = false, draggable = false, onitemclick }: Props = $props();

	const tile = (item: ContextBoxItem) =>
		cx(
			"flex min-h-[54px] min-w-0 flex-col justify-start overflow-hidden rounded-[8px] border p-[8px] text-left text-[11px] leading-[1.4] transition-opacity duration-100",
			item.kind === "note" ? "border-transparent bg-paper text-ink" : "border-line bg-hover text-fg-2",
			item.kind === "image" && "p-[5px]!",
			item.lifted && "opacity-35",
		);
</script>

<!-- One block-level wrapper inside the tile: a button centres what it holds, and clamped lines need block layout around them. -->
{#snippet content(item: ContextBoxItem)}
	<span class="block w-full min-w-0">
		{#if item.kind === "note"}
			<b class="line-clamp-2 break-words text-[11.5px]">{item.title}</b>
			{#if item.text}<span class="mt-[3px] line-clamp-3 whitespace-pre-line break-words text-ink-3">{item.text}</span>{/if}
		{:else if item.kind === "image"}
			<span class={cx("block h-[58px] w-full overflow-hidden rounded-[5px]", !item.src && "placeholder-stripes")}>
				{#if item.src}<img src={item.src} alt={item.title} draggable="false" loading="lazy" class="h-full w-full select-none object-cover" />{/if}
			</span>
			<span class="mt-[4px] block truncate px-[3px] font-mono text-[10px] text-fg-3">{item.title}</span>
		{:else}
			<span class="flex items-center gap-[6px] font-mono text-[9px] text-fg-4">
				<Icon name={ICON[item.kind]} size={12} class="flex-none text-accent-text" />{item.kind === "code" ? "FILE · RO" : item.kind.toUpperCase()}
			</span>
			<b class="mt-[3px] line-clamp-2 break-words text-[11.5px] font-semibold text-fg">{item.title}</b>
			{#if item.meta}<span class="mt-[3px] block truncate font-mono text-[10px] text-fg-4">{item.meta}</span>{/if}
		{/if}
	</span>
{/snippet}

<!-- Solid, like the cards around it: the canvas grid never shows through a context. -->
<div
	class={cx(
		"flex h-full flex-col gap-[8px] rounded-[14px] border-[1.5px] border-dashed bg-surface-3 p-[10px] leading-[normal] transition-colors duration-100",
		dropActive ? "border-accent" : "border-accent-text/50",
	)}
>
	<div class="flex flex-none items-center gap-[8px]">
		<Badge tone="accent-light">CONTEXT</Badge>
		<span class="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{title}</span>
		<span class="flex-none font-mono text-[10.5px] text-fg-4">{items.length} {items.length === 1 ? "block" : "blocks"}</span>
	</div>
	<div
		class={cx(
			"grid min-h-0 flex-1 auto-rows-max grid-cols-[repeat(auto-fill,minmax(116px,1fr))] content-start gap-[7px] overflow-y-auto overscroll-contain rounded-[9px] border p-[6px] transition-colors duration-100",
			dropActive ? "border-accent/40 bg-accent/10" : "border-line-dim bg-input",
		)}
	>
		{#each items as item (item.id)}
			{#if onitemclick}
				<!-- A button centres its content; the column keeps the text at the top as in the design. -->
				<button
					type="button"
					data-context-item={item.id}
					data-child={draggable ? item.id : undefined}
					class={cx(tile(item), "justify-start hover:brightness-110", draggable && "cursor-grab")}
					onclick={() => onitemclick(item.id)}
				>
					{@render content(item)}
				</button>
			{:else}
				<div data-context-item={item.id} data-child={draggable ? item.id : undefined} class={cx(tile(item), draggable && "cursor-grab")}>{@render content(item)}</div>
			{/if}
		{:else}
			<span class="col-span-full px-[4px] py-[6px] text-[11px] text-fg-5">Nothing here yet.</span>
		{/each}
	</div>
	<span class={cx("flex-none truncate text-[11px]", dropActive ? "text-accent-text" : "text-fg-4")}>
		{dropActive ? "Release to move it in here" : draggable && items.length ? "Drop blocks here · drag one out to take it back" : "Drop blocks here to group them"}
	</span>
</div>
