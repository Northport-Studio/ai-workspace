<script lang="ts">
	interface Props {
		x: number;
		y: number;
		width: number;
		height: number;
	}

	let { x, y, width, height }: Props = $props();
</script>

<!-- Pane's box selection (`.p-canvas-sel`): a tint of the accent, so the blocks under the box stay readable while it is dragged over them. -->
<div class="p-canvas-sel z-[6]" style:--x="{x}px" style:--y="{y}px" style:--w="{width}px" style:--h="{height}px" aria-hidden="true"></div>
