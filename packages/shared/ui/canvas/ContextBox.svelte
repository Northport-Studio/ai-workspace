<script lang="ts" module>
	import type { BlockTileItem } from "./BlockTile.svelte";

	/** One tile of a group: a preview of a block inside it. */
	export type ContextBoxItem = BlockTileItem;
</script>

<script lang="ts">
	import Badge from "../Badge.svelte";
	import { cx } from "../cx.ts";
	import BlockTile from "./BlockTile.svelte";

	interface Props {
		title: string;
		items: ContextBoxItem[];
		/** Blocks are being dragged over the box. */
		dropActive?: boolean;
		/** Tiles can be dragged out of the box (the canvas does the dragging; each tile carries `data-child`). */
		draggable?: boolean;
		onitemclick?: (id: string) => void;
		/** The name is being changed: it is a field, focused, with its text selected. */
		renaming?: boolean;
		/** Double-click on the name. Given when the group can be renamed. */
		onrenamestart?: () => void;
		/** Enter or leaving the field: the new name. Escape gives `null` (keep the old one). */
		onrename?: (title: string | null) => void;
	}

	let { title, items, dropActive = false, draggable = false, onitemclick, renaming = false, onrenamestart, onrename }: Props = $props();

	/** Escape and Enter end the rename themselves; the blur that follows must not end it a second time. */
	let settled = false;

	function field(node: HTMLInputElement) {
		settled = false;
		node.focus({ preventScroll: true });
		node.select();
	}

	function finish(value: string | null) {
		if (settled) return;
		settled = true;
		onrename?.(value);
	}
</script>

<!-- A group (the block type is still `context`). Solid, like the cards around it: the canvas grid never shows through it. -->
<div
	class={cx(
		"flex h-full flex-col gap-[8px] rounded-[14px] border-[1.5px] border-dashed bg-surface-3 p-[10px] leading-[normal] transition-colors duration-100",
		dropActive ? "border-accent" : "border-accent-text/50",
	)}
>
	<div class="flex flex-none items-center gap-[8px]">
		<Badge tone="accent-light">GROUP</Badge>
		{#if renaming}
			<input
				use:field
				data-nodrag="1"
				value={title}
				maxlength="80"
				aria-label="Group name"
				class="-my-[3px] min-w-0 flex-1 rounded-[6px] border border-accent/70 bg-input px-[6px] py-[2px] text-[13.5px] font-semibold text-fg outline-none"
				onkeydown={(event) => {
					// The canvas has its own Escape and Enter; this one belongs to the field.
					if (event.key !== "Enter" && event.key !== "Escape") return;
					event.preventDefault();
					event.stopPropagation();
					finish(event.key === "Enter" ? event.currentTarget.value : null);
				}}
				onblur={(event) => finish(event.currentTarget.value)}
			/>
		{:else}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<span
				class="min-w-0 flex-1 truncate text-[13.5px] font-semibold"
				title={onrenamestart ? "Double-click to rename" : undefined}
				data-group-title
				ondblclick={(event) => {
					if (!onrenamestart) return;
					event.stopPropagation();
					onrenamestart();
				}}>{title}</span
			>
		{/if}
		<span class="flex-none font-mono text-[10.5px] text-fg-4">{items.length} {items.length === 1 ? "block" : "blocks"}</span>
	</div>
	<div
		class={cx(
			"grid min-h-0 flex-1 auto-rows-max grid-cols-[repeat(auto-fill,minmax(116px,1fr))] content-start gap-[7px] overflow-y-auto overscroll-contain rounded-[9px] border p-[6px] transition-colors duration-100",
			dropActive ? "border-accent/40 bg-accent/10" : "border-line-dim bg-input",
		)}
	>
		{#each items as item (item.id)}
			<BlockTile {item} grab={draggable} data-context-item={item.id} data-child={draggable ? item.id : undefined} onclick={onitemclick ? () => onitemclick(item.id) : undefined} />
		{:else}
			<span class="col-span-full px-[4px] py-[6px] text-[11px] text-fg-5">Nothing here yet.</span>
		{/each}
	</div>
	<span class={cx("flex-none truncate text-[11px]", dropActive ? "text-accent-text" : "text-fg-4")}>
		{dropActive ? "Release to move it in here" : draggable && items.length ? "Drop blocks here · drag one out to take it back" : "Drop blocks here to group them"}
	</span>
</div>
