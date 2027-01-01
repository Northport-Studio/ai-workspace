<!--
	The margin of a `RichEditor`: the "+" and the drag handle beside the block under the pointer, and on a doc of a
	board a tick box per top-level block. What they do is `BlockHandles` (`block-handles.svelte.ts`).
-->
<script lang="ts">
	import { cx, Icon } from "@yard/shared/ui";
	import { TICK, type BlockHandles } from "./block-handles.svelte.ts";
	import type { EditorPage } from "./page-views.svelte.ts";

	interface Props {
		handles: BlockHandles;
		/** The handle (and the "+") are shown. */
		showBlocks: boolean;
		/** A "+" beside the handle that adds a block below. */
		plus: boolean;
		/** A doc of a board: a tick box per top-level block. */
		page: EditorPage | null;
		gutter: number;
		gripSize: { w: number; h: number; icon: number };
		/** The drag handle's element, for the block menu to sit at. */
		grip?: HTMLButtonElement;
	}

	let { handles, showBlocks, plus, page, gutter, gripSize, grip = $bindable() }: Props = $props();
</script>

{#if showBlocks && handles.handle}
	{@const handle = handles.handle}
	{#if plus}
		<button
			type="button"
			tabindex="-1"
			data-nodrag="1"
			data-block-add
			aria-label="Add a block below"
			title="Add a block below"
			class="absolute z-[2] grid cursor-pointer place-items-center rounded-(--r-2) border-none bg-transparent p-0 text-(--text-2) hover:bg-(--hover) hover:text-(--text-2)"
			style="left:{handle.left - gripSize.w - 2}px;top:{handle.top}px;width:{gripSize.w}px;height:{gripSize.h}px"
			onpointerdown={(event) => event.preventDefault()}
			onclick={handles.addBelow}
		>
			<Icon name="plus" size={gripSize.icon} />
		</button>
	{/if}
	<!-- Pointer events, not the browser's drag and drop: that does not exist on touch screens. -->
	<button
		bind:this={grip}
		type="button"
		tabindex="-1"
		data-nodrag="1"
		data-block-handle
		aria-label="Drag to move this block, click for its options"
		aria-haspopup="menu"
		aria-expanded={handles.menuOpen}
		title="Drag to move, click for options"
		class={cx(
			"absolute z-[2] grid touch-none place-items-center rounded-(--r-2) border-none p-0 hover:bg-(--hover) hover:text-(--text-2)",
			handles.ghost ? "cursor-grabbing" : "cursor-grab",
			// A finger needs more to land on than a pointer does; the extra reaches away from the text.
			handles.touch && "before:absolute before:-inset-y-[8px] before:-left-[12px] before:right-0 before:content-['']",
			handles.menuOpen || handles.ghost ? "bg-(--hover) text-(--text-2)" : "bg-transparent text-(--text-2)",
		)}
		style="left:{handle.left}px;top:{handle.top}px;width:{gripSize.w}px;height:{gripSize.h}px"
		onpointerdown={handles.gripDown}
		onpointermove={handles.gripMove}
		onpointerup={handles.gripUp}
		onpointercancel={handles.release}
		onclick={handles.gripClick}
	>
		<Icon name="grip-vertical" size={gripSize.icon} />
	</button>
{/if}

{#if page}
	{#each handles.tickRows as row (row.pos)}
		{@const on = page.ticked(row.info, row.section)}
		<button
			type="button"
			role="checkbox"
			aria-checked={on}
			aria-label={row.info.heading ? `Tick the section ${row.info.heading}` : row.info.blockIds ? "Tick what is placed here" : "Tick this section"}
			tabindex="-1"
			data-nodrag="1"
			data-page-tick={row.index}
			data-ticked={on ? "" : undefined}
			class={cx(
				"absolute z-[2] grid size-[18px] place-items-center rounded-(--r-2) border p-0 transition-opacity duration-100",
				on ? "border-accent bg-accent text-accent-contrast" : "border-line-strong bg-bg hover:border-(--text-2)",
				on || handles.touch || handles.handle?.pos === row.pos ? "opacity-100" : "opacity-0 hover:opacity-100 focus-visible:opacity-100",
			)}
			style="left:{gutter - TICK + 1}px;top:{row.top}px"
			onpointerdown={(event) => event.preventDefault()}
			onclick={() => page.tick(row.info, row.section)}
		>
			{#if on}<Icon name="check" size={12} />{/if}
		</button>
	{/each}
{/if}
