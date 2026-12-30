<script lang="ts">
	interface Props {
		x: number;
		y: number;
		width: number;
		height: number;
	}

	let { x, y, width, height }: Props = $props();
</script>

<!-- A tint of the focus colour, so the blocks under the box stay readable while it is dragged over them. -->
<div
	class="pointer-events-none absolute rounded-control border border-focus"
	style="left:{x}px;top:{y}px;width:{width}px;height:{height}px;background:color-mix(in srgb, var(--focus-color) 8%, transparent)"
	aria-hidden="true"
></div>
