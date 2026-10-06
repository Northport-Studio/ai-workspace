<script lang="ts" module>
	import type { BlockTileItem } from "./BlockTile.svelte";

	/**
	 * One block inside a group, drawn small at its place in the group's own space (`x`, `y`, `w`, `h`, in canvas px).
	 * Items without a place are laid out in rows after the others.
	 */
	export type ContextBoxItem = BlockTileItem & {
		x?: number;
		y?: number;
		w?: number;
		h?: number;
		/** Short label in its corner, such as `IN 1 PROJECT`. */
		badge?: string;
	};

	/** The mini canvas is never drawn larger than this share of the real size. */
	const MAX_SCALE = 0.5;
	/** Room around the mini canvas, in screen px. */
	const PAD = 8;
	const SLOT = { w: 280, h: 180, gap: 24, columns: 3 };

	/** Each item's box in the group's space: its own, or the next free slot in rows below the placed ones. */
	export function miniLayout(items: ContextBoxItem[]): { item: ContextBoxItem; x: number; y: number; w: number; h: number }[] {
		const placed = items.filter((item) => item.x !== undefined && item.y !== undefined);
		const bottom = placed.length ? Math.max(...placed.map((item) => item.y! + (item.h ?? SLOT.h))) + SLOT.gap : 0;
		const left = placed.length ? Math.min(...placed.map((item) => item.x!)) : 0;
		let slot = 0;
		return items.map((item) => {
			const w = item.w ?? SLOT.w;
			const h = item.h ?? SLOT.h;
			if (item.x !== undefined && item.y !== undefined) return { item, x: item.x, y: item.y, w, h };
			const i = slot++;
			return { item, x: left + (i % SLOT.columns) * (SLOT.w + SLOT.gap), y: bottom + Math.floor(i / SLOT.columns) * (SLOT.h + SLOT.gap), w, h };
		});
	}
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

	let areaW = $state(0);
	let areaH = $state(0);
	const boxes = $derived(miniLayout(items));
	// The mini canvas: everything the group holds, scaled to fit and centred. Tiles keep readable type; only their places and sizes scale.
	const view = $derived.by(() => {
		if (!boxes.length) return null;
		const x0 = Math.min(...boxes.map((b) => b.x));
		const y0 = Math.min(...boxes.map((b) => b.y));
		const w = Math.max(...boxes.map((b) => b.x + b.w)) - x0;
		const h = Math.max(...boxes.map((b) => b.y + b.h)) - y0;
		const scale = areaW > 0 && areaH > 0 ? Math.min(MAX_SCALE, (areaW - PAD * 2) / w, (areaH - PAD * 2) / h) : 0.3;
		return { x0, y0, scale, left: (areaW - w * scale) / 2, top: (areaH - h * scale) / 2 };
	});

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
	<!-- A mini canvas, read-only: each block at its place in the group. A press on one opens the group on it; one that travels takes it out. -->
	<div
		class={cx("relative min-h-0 flex-1 overflow-hidden rounded-[9px] border transition-colors duration-100", dropActive ? "border-accent/40 bg-accent/10" : "border-line-dim bg-input")}
		bind:clientWidth={areaW}
		bind:clientHeight={areaH}
		data-mini-canvas
	>
		{#if view}
			{#each boxes as box (box.item.id)}
				<div
					class="absolute"
					style="left:{view.left + (box.x - view.x0) * view.scale}px;top:{view.top + (box.y - view.y0) * view.scale}px;width:{Math.max(18, box.w * view.scale)}px;height:{Math.max(14, box.h * view.scale)}px"
				>
					<BlockTile item={box.item} fill grab={draggable} data-context-item={box.item.id} data-child={draggable ? box.item.id : undefined} onclick={onitemclick ? () => onitemclick(box.item.id) : undefined} />
					{#if box.item.badge}
						<span class="pointer-events-none absolute -top-[6px] right-[3px] whitespace-nowrap rounded-[4px] bg-accent px-[4px] py-px font-mono text-[8px] font-semibold text-white" data-mini-badge>{box.item.badge}</span>
					{/if}
				</div>
			{/each}
		{:else}
			<span class="absolute left-[10px] top-[8px] text-[11px] text-fg-5">Nothing here yet.</span>
		{/if}
	</div>
	<span class={cx("flex-none truncate text-[11px]", dropActive ? "text-accent-text" : "text-fg-4")}>
		{dropActive ? "Release to move it in here" : draggable && items.length ? "Drop blocks here · drag one out to take it back" : "Drop blocks here to group them"}
	</span>
</div>
