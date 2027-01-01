<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { tick } from "svelte";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"context">;
		selected: boolean;
	}

	let { canvas, block, selected }: Props = $props();

	const count = $derived(canvas.childrenOf(block.id).length);
	const caption = $derived(`${count} ${count === 1 ? "block" : "blocks"}`);
	/** Blocks dragged over it would come in: a dashed accent border. */
	const dropping = $derived(canvas.dropTargetId === block.id);
	const hint = $derived(canvas.dropHint?.frameId === block.id ? canvas.dropHint.text : null);
	const renaming = $derived(canvas.renamingId === block.id);
	let input = $state<HTMLInputElement | null>(null); // ui-state: the rename field's element

	$effect(() => {
		if (!renaming) return;
		void tick().then(() => {
			input?.focus();
			input?.select();
		});
	});

	function keydown(event: KeyboardEvent) {
		// The name's keys: Escape here does not also clear the selection.
		if (event.key === "Enter" || event.key === "Escape") event.stopPropagation();
		if (event.key === "Enter") {
			event.preventDefault();
			canvas.rename(block.id, (event.currentTarget as HTMLInputElement).value);
		} else if (event.key === "Escape") {
			event.preventDefault();
			canvas.rename(block.id, null);
		}
	}

	/** The handles on the middle of each edge; the corners have the frame's own grips. */
	const MIDDLES = ["left-1/2 -top-[4px] -translate-x-1/2", "left-1/2 -bottom-[4px] -translate-x-1/2", "top-1/2 -left-[4px] -translate-y-1/2", "top-1/2 -right-[4px] -translate-y-1/2"];
</script>

<!--
	A group is a frame, like Figma's: a thin border around blocks that keep their own size and place on the canvas (they
	are drawn by the canvas itself, over this). Its name and how many blocks it holds sit just above its top-left corner.
	Dragged by its name or its empty area, it moves with everything in it.
-->
<div
	class={[
		"relative h-full w-full rounded-(--r-2) border transition-colors duration-100",
		dropping ? "border-2 border-dashed border-accent-text bg-(--accent-soft)/40" : selected ? "border-accent-text bg-(--hover)/30" : "border-line-strong bg-(--hover)/30",
	]}
	data-frame={block.id}
	data-frame-drop={dropping || undefined}
	data-group-title={block.title}
>
	<!-- While selected, the block's action bar above it names it. -->
	{#if renaming}
		<input
			bind:this={input}
			data-nodrag="1"
			class="absolute -top-[30px] left-0 w-[220px] max-w-full rounded-(--r-2) border border-accent bg-(--panel) px-2 py-0.5 text-(length:--text-sm)/(--lh) text-fg"
			value={block.title}
			maxlength={80}
			aria-label="Frame name"
			onkeydown={keydown}
			onblur={(event) => canvas.rename(block.id, (event.currentTarget as HTMLInputElement).value)}
			data-frame-rename
		/>
	{:else if hint}
		<!-- In place of its name while blocks are held over it (or one of its own is held outside it): what letting go does. -->
		<div class="pointer-events-none absolute -top-[30px] left-0 max-w-full truncate whitespace-nowrap rounded-(--r-2) bg-accent px-2 py-0.5 text-(length:--text-sm)/(--lh) font-medium text-accent-contrast" role="status" data-frame-hint>{hint}</div>
	{:else if !selected}
		<div class="absolute -top-[24px] left-0 max-w-full truncate whitespace-nowrap text-(length:--text-sm)/(--lh) font-medium text-(--text-2)" data-frame-label>{block.title} · {caption}</div>
	{/if}
	{#if selected && !canvas.readOnly}
		{#each MIDDLES as place (place)}
			<span class="pointer-events-none absolute z-[8] size-[8px] rounded-(--r-2) border border-accent bg-(--panel) {place}" aria-hidden="true" data-frame-handle></span>
		{/each}
	{/if}
</div>
