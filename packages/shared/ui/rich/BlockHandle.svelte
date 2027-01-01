<script lang="ts">
	import Icon from "../Icon.svelte";

	interface Props {
		blockId: string;
		/** The grip drags the block (the host draws `.p-drop-line` where it lands). */
		draggable?: boolean;
		/** Shown without hovering the block (a focused block, the catalog). The gutter shows it on hover otherwise. */
		shown?: boolean;
		onAdd: (blockId: string) => void;
		/** The grip's click, Enter or Mod+/: the block menu. */
		onMenu: (blockId: string) => void;
		onDragStart?: (blockId: string, e: DragEvent) => void;
		/** Mod+Alt+Up/Down on the grip. */
		onMoveBlock?: (blockId: string, dir: -1 | 1) => void;
	}

	let { blockId, draggable = true, shown = false, onAdd, onMenu, onDragStart, onMoveBlock }: Props = $props();

	function keydown(e: KeyboardEvent) {
		const mod = e.metaKey || e.ctrlKey;
		if (mod && e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && onMoveBlock) {
			e.preventDefault();
			onMoveBlock(blockId, e.key === "ArrowUp" ? -1 : 1);
		} else if (mod && e.key === "/") {
			e.preventDefault();
			onMenu(blockId);
		}
	}
</script>

<div class="p-blockh" style:display={shown ? "flex" : undefined} contenteditable="false">
	<button type="button" class="p-ib" aria-label="Add a block below" onclick={() => onAdd(blockId)}><Icon name="plus" size={14} class="p-i" /></button>
	<button
		type="button"
		class="p-ib"
		aria-label="Block menu, drag to move"
		{draggable}
		ondragstart={(e) => onDragStart?.(blockId, e)}
		onkeydown={keydown}
		onclick={() => onMenu(blockId)}><Icon name="grip-vertical" size={14} class="p-i" /></button
	>
</div>
