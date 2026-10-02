<script lang="ts" module>
	export type ResizeCorner = "nw" | "ne" | "sw" | "se";

	const CORNERS: { id: ResizeCorner; label: string; pos: string }[] = [
		{ id: "nw", label: "top left", pos: "-left-[5px] -top-[5px] cursor-nwse-resize" },
		{ id: "ne", label: "top right", pos: "-right-[5px] -top-[5px] cursor-nesw-resize" },
		{ id: "sw", label: "bottom left", pos: "-left-[5px] -bottom-[5px] cursor-nesw-resize" },
		{ id: "se", label: "bottom right", pos: "-right-[5px] -bottom-[5px] cursor-nwse-resize" },
	];
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** Block id; written to `data-bid` so the canvas engine can hit-test. */
		id: string;
		x: number;
		y: number;
		width: number;
		/** Fixed height in px; when omitted the content decides. */
		height?: number;
		/** Stacking order: frames (context, container) use 1, blocks 3. */
		z?: number;
		selected: boolean;
		/** Caps tag at the top-right corner, e.g. `IN 2 CONTAINERS`. */
		badge?: string;
		/** `amber` marks a block changed only in a container (`LOCAL EDIT`). */
		badgeTone?: "accent" | "amber";
		/** A drag is hovering this block and dropping would act on it. */
		dropTarget?: boolean;
		dimmed?: boolean;
		/** Show the four corner grips. */
		resizable?: boolean;
		onpointerdown?: (event: PointerEvent) => void;
		ondblclick?: (event: MouseEvent) => void;
		onresizestart?: (corner: ResizeCorner, event: PointerEvent) => void;
		/** Floats 40px above the block (usually a `BlockActionBar`). */
		toolbar?: Snippet;
		children: Snippet;
	}

	let {
		id,
		x,
		y,
		width,
		height,
		z = 3,
		selected,
		badge,
		badgeTone = "accent",
		dropTarget = false,
		dimmed = false,
		resizable = false,
		onpointerdown,
		ondblclick,
		onresizestart,
		toolbar,
		children,
	}: Props = $props();
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	data-bid={id}
	class={cx(
		"absolute cursor-grab rounded-[12px] leading-[normal] transition-opacity duration-100",
		selected ? "shadow-selected" : "shadow-block",
		dimmed && "opacity-45",
	)}
	style="left:{x}px;top:{y}px;width:{width}px;height:{height === undefined ? 'auto' : `${height}px`};z-index:{z}"
	{onpointerdown}
	{ondblclick}
>
	{#if toolbar}
		<div data-nodrag="1" class="absolute -top-[40px] left-0 z-[6] cursor-default">{@render toolbar()}</div>
	{/if}
	{#if badge}
		<span class={cx("absolute -right-[6px] -top-[9px] z-[2] whitespace-nowrap rounded-[5px] px-[6px] py-[2px] font-mono text-[9.5px] font-semibold text-on-light", badgeTone === "amber" ? "bg-amber-solid" : "bg-accent-text")}>
			{badge}
		</span>
	{/if}

	{@render children()}

	{#if dropTarget}
		<span
			class="pointer-events-none absolute -inset-[3px] z-[5] rounded-[15px] border-2 border-accent bg-accent/8 shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-accent)_22%,transparent)]"
		></span>
	{/if}

	{#if resizable}
		{#each CORNERS as corner (corner.id)}
			<button
				type="button"
				tabindex="-1"
				data-nodrag="1"
				aria-label="Resize from the {corner.label} corner"
				class={cx(
					"absolute z-[7] h-[10px] w-[10px] rounded-[3px] border border-accent bg-fg p-0 transition-opacity duration-100",
					corner.pos,
					selected ? "opacity-100" : "opacity-0 hover:opacity-100",
				)}
				onpointerdown={(event) => {
					event.stopPropagation();
					onresizestart?.(corner.id, event);
				}}
			></button>
		{/each}
	{/if}
</div>
